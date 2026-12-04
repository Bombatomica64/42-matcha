/**
 * The real-time layer as the app wires it (initSocket + registerConnectionHandlers): socket
 * authentication, presence, the /chat namespace and notifications pushed to the user's room.
 */
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import { type Socket as ClientSocket, io as connectClient } from "socket.io-client";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as appServer } from "../../src/server";
import { registerConnectionHandlers } from "../../src/sockets/connection.socket";
import { getIO, initSocket } from "../../src/sockets/init.socket";
import {
	emitAllNotificationsRead,
	emitNotificationRead,
	emitNotificationToUser,
} from "../../src/sockets/notifications.socket";
import { generateRefreshToken } from "../../src/utils/jwt";
import { createTestApp } from "../helpers/app.helper";
import { clearDatabase, closeTestPool, testQuery } from "../helpers/database.helper";
import {
	bearer,
	makeUser,
	ROME,
	ROME_NEARBY,
	type SocialUser,
	waitForNotification,
} from "../helpers/social.helper";

interface SocketError {
	code: string;
	message: string;
}

function nextEvent<T>(socket: ClientSocket, event: string, timeoutMs = 3000): Promise<T> {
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

async function waitFor<T>(
	read: () => Promise<T>,
	done: (value: T) => boolean,
	timeoutMs = 3000,
): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const value = await read();
		if (done(value) || Date.now() > deadline) return value;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

describe("Real-time: sockets, presence, chat and notifications", () => {
	let app: Express;
	let httpServer: HttpServer;
	let base: string;
	let alice: SocialUser;
	let bob: SocialUser;
	const clients: ClientSocket[] = [];

	type ConnectOptions = Parameters<typeof connectClient>[1];

	function open(path: string, options: ConnectOptions): ClientSocket {
		const socket = connectClient(`${base}${path}`, {
			transports: ["websocket"],
			forceNew: true,
			reconnection: false,
			...options,
		});
		clients.push(socket);
		return socket;
	}

	async function connect(user: SocialUser, path = "/"): Promise<ClientSocket> {
		const socket = open(path, { auth: { token: user.token } });
		await nextEvent(socket, "connect");
		return socket;
	}

	async function connectError(path: string, options: ConnectOptions): Promise<string> {
		const socket = open(path, options);
		const err = await nextEvent<Error>(socket, "connect_error");
		return err.message;
	}

	async function connectPair(): Promise<string> {
		await request(app).post(`/users/${bob.id}/like`).set(bearer(alice)).expect(200);
		await request(app).post(`/users/${alice.id}/like`).set(bearer(bob)).expect(200);
		const room = await testQuery(
			"SELECT id FROM chat_rooms WHERE user1_id = LEAST($1::uuid, $2::uuid) AND user2_id = GREATEST($1::uuid, $2::uuid)",
			[alice.id, bob.id],
		);
		return room.rows[0].id;
	}

	async function join(socket: ClientSocket, roomId: string): Promise<void> {
		const joined = nextEvent<{ roomId: string }>(socket, "joined");
		socket.emit("join", { roomId });
		expect(await joined).toEqual({ roomId });
	}

	beforeAll(async () => {
		app = await createTestApp();
		httpServer = createServer();
		initSocket(httpServer);
		registerConnectionHandlers();
		await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
		base = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
	});

	afterAll(async () => {
		await new Promise<void>((resolve) => getIO().close(() => resolve()));
		await closeTestPool();
		appServer.close();
	});

	beforeEach(async () => {
		await clearDatabase();
		alice = await makeUser({ username: "alice", gender: "female", at: ROME, withPhoto: true });
		bob = await makeUser({ username: "bob", gender: "male", at: ROME_NEARBY, withPhoto: true });
	});

	afterEach(() => {
		for (const socket of clients.splice(0)) socket.disconnect();
	});

	describe("authentication", () => {
		it("accepts the token as auth.token, a Bearer header or ?token=", async () => {
			await connect(alice);
			const header = open("/", { extraHeaders: { Authorization: `Bearer ${bob.token}` } });
			await nextEvent(header, "connect");
			const query = open("/", { query: { token: alice.token } });
			await nextEvent(query, "connect");
		});

		it("refuses a missing, malformed or refresh token, and a deleted user", async () => {
			expect(await connectError("/", {})).toMatch(/No token/);
			expect(await connectError("/", { auth: { token: "nope" } })).toMatch(/Invalid token/);
			const refresh = generateRefreshToken({ id: alice.id, username: alice.username });
			expect(await connectError("/", { auth: { token: refresh } })).toMatch(/Invalid token/);
			await testQuery("DELETE FROM users WHERE id = $1", [bob.id]);
			expect(await connectError("/", { auth: { token: bob.token } })).toMatch(/User not found/);
		});

		it("guards the /chat namespace the same way", async () => {
			expect(await connectError("/chat", { auth: { token: "nope" } })).toMatch(/Invalid token/);
			await connect(alice, "/chat");
		});
	});

	describe("presence", () => {
		const status = async (id: string) =>
			(await testQuery("SELECT online_status, last_seen FROM users WHERE id = $1", [id])).rows[0];

		it("is online while any socket is open and goes offline with last_seen after the last one", async () => {
			const watcher = await connect(bob);
			const online = nextEvent<{ userId: string; status: string }>(watcher, "userStatusUpdate");
			const first = await connect(alice);
			expect(await online).toEqual({ userId: alice.id, status: "online" });
			expect(
				(
					await waitFor(
						() => status(alice.id),
						(s) => s.online_status,
					)
				).online_status,
			).toBe(true);

			// Every new socket announces "online" again; wait for that before closing the first.
			const again = nextEvent<{ status: string }>(watcher, "userStatusUpdate");
			const second = await connect(alice);
			expect((await again).status).toBe("online");
			first.disconnect();
			await expectNoEvent(watcher, "userStatusUpdate", 400);
			expect((await status(alice.id)).online_status).toBe(true);

			const offline = nextEvent<{ userId: string; status: string; last_seen: string }>(
				watcher,
				"userStatusUpdate",
			);
			second.disconnect();
			expect(await offline).toMatchObject({ userId: alice.id, status: "offline" });
			const after = await waitFor(
				() => status(alice.id),
				(s) => !s.online_status,
			);
			expect(after.online_status).toBe(false);
			expect(after.last_seen).not.toBeNull();
		});

		it("answers ping with pong", async () => {
			const socket = await connect(alice);
			const pong = nextEvent<{ userId: string; originalData: unknown }>(socket, "pong");
			socket.emit("ping", { hello: 1 });
			expect(await pong).toMatchObject({ userId: alice.id, originalData: { hello: 1 } });
		});
	});

	describe("chat", () => {
		it("joins only a room of a connected pair the caller belongs to", async () => {
			const socket = await connect(alice, "/chat");
			const bad = nextEvent<SocketError>(socket, "error");
			socket.emit("join", { roomId: "nope" });
			expect((await bad).code).toBe("BAD_REQUEST");

			const missing = nextEvent<SocketError>(socket, "error");
			socket.emit("join", "00000000-0000-4000-8000-000000000000");
			expect((await missing).code).toBe("NOT_FOUND");

			const roomId = await connectPair();
			const carol = await makeUser({
				username: "carol",
				gender: "female",
				at: ROME,
				withPhoto: true,
			});
			const outsider = await connect(carol, "/chat");
			const refused = nextEvent<SocketError>(outsider, "error");
			outsider.emit("join", { roomId });
			expect((await refused).code).toBe("FORBIDDEN");

			await join(socket, roomId);
		});

		it("delivers a message to both sides, acks it, stores it and notifies the recipient", async () => {
			const roomId = await connectPair();
			const a = await connect(alice, "/chat");
			const b = await connect(bob, "/chat");
			await join(a, roomId);
			await join(b, roomId);

			const toBob = nextEvent<{ id: string; content: string; sender_id: string }>(b, "newMessage");
			const echo = nextEvent<{ id: string }>(a, "newMessage");
			const ack = nextEvent<{ id: string; chat_room_id: string }>(a, "ack");
			a.emit("message", { chat_room_id: roomId, content: "  ciao Bob  " });

			const message = await toBob;
			expect(message).toMatchObject({ content: "ciao Bob", sender_id: alice.id });
			expect((await echo).id).toBe(message.id);
			expect(await ack).toEqual({ id: message.id, chat_room_id: roomId });

			const stored = await testQuery("SELECT content FROM chat_messages WHERE id = $1", [
				message.id,
			]);
			expect(stored.rows[0].content).toBe("ciao Bob");
			expect(await waitForNotification(bob.id, "MESSAGE", alice.id)).not.toHaveLength(0);
		});

		it("stores a media message with a matching MIME type", async () => {
			const roomId = await connectPair();
			const a = await connect(alice, "/chat");
			const ack = nextEvent<{ id: string }>(a, "ack");
			a.emit("message", {
				chat_room_id: roomId,
				message_type: "image",
				media_file_path: "/uploads/chat/x.png",
				media_mime_type: "image/png",
			});
			const { id } = await ack;
			const stored = await testQuery(
				"SELECT message_type, media_mime_type FROM chat_messages WHERE id = $1",
				[id],
			);
			expect(stored.rows[0]).toEqual({ message_type: "image", media_mime_type: "image/png" });
		});

		it.each([
			[{ content: "no room" }, /chat_room_id/],
			[{ content: 42 }, /content must be a string/],
			[{ content: "x".repeat(2001) }, /at most 2000/],
			[{ content: "   " }, /content is required/],
			[{ message_type: "sticker", content: "hi" }, /message_type must be/],
			[{ message_type: "image" }, /media_file_path and media_mime_type/],
			[
				{ message_type: "video", media_file_path: "/a", media_mime_type: "image/png" },
				/must start with video\//,
			],
		])("rejects an invalid message %#", async (payload, error) => {
			const roomId = await connectPair();
			const a = await connect(alice, "/chat");
			const reply = nextEvent<SocketError>(a, "error");
			const body =
				"content" in payload && payload.content === "no room"
					? payload
					: { chat_room_id: roomId, ...payload };
			a.emit("message", body);
			const err = await reply;
			expect(err.code).toBe("BAD_REQUEST");
			expect(err.message).toMatch(error);
		});

		it("cuts the chat off as soon as the pair is no longer connected", async () => {
			const roomId = await connectPair();
			const a = await connect(alice, "/chat");
			const b = await connect(bob, "/chat");
			await join(a, roomId);
			await join(b, roomId);

			await request(app).delete(`/users/${bob.id}/like`).set(bearer(alice)).expect(200);
			const refused = nextEvent<SocketError>(a, "error");
			const silent = expectNoEvent(b, "newMessage", 500);
			a.emit("message", { chat_room_id: roomId, content: "still there?" });
			expect((await refused).code).toBe("NOT_CONNECTED");
			await silent;
		});

		it("relays typing only to the other members of a joined room", async () => {
			const roomId = await connectPair();
			const a = await connect(alice, "/chat");
			const b = await connect(bob, "/chat");

			const notYet = expectNoEvent(b, "userTyping");
			a.emit("typing", { roomId, isTyping: true });
			await notYet;

			await join(a, roomId);
			await join(b, roomId);
			const typing = nextEvent<{ userId: string; isTyping: boolean }>(b, "userTyping");
			a.emit("typing", { roomId, isTyping: true });
			expect(await typing).toEqual({ userId: alice.id, isTyping: true });

			const leaveDone = expectNoEvent(b, "userTyping");
			b.emit("leave", { roomId });
			await new Promise((resolve) => setTimeout(resolve, 100));
			a.emit("typing", { roomId, isTyping: false });
			await leaveDone;
		});

		it("opens the room with a user and invites them", async () => {
			const roomId = await connectPair();
			const a = await connect(alice, "/chat");
			const b = await connect(bob, "/chat");

			const bad = nextEvent<SocketError>(a, "error");
			a.emit("join:withUser", { userId: "nope" });
			expect((await bad).code).toBe("BAD_REQUEST");

			const invite = nextEvent<{ roomId: string; fromUserId: string }>(b, "chat:invite");
			const joined = nextEvent<{ roomId: string }>(a, "joined");
			a.emit("join:withUser", bob.id);
			expect(await joined).toEqual({ roomId });
			expect(await invite).toEqual({ roomId, fromUserId: alice.id });

			const carol = await makeUser({
				username: "carol",
				gender: "female",
				at: ROME,
				withPhoto: true,
			});
			const refused = nextEvent<SocketError>(a, "error");
			a.emit("join:withUser", { userId: carol.id });
			expect((await refused).code).toBe("NOT_CONNECTED");
		});

		it("pushes a message sent over REST to the sockets in the room", async () => {
			const roomId = await connectPair();
			const b = await connect(bob, "/chat");
			await join(b, roomId);
			const pushed = nextEvent<{ content: string }>(b, "newMessage");
			await request(app)
				.post(`/chat/${roomId}/messages`)
				.set(bearer(alice))
				.send({ content: "via REST" })
				.expect(201);
			expect((await pushed).content).toBe("via REST");
		});
	});

	describe("notifications", () => {
		it("pushes a new notification to every socket of the recipient", async () => {
			const socket = await connect(bob);
			const pushed = nextEvent<{ type: string; actor_id?: string }>(socket, "notification", 8000);
			await request(app).post(`/users/${bob.id}/like`).set(bearer(alice)).expect(200);
			expect(await pushed).toMatchObject({ type: "LIKE" });
		});

		it("marks a notification delivered and read over the socket, only for its owner", async () => {
			await request(app).post(`/users/${bob.id}/like`).set(bearer(alice)).expect(200);
			const [row] = await waitForNotification(bob.id, "LIKE", alice.id);
			const read = async () =>
				(await testQuery("SELECT delivered_at, read_at FROM notifications WHERE id = $1", [row.id]))
					.rows[0];

			const intruder = await connect(alice);
			intruder.emit("notification:markRead", { notificationId: row.id });
			intruder.emit("notification:ack", { notificationId: row.id });
			await new Promise((resolve) => setTimeout(resolve, 300));
			expect(await read()).toEqual({ delivered_at: null, read_at: null });

			const socket = await connect(bob);
			socket.emit("notification:ack", { notificationId: "nope" });
			socket.emit("notification:ack", { notificationId: row.id });
			expect((await waitFor(read, (r) => r.delivered_at !== null)).delivered_at).not.toBeNull();

			const confirmed = nextEvent<{ notificationId: string }>(socket, "notification:read");
			socket.emit("notification:markRead", { notificationId: row.id });
			expect(await confirmed).toEqual({ notificationId: row.id });
			expect((await read()).read_at).not.toBeNull();
		});

		it("tells the user's sockets when everything was read over REST", async () => {
			const socket = await connect(bob);
			const allRead = nextEvent(socket, "notifications:allRead");
			await request(app).post("/notifications/mark-all-read").set(bearer(bob)).expect(200);
			await allRead;
		});

		it("emits to the user's room directly", async () => {
			const socket = await connect(bob);
			const notification = nextEvent<{ id: string }>(socket, "notification");
			const read = nextEvent<{ notificationId: string }>(socket, "notification:read");
			const all = nextEvent(socket, "notifications:allRead");
			emitNotificationToUser(bob.id, { id: "n1", type: "LIKE" } as never);
			emitNotificationRead(bob.id, "n1");
			emitAllNotificationsRead(bob.id);
			expect((await notification).id).toBe("n1");
			expect(await read).toEqual({ notificationId: "n1" });
			await all;
		});
	});
});
