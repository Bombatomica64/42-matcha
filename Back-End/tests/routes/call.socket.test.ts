import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import type { Express } from "express";
import { Server } from "socket.io";
import { type Socket as ClientSocket, io as connectClient } from "socket.io-client";
import request from "supertest";
import { server as appServer } from "../../src/server";
import { CallRegistry } from "../../src/services/call.service";
import { type CallAck, registerCallNamespace } from "../../src/sockets/call.socket";
import { createTestApp } from "../helpers/app.helper";
import { createUserAndAccessToken } from "../helpers/auth.helper";
import { clearDatabase, closeTestPool, testQuery } from "../helpers/database.helper";

type TestUser = { userId: string; token: string };

const SDP = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n";
const CANDIDATE = {
	candidate: "candidate:1 1 udp 2122260223 192.168.1.2 54321 typ host",
	sdpMid: "0",
	sdpMLineIndex: 0,
};

function nextEvent<T>(socket: ClientSocket, event: string, timeoutMs = 2000): Promise<T> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeoutMs);
		socket.once(event, (payload: T) => {
			clearTimeout(timer);
			resolve(payload);
		});
	});
}

function expectNoEvent(socket: ClientSocket, event: string, windowMs = 300): Promise<void> {
	return new Promise((resolve, reject) => {
		const handler = () => reject(new Error(`unexpected ${event}`));
		socket.once(event, handler);
		setTimeout(() => {
			socket.off(event, handler);
			resolve();
		}, windowMs);
	});
}

function emitAck(socket: ClientSocket, event: string, payload: unknown): Promise<CallAck> {
	return socket.timeout(2000).emitWithAck(event, payload) as Promise<CallAck>;
}

async function makeMatch(a: string, b: string): Promise<void> {
	const [u1, u2] = a < b ? [a, b] : [b, a];
	await testQuery("INSERT INTO matches (user1_id, user2_id) VALUES ($1, $2)", [u1, u2]);
}

describe("Call signalling (/calls namespace)", () => {
	let app: Express;
	let httpServer: HttpServer;
	let io: Server;
	let registry: CallRegistry;
	let url: string;
	let alice: TestUser;
	let bob: TestUser;
	let carol: TestUser;
	const clients: ClientSocket[] = [];

	const connect = async (user: TestUser): Promise<ClientSocket> => {
		const socket = connectClient(url, {
			auth: { token: user.token },
			transports: ["websocket"],
			forceNew: true,
			reconnection: false,
		});
		clients.push(socket);
		await nextEvent(socket, "connect");
		return socket;
	};

	beforeAll(async () => {
		app = await createTestApp();
		httpServer = createServer();
		io = new Server(httpServer);
		registry = new CallRegistry();
		registerCallNamespace(io, { ringTimeoutMs: 400, registry });
		await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
		url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}/calls`;
	});

	afterAll(async () => {
		await new Promise<void>((resolve) => io.close(() => resolve()));
		await closeTestPool();
		appServer.close();
	});

	beforeEach(async () => {
		await clearDatabase();
		registry.clear();
		const stamp = Date.now();
		alice = await createUserAndAccessToken({
			email: `alice_${stamp}@test.com`,
			username: `alice_${stamp}`,
			firstName: "Alice",
		});
		bob = await createUserAndAccessToken({
			email: `bob_${stamp}@test.com`,
			username: `bob_${stamp}`,
			firstName: "Bob",
		});
		carol = await createUserAndAccessToken({
			email: `carol_${stamp}@test.com`,
			username: `carol_${stamp}`,
			firstName: "Carol",
		});
		await makeMatch(alice.userId, bob.userId);
	});

	afterEach(() => {
		for (const c of clients.splice(0)) c.disconnect();
	});

	it("rejects a connection without a valid token", async () => {
		const socket = connectClient(url, {
			auth: { token: "nope" },
			transports: ["websocket"],
			forceNew: true,
			reconnection: false,
		});
		clients.push(socket);
		const err = await nextEvent<Error>(socket, "connect_error");
		expect(err.message).toBe("Unauthorized");
	});

	it("refuses to signal between users who are not connected", async () => {
		const a = await connect(alice);
		const c = await connect(carol);
		const noRing = expectNoEvent(c, "call:incoming");
		const ack = await emitAck(a, "call:invite", { to: carol.userId, kind: "video" });
		expect(ack).toEqual(expect.objectContaining({ ok: false, error: "NOT_CONNECTED" }));
		await noRing;
	});

	it("refuses to signal when one user blocked the other", async () => {
		await testQuery("INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)", [
			bob.userId,
			alice.userId,
		]);
		const a = await connect(alice);
		await connect(bob);
		const ack = await emitAck(a, "call:invite", { to: bob.userId, kind: "audio" });
		expect(ack).toEqual(expect.objectContaining({ ok: false, error: "NOT_CONNECTED" }));
	});

	it("does not relay offers for a call the sender is not part of", async () => {
		const a = await connect(alice);
		const b = await connect(bob);
		const c = await connect(carol);
		const incoming = nextEvent<{ callId: string }>(b, "call:incoming");
		const invite = await emitAck(a, "call:invite", { to: bob.userId, kind: "video" });
		const { callId } = await incoming;
		expect(invite).toEqual({ ok: true, callId });
		await emitAck(b, "call:accept", { callId });

		const ack = await emitAck(c, "call:offer", { callId, sdp: SDP });
		expect(ack).toEqual(expect.objectContaining({ ok: false, error: "NOT_FOUND" }));
	});

	it("validates payload shapes and sizes", async () => {
		const a = await connect(alice);
		expect(await emitAck(a, "call:invite", { to: "x", kind: "video" })).toEqual(
			expect.objectContaining({ ok: false, error: "BAD_REQUEST" }),
		);
		expect(await emitAck(a, "call:invite", { to: bob.userId, kind: "fax" })).toEqual(
			expect.objectContaining({ ok: false, error: "BAD_REQUEST" }),
		);
		expect(await emitAck(a, "call:invite", { to: alice.userId, kind: "audio" })).toEqual(
			expect.objectContaining({ ok: false, error: "BAD_REQUEST" }),
		);
		const callId = "00000000-0000-4000-8000-000000000000";
		expect(await emitAck(a, "call:offer", { callId, sdp: "x".repeat(100_001) })).toEqual(
			expect.objectContaining({ ok: false, error: "BAD_REQUEST" }),
		);
		expect(
			await emitAck(a, "call:ice", { callId, candidate: { candidate: 42, sdpMid: null } }),
		).toEqual(expect.objectContaining({ ok: false, error: "BAD_REQUEST" }));
	});

	it("relays the whole call between connected users", async () => {
		const a = await connect(alice);
		const b = await connect(bob);

		const incoming = nextEvent<{ callId: string; kind: string; from: { id: string } }>(
			b,
			"call:incoming",
		);
		const invite = await emitAck(a, "call:invite", { to: bob.userId, kind: "video" });
		const ring = await incoming;
		expect(invite).toEqual({ ok: true, callId: ring.callId });
		expect(ring.kind).toBe("video");
		expect(ring.from).toEqual(expect.objectContaining({ id: alice.userId, first_name: "Alice" }));
		const { callId } = ring;

		const accepted = nextEvent<{ callId: string }>(a, "call:accepted");
		expect(await emitAck(b, "call:accept", { callId })).toEqual({ ok: true, callId });
		expect(await accepted).toEqual({ callId });

		const offer = nextEvent<{ sdp: string }>(b, "call:offer");
		await emitAck(a, "call:offer", { callId, sdp: SDP });
		expect(await offer).toEqual({ callId, sdp: SDP });

		const answer = nextEvent<{ sdp: string }>(a, "call:answer");
		await emitAck(b, "call:answer", { callId, sdp: SDP });
		expect(await answer).toEqual({ callId, sdp: SDP });

		const ice = nextEvent<{ candidate: typeof CANDIDATE }>(b, "call:ice");
		await emitAck(a, "call:ice", { callId, candidate: CANDIDATE });
		expect(await ice).toEqual({ callId, candidate: CANDIDATE });

		const ended = nextEvent<{ reason: string }>(b, "call:ended");
		expect(await emitAck(a, "call:hangup", { callId })).toEqual({ ok: true, callId });
		expect(await ended).toEqual({ callId, reason: "hangup" });
		expect(registry.get(callId)).toBeUndefined();
	});

	it("tells the caller when the callee declines", async () => {
		const a = await connect(alice);
		const b = await connect(bob);
		const incoming = nextEvent<{ callId: string }>(b, "call:incoming");
		await emitAck(a, "call:invite", { to: bob.userId, kind: "audio" });
		const { callId } = await incoming;
		const ended = nextEvent<{ reason: string }>(a, "call:ended");
		await emitAck(b, "call:decline", { callId });
		expect(await ended).toEqual({ callId, reason: "declined" });
	});

	it("answers BUSY while the callee is in another call", async () => {
		await makeMatch(carol.userId, bob.userId);
		const a = await connect(alice);
		const b = await connect(bob);
		const c = await connect(carol);
		const incoming = nextEvent<{ callId: string }>(b, "call:incoming");
		await emitAck(a, "call:invite", { to: bob.userId, kind: "audio" });
		await incoming;
		const ack = await emitAck(c, "call:invite", { to: bob.userId, kind: "audio" });
		expect(ack).toEqual(expect.objectContaining({ ok: false, error: "BUSY" }));
	});

	it("ends an unanswered call after the ring timeout", async () => {
		const a = await connect(alice);
		const b = await connect(bob);
		const incoming = nextEvent<{ callId: string }>(b, "call:incoming");
		await emitAck(a, "call:invite", { to: bob.userId, kind: "audio" });
		const { callId } = await incoming;
		const [toCaller, toCallee] = await Promise.all([
			nextEvent<{ reason: string }>(a, "call:ended"),
			nextEvent<{ reason: string }>(b, "call:ended"),
		]);
		expect(toCaller).toEqual({ callId, reason: "timeout" });
		expect(toCallee).toEqual({ callId, reason: "timeout" });
	});

	it("answers UNAVAILABLE when the callee is offline", async () => {
		const a = await connect(alice);
		const ack = await emitAck(a, "call:invite", { to: bob.userId, kind: "audio" });
		expect(ack).toEqual(expect.objectContaining({ ok: false, error: "UNAVAILABLE" }));
	});

	it("serves the ICE configuration to authenticated users only", async () => {
		await request(app).get("/calls/ice-servers").expect(401);
		const res = await request(app)
			.get("/calls/ice-servers")
			.set("Authorization", `Bearer ${alice.token}`)
			.expect(200);
		expect(res.body).toEqual({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
	});
});
