import { PLATFORM_ID } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { environment } from "../../environments/environment";
import { createdSockets, type FakeSocket, resetFakeSockets } from "../testing/fake-socket";
import { makeJwt } from "../testing/http";
import { SocketService } from "./socketio";
import { TokenStore } from "./token-store";

vi.mock("socket.io-client", async () => {
	const { fakeIo } = await import("../testing/fake-socket");
	return { io: fakeIo };
});

const jwt = (id: string) => makeJwt({ userId: id, username: "u", exp: 9_999_999_999 });

function setup(platform = "browser") {
	localStorage.clear();
	resetFakeSockets();
	TestBed.resetTestingModule();
	TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: platform }] });
	return { sockets: TestBed.inject(SocketService), tokens: TestBed.inject(TokenStore) };
}

describe("SocketService", () => {
	it("does not connect while signed out", () => {
		const { sockets } = setup();
		expect(sockets.connect("/")).toBeNull();
		expect(createdSockets).toHaveLength(0);
	});

	it("does not connect on the server even when a token exists", () => {
		const { sockets, tokens } = setup("server");
		tokens.setToken(jwt("u1"));
		expect(sockets.connect("/")).toBeNull();
		expect(createdSockets).toHaveLength(0);
	});

	it("connects the default namespace to the bare URL and chat to /chat", () => {
		const { sockets, tokens } = setup();
		tokens.setToken(jwt("u1"));
		sockets.connect("/");
		sockets.connect("/chat");
		expect(createdSockets.map((s) => s.url)).toEqual([
			environment.socketUrl,
			`${environment.socketUrl}/chat`,
		]);
		expect(createdSockets[0].opts["withCredentials"]).toBe(true);
	});

	it("shares one connection per namespace", () => {
		const { sockets, tokens } = setup();
		tokens.setToken(jwt("u1"));
		const first = sockets.connect("/chat");
		expect(sockets.connect("/chat")).toBe(first);
		expect(createdSockets).toHaveLength(1);
	});

	it("authenticates every (re)connection with the current token", () => {
		const { sockets, tokens } = setup();
		const first = jwt("u1");
		tokens.setToken(first);
		const socket = sockets.connect("/") as unknown as FakeSocket;
		const auth = socket.opts["auth"] as (cb: (data: unknown) => void) => void;
		const seen: unknown[] = [];
		auth((d) => seen.push(d));
		const refreshed = jwt("u2");
		tokens.setToken(refreshed);
		auth((d) => seen.push(d));
		expect(seen).toEqual([{ token: first }, { token: refreshed }]);
	});

	it("disconnects everything, drops listeners and reconnects fresh afterwards", () => {
		const { sockets, tokens } = setup();
		tokens.setToken(jwt("u1"));
		const a = sockets.connect("/") as unknown as FakeSocket;
		const b = sockets.connect("/chat") as unknown as FakeSocket;
		a.on("notification", () => undefined);
		sockets.disconnectAll();
		expect(a.disconnected).toBe(true);
		expect(b.disconnected).toBe(true);
		expect(a.listenerCount("notification")).toBe(0);
		const again = sockets.connect("/");
		expect(again).not.toBe(a as unknown);
		expect(createdSockets).toHaveLength(3);
	});
});
