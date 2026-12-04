import { randomUUID } from "node:crypto";
import type { CallKind } from "@utils/call-payloads";

export type CallState = "ringing" | "active";

export interface Call {
	id: string;
	kind: CallKind;
	state: CallState;
	callerId: string;
	calleeId: string;
	/** Socket that placed the call; signalling is pinned to it. */
	callerSocketId: string;
	/** Socket that accepted the call (null while ringing: every tab of the callee rings). */
	calleeSocketId: string | null;
	iceRelayed: number;
	timer: ReturnType<typeof setTimeout> | null;
}

/** Upper bound of ICE candidates relayed per call, to stop a client from flooding its peer. */
export const MAX_ICE_PER_CALL = 500;

/**
 * In-memory registry of live 1:1 calls. Calls are ephemeral (nothing is persisted), and the app
 * runs a single API instance; a multi-instance deployment would move this to Redis.
 */
export class CallRegistry {
	private readonly calls = new Map<string, Call>();
	private readonly callByUser = new Map<string, string>();

	isBusy(userId: string): boolean {
		return this.callByUser.has(userId);
	}

	get(callId: string): Call | undefined {
		return this.calls.get(callId);
	}

	create(callerId: string, callerSocketId: string, calleeId: string, kind: CallKind): Call {
		const call: Call = {
			id: randomUUID(),
			kind,
			state: "ringing",
			callerId,
			calleeId,
			callerSocketId,
			calleeSocketId: null,
			iceRelayed: 0,
			timer: null,
		};
		this.calls.set(call.id, call);
		this.callByUser.set(callerId, call.id);
		this.callByUser.set(calleeId, call.id);
		return call;
	}

	accept(call: Call, calleeSocketId: string): void {
		if (call.timer) clearTimeout(call.timer);
		call.timer = null;
		call.state = "active";
		call.calleeSocketId = calleeSocketId;
	}

	/** Remove the call and return it (undefined when it was already gone). */
	end(callId: string): Call | undefined {
		const call = this.calls.get(callId);
		if (!call) return undefined;
		if (call.timer) clearTimeout(call.timer);
		this.calls.delete(callId);
		if (this.callByUser.get(call.callerId) === callId) this.callByUser.delete(call.callerId);
		if (this.callByUser.get(call.calleeId) === callId) this.callByUser.delete(call.calleeId);
		return call;
	}

	/** Calls a socket takes part in: as the caller, or as the callee once it answered. */
	callsOfSocket(socketId: string): Call[] {
		return [...this.calls.values()].filter(
			(c) => c.callerSocketId === socketId || c.calleeSocketId === socketId,
		);
	}

	/** The other participant's user id, or null when `userId` is not part of the call. */
	peerOf(call: Call, userId: string): string | null {
		if (call.callerId === userId) return call.calleeId;
		if (call.calleeId === userId) return call.callerId;
		return null;
	}

	clear(): void {
		for (const call of this.calls.values()) if (call.timer) clearTimeout(call.timer);
		this.calls.clear();
		this.callByUser.clear();
	}
}
