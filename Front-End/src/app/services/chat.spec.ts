import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { environment } from "../../environments/environment";
import type { ChatParticipant, ChatRoom } from "../../types/matcha";
import { createdSockets, type FakeSocket, resetFakeSockets } from "../testing/fake-socket";
import { makeJwt, respond } from "../testing/http";
import { ChatService, MESSAGE_MAX } from "./chat";
import { TokenStore } from "./token-store";

vi.mock("socket.io-client", async () => {
	const { fakeIo } = await import("../testing/fake-socket");
	return { io: fakeIo };
});

const participant = (id: string): ChatParticipant => ({
	id,
	first_name: id,
	last_name: "X",
	online_status: false,
	main_photo: null,
});

const room = (id: string, a: string, b: string): ChatRoom => ({
	id,
	small_user1: participant(a),
	small_user2: participant(b),
	created_at: "2026-01-01T00:00:00Z",
});

describe("ChatService", () => {
	let chat: ChatService;
	let tokens: TokenStore;
	let http: HttpTestingController;

	beforeEach(() => {
		localStorage.clear();
		resetFakeSockets();
		TestBed.configureTestingModule({
			providers: [provideHttpClient(), provideHttpClientTesting()],
		});
		chat = TestBed.inject(ChatService);
		tokens = TestBed.inject(TokenStore);
		http = TestBed.inject(HttpTestingController);
		tokens.setToken(makeJwt({ userId: "me", username: "me", exp: 9_999_999_999 }));
	});

	afterEach(() => http.verify());

	it("limits messages to 2000 characters", () => {
		expect(MESSAGE_MAX).toBe(2000);
	});

	describe("rooms", () => {
		it("loads rooms returned as a bare array", async () => {
			expect(chat.loaded()).toBe(false);
			const done = chat.loadRooms();
			await respond(http, "GET", `${environment.apiUrl}/chat/user`, [room("r1", "me", "ann")]);
			await done;
			expect(chat.rooms().map((r) => r.id)).toEqual(["r1"]);
			expect(chat.loaded()).toBe(true);
		});

		it("loads rooms returned in a data envelope", async () => {
			const done = chat.loadRooms();
			await respond(http, "GET", `${environment.apiUrl}/chat/user`, {
				data: [room("r1", "me", "ann"), room("r2", "bob", "me")],
			});
			await done;
			expect(chat.rooms()).toHaveLength(2);
		});

		it("picks the participant who is not the signed-in user, whichever slot they are in", () => {
			expect(chat.other(room("r1", "me", "ann")).id).toBe("ann");
			expect(chat.other(room("r2", "bob", "me")).id).toBe("bob");
		});

		it("finds the room shared with a user", async () => {
			const done = chat.loadRooms();
			await respond(http, "GET", `${environment.apiUrl}/chat/user`, [
				room("r1", "me", "ann"),
				room("r2", "bob", "me"),
			]);
			await done;
			expect(chat.roomWith("bob")?.id).toBe("r2");
			expect(chat.roomWith("nobody")).toBeUndefined();
		});
	});

	it("fetches history newest first, one page at a time", async () => {
		const done = chat.messages("r1", 3);
		const req = await respond(http, "GET", `${environment.apiUrl}/chat/r1/messages`, {
			data: [],
			meta: {},
		});
		expect(req.request.params.get("page")).toBe("3");
		expect(req.request.params.get("limit")).toBe("30");
		expect(req.request.params.get("sort")).toBe("created_at");
		expect(req.request.params.get("order")).toBe("desc");
		await done;
	});

	describe("socket", () => {
		const chatSocket = (): FakeSocket => createdSockets[0];

		it("connects to the /chat namespace", () => {
			expect(chat.socket()).not.toBeNull();
			expect(chatSocket().url).toBe(`${environment.socketUrl}/chat`);
		});

		it("joins and leaves rooms", () => {
			chat.join("r1");
			chat.leave("r1");
			expect(chatSocket().emitted).toEqual([
				{ event: "join", args: ["r1"] },
				{ event: "leave", args: ["r1"] },
			]);
		});

		it("sends a text message to the room", () => {
			chat.send("r1", "hello");
			expect(chatSocket().sent("message")).toEqual([
				[{ chat_room_id: "r1", message_type: "text", content: "hello" }],
			]);
		});

		it("does nothing, and does not throw, when signed out", () => {
			tokens.clear();
			expect(() => {
				chat.join("r1");
				chat.send("r1", "hi");
				chat.leave("r1");
			}).not.toThrow();
			expect(chat.socket()).toBeNull();
			expect(createdSockets).toHaveLength(0);
		});
	});
});
