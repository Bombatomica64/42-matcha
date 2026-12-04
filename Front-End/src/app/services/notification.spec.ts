import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { environment } from "../../environments/environment";
import type { AppNotification, NotificationType } from "../../types/matcha";
import { createdSockets, type FakeSocket, resetFakeSockets } from "../testing/fake-socket";
import { expectRequest, fail, makeJwt, respond } from "../testing/http";
import { describeNotification, NotificationService, notificationLink } from "./notification";
import { ToastService } from "./toast";
import { TokenStore } from "./token-store";

vi.mock("socket.io-client", async () => {
	const { fakeIo } = await import("../testing/fake-socket");
	return { io: fakeIo };
});

const url = (path: string) => `${environment.apiUrl}${path}`;

function note(id: string, over: Partial<AppNotification> = {}): AppNotification {
	return {
		id,
		user_id: "me",
		actor_id: "ann",
		actor: { id: "ann", name: "Ann", main_photo_url: null },
		type: "LIKE",
		read_at: null,
		created_at: "2026-01-01T00:00:00Z",
		metadata: null,
		...over,
	};
}

const page = (data: AppNotification[]) => ({ data, meta: {} });

describe("describeNotification", () => {
	it.each<[NotificationType, string]>([
		["LIKE", "Ann liked you"],
		["PROFILE_VIEW", "Ann viewed your profile"],
		["MATCH", "You and Ann are connected"],
		["UNLIKE", "Ann unliked you"],
		["MESSAGE", "Ann sent you a message"],
	])("describes %s", (type, text) => {
		expect(describeNotification(note("1", { type }))).toBe(text);
	});

	it("falls back to 'Someone' without an actor", () => {
		expect(describeNotification(note("1", { actor: null }))).toBe("Someone liked you");
	});
});

describe("notificationLink", () => {
	it("opens the room of a message notification", () => {
		expect(notificationLink(note("1", { type: "MESSAGE", metadata: { chat_room_id: "r1" } }))).toBe(
			"/chat/r1",
		);
	});

	it("opens the chat list when a message has no usable room id", () => {
		expect(notificationLink(note("1", { type: "MESSAGE" }))).toBe("/chat");
		expect(notificationLink(note("1", { type: "MESSAGE", metadata: { chat_room_id: 7 } }))).toBe("/chat");
	});

	it("opens the actor's profile for everything else", () => {
		expect(notificationLink(note("1", { type: "LIKE" }))).toBe("/users/ann");
	});

	it("opens the notification list when there is no actor", () => {
		expect(notificationLink(note("1", { actor_id: null, actor: null }))).toBe("/notifications");
	});
});

describe("NotificationService", () => {
	let service: NotificationService;
	let toasts: ToastService;
	let tokens: TokenStore;
	let http: HttpTestingController;

	beforeEach(() => {
		localStorage.clear();
		resetFakeSockets();
		TestBed.configureTestingModule({
			providers: [provideHttpClient(), provideHttpClientTesting()],
		});
		service = TestBed.inject(NotificationService);
		toasts = TestBed.inject(ToastService);
		tokens = TestBed.inject(TokenStore);
		http = TestBed.inject(HttpTestingController);
		tokens.setToken(makeJwt({ userId: "me", username: "me", exp: 9_999_999_999 }));
	});

	afterEach(() => http.verify());

	/** Answers the three requests of a refresh. */
	async function answerRefresh(recent: AppNotification[], unread: AppNotification[], count: number) {
		const r = await respond(http, "GET", url("/notifications"), page(recent));
		const u = await respond(http, "GET", url("/notifications/unread"), page(unread));
		await respond(http, "GET", url("/notifications/unread-count"), { unread: count });
		return { r, u };
	}

	/** Starts the service and answers its first refresh. */
	async function started(
		recent: AppNotification[] = [],
		unread: AppNotification[] = [],
		count = unread.length,
	): Promise<FakeSocket> {
		service.start();
		await answerRefresh(recent, unread, count);
		await vi.waitFor(() => expect(service.unreadCount()).toBe(count), { interval: 1 });
		return createdSockets[0];
	}

	describe("start and refresh", () => {
		it("does nothing while signed out", () => {
			tokens.clear();
			service.start();
			expect(createdSockets).toHaveLength(0);
			http.expectNone(() => true);
		});

		it("loads the latest, the unread and the unread count", async () => {
			service.start();
			const { r, u } = await answerRefresh(
				[note("1"), note("2", { read_at: "2026-01-02T00:00:00Z" })],
				[note("1")],
				4,
			);
			expect(r.request.params.toString()).toBe("page=1&limit=20");
			expect(u.request.params.toString()).toBe("page=1&limit=100");
			await vi.waitFor(() => expect(service.unreadCount()).toBe(4), { interval: 1 });
			expect(service.recent().map((n) => n.id)).toEqual(["1", "2"]);
		});

		it("takes the unread total from the server, not from the page it fetched", async () => {
			await started([], [note("1")], 57);
			expect(service.unreadCount()).toBe(57);
		});

		it("starts only once", async () => {
			await started();
			service.start();
			http.expectNone(() => true);
			expect(createdSockets).toHaveLength(1);
		});

		it("derives message counters, in total and per sender", async () => {
			await started(
				[],
				[
					note("1", { type: "MESSAGE", actor_id: "ann" }),
					note("2", { type: "MESSAGE", actor_id: "ann" }),
					note("3", { type: "MESSAGE", actor_id: "bob" }),
					note("4", { type: "LIKE", actor_id: "bob" }),
					note("5", { type: "MESSAGE", actor_id: null, actor: null }),
				],
			);
			expect(service.unreadMessages()).toBe(4);
			expect([...service.unreadMessagesByActor()]).toEqual([
				["ann", 2],
				["bob", 1],
			]);
		});

		it("keeps the last counters when a refresh fails", async () => {
			await started([note("1")], [note("1")], 1);
			const done = service.refresh();
			await fail(http, "GET", url("/notifications"), 500);
			await fail(http, "GET", url("/notifications/unread"), 500);
			await fail(http, "GET", url("/notifications/unread-count"), 500);
			await done;
			expect(service.unreadCount()).toBe(1);
			expect(service.recent()).toHaveLength(1);
		});

		it("refreshes again when the socket reconnects", async () => {
			const socket = await started();
			socket.serverEmit("connect");
			await answerRefresh([note("9")], [note("9")], 1);
			await vi.waitFor(() => expect(service.unreadCount()).toBe(1), { interval: 1 });
			expect(service.recent().map((n) => n.id)).toEqual(["9"]);
		});
	});

	describe("live notifications", () => {
		it("adds it to the bell, bumps the counter and toasts a description with a link", async () => {
			const socket = await started();
			socket.serverEmit("notification", note("1", { type: "PROFILE_VIEW" }));
			expect(service.recent().map((n) => n.id)).toEqual(["1"]);
			expect(service.unreadCount()).toBe(1);
			expect(toasts.toasts()[0]).toMatchObject({
				text: "Ann viewed your profile",
				link: "/users/ann",
			});
		});

		it("puts the newest first and keeps the bell to twenty", async () => {
			const socket = await started();
			for (let i = 1; i <= 22; i++) socket.serverEmit("notification", note(`n${i}`));
			expect(service.recent()).toHaveLength(20);
			expect(service.recent()[0].id).toBe("n22");
		});

		it("does not count a notification that is already read", async () => {
			const socket = await started();
			socket.serverEmit("notification", note("1", { read_at: "2026-01-02T00:00:00Z" }));
			expect(service.unreadCount()).toBe(0);
			expect(service.recent()).toHaveLength(1);
		});

		it("does not list the same notification twice when it is delivered twice", async () => {
			const socket = await started();
			socket.serverEmit("notification", note("1"));
			socket.serverEmit("notification", note("1"));
			expect(service.recent()).toHaveLength(1);
			expect(service.unreadCount()).toBe(1);
		});

		it("reads a message at once when its sender's chat is open, with no toast", async () => {
			const socket = await started();
			service.setActiveChat("ann");
			socket.serverEmit("notification", note("m1", { type: "MESSAGE", actor_id: "ann" }));
			const req = await respond(http, "PATCH", url("/notifications/m1/read"));
			expect(req.request.method).toBe("PATCH");
			expect(service.unreadCount()).toBe(0);
			expect(service.recent()).toHaveLength(0);
			expect(toasts.toasts()).toHaveLength(0);
		});

		it("still notifies about a message from someone whose chat is not open", async () => {
			const socket = await started();
			service.setActiveChat("bob");
			socket.serverEmit("notification", note("m1", { type: "MESSAGE", actor_id: "ann" }));
			expect(service.unreadMessages()).toBe(1);
			expect(toasts.toasts()).toHaveLength(1);
		});

		it("survives a failing read request for the open chat", async () => {
			const socket = await started();
			service.setActiveChat("ann");
			socket.serverEmit("notification", note("m1", { type: "MESSAGE", actor_id: "ann" }));
			await fail(http, "PATCH", url("/notifications/m1/read"), 500);
			expect(service.unreadCount()).toBe(0);
		});

		it("applies a read marker sent by another tab", async () => {
			const socket = await started([note("1")], [note("1"), note("2")], 2);
			socket.serverEmit("notification:read", { notificationId: "1" });
			expect(service.unreadCount()).toBe(1);
			expect(service.recent()[0].read_at).not.toBeNull();
		});

		it("applies mark-all-read sent by another tab", async () => {
			const socket = await started([note("1"), note("2")], [note("1"), note("2")], 2);
			socket.serverEmit("notifications:allRead");
			expect(service.unreadCount()).toBe(0);
			expect(service.unreadMessages()).toBe(0);
			expect(service.recent().every((n) => n.read_at !== null)).toBe(true);
		});
	});

	describe("marking read", () => {
		it("marks one read at once and tells the server", async () => {
			await started([note("1")], [note("1")], 1);
			const done = service.markRead("1");
			expect(service.unreadCount()).toBe(0);
			expect(service.recent()[0].read_at).not.toBeNull();
			await respond(http, "PATCH", url("/notifications/1/read"));
			await done;
		});

		it("never lets the counter go below zero or counts an already read one", async () => {
			await started([note("1", { read_at: "2026-01-02T00:00:00Z" })], [], 0);
			const done = service.markRead("1");
			await respond(http, "PATCH", url("/notifications/1/read"));
			await done;
			expect(service.unreadCount()).toBe(0);
		});

		it("resyncs from the server when marking one read fails", async () => {
			await started([note("1")], [note("1")], 1);
			const done = service.markRead("1");
			await fail(http, "PATCH", url("/notifications/1/read"), 500);
			await done;
			await answerRefresh([note("1")], [note("1")], 1);
			await vi.waitFor(() => expect(service.unreadCount()).toBe(1), { interval: 1 });
			expect(service.recent()[0].read_at).toBeNull();
		});

		it("marks everything read at once and tells the server", async () => {
			await started([note("1"), note("2")], [note("1"), note("2")], 2);
			const done = service.markAllRead();
			expect(service.unreadCount()).toBe(0);
			await respond(http, "POST", url("/notifications/mark-all-read"));
			await done;
			expect(service.recent().every((n) => n.read_at !== null)).toBe(true);
		});

		it("resyncs when mark-all-read fails", async () => {
			await started([note("1")], [note("1")], 1);
			const done = service.markAllRead();
			await fail(http, "POST", url("/notifications/mark-all-read"), 500);
			await done;
			await answerRefresh([note("1")], [note("1")], 1);
			await vi.waitFor(() => expect(service.unreadCount()).toBe(1), { interval: 1 });
		});

		it("marks only the unread messages of one sender", async () => {
			await started(
				[],
				[
					note("m1", { type: "MESSAGE", actor_id: "ann" }),
					note("m2", { type: "MESSAGE", actor_id: "bob" }),
					note("l1", { type: "LIKE", actor_id: "ann" }),
				],
				3,
			);
			service.markMessagesFromRead("ann");
			await respond(http, "PATCH", url("/notifications/m1/read"));
			http.expectNone(url("/notifications/m2/read"));
			http.expectNone(url("/notifications/l1/read"));
			expect(service.unreadMessagesByActor().get("ann")).toBeUndefined();
			expect(service.unreadMessagesByActor().get("bob")).toBe(1);
		});

		it("reads the sender's pending messages when their chat opens, but not when it closes", async () => {
			await started([], [note("m1", { type: "MESSAGE", actor_id: "ann" })], 1);
			service.setActiveChat(null);
			http.expectNone(() => true);
			service.setActiveChat("ann");
			await respond(http, "PATCH", url("/notifications/m1/read"));
			expect(service.unreadMessages()).toBe(0);
		});
	});

	describe("stop", () => {
		it("clears everything and stops reacting to the socket", async () => {
			const socket = await started([note("1")], [note("1")], 1);
			service.stop();
			expect(service.recent()).toEqual([]);
			expect(service.unreadCount()).toBe(0);
			expect(service.unreadMessages()).toBe(0);
			socket.serverEmit("notification", note("2"));
			socket.serverEmit("notification:read", { notificationId: "1" });
			socket.serverEmit("notifications:allRead");
			socket.serverEmit("connect");
			expect(service.recent()).toEqual([]);
			http.expectNone(() => true);
		});

		it("can start again after stopping", async () => {
			await started();
			service.stop();
			service.start();
			await answerRefresh([note("1")], [note("1")], 1);
			await vi.waitFor(() => expect(service.unreadCount()).toBe(1), { interval: 1 });
		});

		it("a refresh that is still in flight can complete after stop without throwing", async () => {
			service.start();
			service.stop();
			await answerRefresh([], [], 0);
			const req = await expectRequest(http, "GET", url("/notifications/unread-count")).catch(() => null);
			expect(req).toBeNull();
		});
	});
});
