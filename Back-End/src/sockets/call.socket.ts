import { ConnectionRepository } from "@repositories/connection.repository";
import { UserRepository } from "@repositories/user.repository";
import { type Call, CallRegistry, MAX_ICE_PER_CALL } from "@services/call.service";
import {
	type CallKind,
	type IceCandidatePayload,
	parseCallId,
	parseIce,
	parseInvite,
	parseSdp,
} from "@utils/call-payloads";
import { verifyJwt } from "@utils/jwt";
import type { Namespace, Server, Socket } from "socket.io";
import { pool } from "../database";
import { logger } from "../server";

/**
 * /calls namespace: WebRTC signalling for 1:1 audio/video calls (bonus).
 *
 * The server never sees media. It checks that the two users are connected (match, no block),
 * tracks ringing/busy state, and relays SDP offers/answers and ICE candidates between the two
 * sockets taking part in the call.
 *
 * Client -> server (each accepts an optional ack callback receiving CallAck):
 *   call:invite {to, kind}    call:accept {callId}   call:decline {callId}
 *   call:offer {callId, sdp}  call:answer {callId, sdp}
 *   call:ice {callId, candidate}                     call:hangup {callId}
 * Server -> client: see ServerToClientEvents.
 */

export type CallEndReason =
	| "declined"
	| "timeout"
	| "hangup"
	| "disconnected"
	| "answered_elsewhere";

export interface CallParty {
	id: string;
	username: string;
	first_name: string;
}

export type CallAck =
	| { ok: true; callId?: string }
	| { ok: false; error: CallErrorCode; message: string };

export type CallErrorCode =
	| "BAD_REQUEST"
	| "NOT_CONNECTED"
	| "BUSY"
	| "UNAVAILABLE"
	| "NOT_FOUND"
	| "FORBIDDEN"
	| "RATE_LIMITED"
	| "SERVER_ERROR";

export interface ServerToClientEvents {
	"call:incoming": (p: { callId: string; kind: CallKind; from: CallParty }) => void;
	"call:accepted": (p: { callId: string }) => void;
	"call:ended": (p: { callId: string; reason: CallEndReason }) => void;
	"call:offer": (p: { callId: string; sdp: string }) => void;
	"call:answer": (p: { callId: string; sdp: string }) => void;
	"call:ice": (p: { callId: string; candidate: IceCandidatePayload }) => void;
	"call:error": (p: { error: CallErrorCode; message: string }) => void;
}

// Incoming payloads are untrusted, so they are typed as unknown and parsed in the handlers.
export interface ClientToServerEvents {
	[event: string]: (payload: unknown, ack?: unknown) => void;
}

export interface CallSocketData {
	user: CallParty;
}

type CallSocket = Socket<ClientToServerEvents, ServerToClientEvents, object, CallSocketData>;
type CallNamespace = Namespace<ClientToServerEvents, ServerToClientEvents, object, CallSocketData>;

export interface CallNamespaceOptions {
	/** How long an unanswered call rings (default 30 s). */
	ringTimeoutMs?: number;
	connections?: Pick<ConnectionRepository, "areConnected">;
	registry?: CallRegistry;
}

const userRoom = (userId: string) => `user:${userId}`;

function extractToken(socket: Socket): string | null {
	const auth = socket.handshake.auth as Record<string, unknown> | undefined;
	if (typeof auth?.token === "string") return auth.token;
	const header = socket.handshake.headers?.authorization;
	if (typeof header === "string" && header.toLowerCase().startsWith("bearer ")) {
		return header.slice(7).trim();
	}
	return null;
}

export function registerCallNamespace(
	io: Server,
	options: CallNamespaceOptions = {},
): CallNamespace {
	const ringTimeoutMs = options.ringTimeoutMs ?? 30_000;
	const connections = options.connections ?? new ConnectionRepository(pool);
	const registry = options.registry ?? new CallRegistry();
	const users = new UserRepository(pool);
	const nsp = io.of("/calls") as unknown as CallNamespace;

	nsp.use(async (socket, next) => {
		try {
			const token = extractToken(socket);
			const decoded = token ? verifyJwt(token) : null;
			if (!decoded || decoded.type !== "access" || !decoded.userId) {
				return next(new Error("Unauthorized"));
			}
			const user = await users.findById(decoded.userId);
			if (!user) return next(new Error("Unauthorized"));
			socket.data.user = {
				id: user.id,
				username: user.username,
				first_name: user.first_name ?? user.username,
			};
			return next();
		} catch (err) {
			logger.error(`Call socket auth error: ${err}`);
			return next(new Error("Unauthorized"));
		}
	});

	const finish = (
		call: Call,
		reason: CallEndReason,
		notifyCaller: boolean,
		notifyCallee: boolean,
	) => {
		if (!registry.end(call.id)) return;
		const payload = { callId: call.id, reason };
		if (notifyCaller) nsp.to(call.callerSocketId).emit("call:ended", payload);
		if (notifyCallee) {
			// While ringing every tab of the callee shows the call; afterwards only the answering one.
			nsp.to(call.calleeSocketId ?? userRoom(call.calleeId)).emit("call:ended", payload);
		}
	};

	/** Socket id of the other side of an active call, when `socket` is a pinned participant. */
	const peerSocketOf = (call: Call, socket: CallSocket): string | null => {
		if (call.state !== "active") return null;
		if (socket.id === call.callerSocketId) return call.calleeSocketId;
		if (socket.id === call.calleeSocketId) return call.callerSocketId;
		return null;
	};

	nsp.on("connection", (socket: CallSocket) => {
		const me = socket.data.user;
		void socket.join(userRoom(me.id));

		const reply = (ack: unknown, res: CallAck) => {
			if (typeof ack === "function") {
				(ack as (r: CallAck) => void)(res);
			} else if (!res.ok) {
				socket.emit("call:error", { error: res.error, message: res.message });
			}
		};
		const fail = (ack: unknown, error: CallErrorCode, message: string) =>
			reply(ack, { ok: false, error, message });

		/** Wraps a handler so a thrown error becomes a SERVER_ERROR reply, never a crash. */
		const on = (
			event: string,
			handler: (payload: unknown, ack: unknown) => Promise<void> | void,
		) => {
			socket.on(event, async (payload: unknown, ack?: unknown) => {
				try {
					await handler(payload, ack);
				} catch (err) {
					logger.error(`Call socket ${event} error: ${err}`);
					fail(ack, "SERVER_ERROR", "Unexpected error");
				}
			});
		};

		on("call:invite", async (raw, ack) => {
			const parsed = parseInvite(raw);
			if (!parsed.ok) return fail(ack, "BAD_REQUEST", parsed.message);
			const { to, kind } = parsed.value;
			if (to === me.id) return fail(ack, "BAD_REQUEST", "You cannot call yourself");
			if (!(await connections.areConnected(me.id, to))) {
				return fail(ack, "NOT_CONNECTED", "You can only call users you are connected with");
			}
			if (registry.isBusy(me.id)) return fail(ack, "BUSY", "You are already in a call");
			if (registry.isBusy(to)) return fail(ack, "BUSY", "This user is in another call");
			if (!nsp.adapter.rooms.get(userRoom(to))?.size) {
				return fail(ack, "UNAVAILABLE", "This user is not online");
			}

			const call = registry.create(me.id, socket.id, to, kind);
			call.timer = setTimeout(() => finish(call, "timeout", true, true), ringTimeoutMs);
			call.timer.unref?.();
			nsp.to(userRoom(to)).emit("call:incoming", { callId: call.id, kind, from: me });
			reply(ack, { ok: true, callId: call.id });
		});

		on("call:accept", async (raw, ack) => {
			const parsed = parseCallId(raw);
			if (!parsed.ok) return fail(ack, "BAD_REQUEST", parsed.message);
			const call = registry.get(parsed.value.callId);
			if (!call || call.calleeId !== me.id) return fail(ack, "NOT_FOUND", "No such call");
			if (call.state !== "ringing") return fail(ack, "FORBIDDEN", "Call already answered");
			if (!(await connections.areConnected(call.callerId, call.calleeId))) {
				finish(call, "hangup", true, true);
				return fail(ack, "NOT_CONNECTED", "You are no longer connected with this user");
			}
			registry.accept(call, socket.id);
			nsp.to(call.callerSocketId).emit("call:accepted", { callId: call.id });
			socket
				.to(userRoom(me.id))
				.emit("call:ended", { callId: call.id, reason: "answered_elsewhere" });
			reply(ack, { ok: true, callId: call.id });
		});

		on("call:decline", (raw, ack) => {
			const parsed = parseCallId(raw);
			if (!parsed.ok) return fail(ack, "BAD_REQUEST", parsed.message);
			const call = registry.get(parsed.value.callId);
			if (!call || call.calleeId !== me.id || call.state !== "ringing") {
				return fail(ack, "NOT_FOUND", "No such call");
			}
			finish(call, "declined", true, true);
			reply(ack, { ok: true, callId: call.id });
		});

		on("call:hangup", (raw, ack) => {
			const parsed = parseCallId(raw);
			if (!parsed.ok) return fail(ack, "BAD_REQUEST", parsed.message);
			const call = registry.get(parsed.value.callId);
			if (!call || registry.peerOf(call, me.id) === null) {
				return fail(ack, "NOT_FOUND", "No such call");
			}
			const isCaller = call.callerId === me.id;
			if (call.state === "ringing") {
				// The caller cancels, or a callee tab rejects: both end the ringing call.
				finish(call, isCaller ? "hangup" : "declined", true, true);
			} else {
				if (!peerSocketOf(call, socket)) return fail(ack, "FORBIDDEN", "Not your call");
				finish(call, "hangup", !isCaller, isCaller);
			}
			reply(ack, { ok: true, callId: call.id });
		});

		for (const event of ["call:offer", "call:answer"] as const) {
			on(event, (raw, ack) => {
				const parsed = parseSdp(raw);
				if (!parsed.ok) return fail(ack, "BAD_REQUEST", parsed.message);
				const call = registry.get(parsed.value.callId);
				const target = call ? peerSocketOf(call, socket) : null;
				if (!call || !target) return fail(ack, "NOT_FOUND", "No active call");
				nsp.to(target).emit(event, { callId: call.id, sdp: parsed.value.sdp });
				reply(ack, { ok: true, callId: call.id });
			});
		}

		on("call:ice", (raw, ack) => {
			const parsed = parseIce(raw);
			if (!parsed.ok) return fail(ack, "BAD_REQUEST", parsed.message);
			const call = registry.get(parsed.value.callId);
			const target = call ? peerSocketOf(call, socket) : null;
			if (!call || !target) return fail(ack, "NOT_FOUND", "No active call");
			call.iceRelayed += 1;
			if (call.iceRelayed > MAX_ICE_PER_CALL) {
				return fail(ack, "RATE_LIMITED", "Too many ICE candidates");
			}
			nsp.to(target).emit("call:ice", { callId: call.id, candidate: parsed.value.candidate });
			reply(ack, { ok: true, callId: call.id });
		});

		socket.on("disconnect", () => {
			for (const call of registry.callsOfSocket(socket.id)) {
				const isCaller = call.callerSocketId === socket.id;
				finish(call, "disconnected", !isCaller, isCaller);
			}
		});
	});

	return nsp;
}
