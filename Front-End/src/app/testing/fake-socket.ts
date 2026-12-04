import type { Socket } from "socket.io-client";

type Handler = (...args: unknown[]) => void;

interface Emitted {
	event: string;
	args: unknown[];
}

/**
 * A tiny in-memory stand-in for a socket.io client socket. `serverEmit` plays the server;
 * `emitted` records what the app sent.
 */
export class FakeSocket {
	readonly handlers = new Map<string, Set<Handler>>();
	readonly emitted: Emitted[] = [];
	disconnected = false;
	/** Answers `emitWithAck`. Return a value, or throw to simulate a timeout. */
	ackResponder: (event: string, payload: unknown) => unknown = () => ({ ok: true });

	constructor(
		readonly url: string,
		readonly opts: Record<string, unknown>,
	) {}

	on(event: string, handler: (...args: never[]) => void): this {
		const set = this.handlers.get(event) ?? new Set<Handler>();
		set.add(handler as Handler);
		this.handlers.set(event, set);
		return this;
	}

	off(event: string, handler?: (...args: never[]) => void): this {
		if (!handler) this.handlers.delete(event);
		else this.handlers.get(event)?.delete(handler as Handler);
		return this;
	}

	removeAllListeners(): this {
		this.handlers.clear();
		return this;
	}

	emit(event: string, ...args: unknown[]): this {
		this.emitted.push({ event, args });
		return this;
	}

	timeout(_ms: number): { emitWithAck: (event: string, payload: unknown) => Promise<unknown> } {
		return {
			emitWithAck: async (event, payload) => {
				this.emitted.push({ event, args: [payload] });
				return this.ackResponder(event, payload);
			},
		};
	}

	disconnect(): this {
		this.disconnected = true;
		this.serverEmit("disconnect", "io client disconnect");
		return this;
	}

	/** Deliver an event from the "server" to the app's listeners. */
	serverEmit(event: string, ...args: unknown[]): void {
		for (const handler of [...(this.handlers.get(event) ?? [])]) handler(...args);
	}

	listenerCount(event: string): number {
		return this.handlers.get(event)?.size ?? 0;
	}

	sent(event: string): unknown[][] {
		return this.emitted.filter((e) => e.event === event).map((e) => e.args);
	}

	asSocket(): Socket {
		return this as unknown as Socket;
	}
}

/** Every socket created through the mocked `io`, in creation order. */
export const createdSockets: FakeSocket[] = [];

export function fakeIo(url: string, opts: Record<string, unknown> = {}): FakeSocket {
	const socket = new FakeSocket(url, opts);
	createdSockets.push(socket);
	return socket;
}

export function resetFakeSockets(): void {
	createdSockets.length = 0;
}
