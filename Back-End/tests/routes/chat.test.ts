import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import type { Express } from "express";
import request from "supertest";
import type { components } from "../../src/generated/typescript/api";
import { server } from "../../src/server";
import { createTestApp } from "../helpers/app.helper";
import { createUserAndAccessToken } from "../helpers/auth.helper";
import { clearDatabase, closeTestPool, testQuery } from "../helpers/database.helper";

type ChatRoom = components["schemas"]["ChatRoom"];
type ChatMessagesPaginatedResponse = components["schemas"]["ChatMessagesPaginatedResponse"];

/** Two mutual likes and the match row, as POST /users/:id/like would leave them. */
async function connect(a: string, b: string): Promise<void> {
	await testQuery(
		"INSERT INTO user_likes (liker_id, liked_id) VALUES ($1, $2), ($2, $1) ON CONFLICT DO NOTHING",
		[a, b],
	);
	await testQuery(
		"INSERT INTO matches (user1_id, user2_id) VALUES (LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid)) ON CONFLICT DO NOTHING",
		[a, b],
	);
}

describe("Chat Routes", () => {
	let app: Express;
	let authUser1: { userId: string; token: string };
	let authUser2: { userId: string; token: string };
	let chatRoomId: string;

	beforeAll(async () => {
		app = await createTestApp();
	});

	afterAll(async () => {
		await closeTestPool();
		server.close();
	});

	beforeEach(async () => {
		await clearDatabase();

		// Create two users and generate valid access tokens without hitting /auth/login
		const u1 = await createUserAndAccessToken({
			email: "user1@test.com",
			username: "user1",
			firstName: "John",
			lastName: "Doe",
			password: "TestPassword123!",
			birthDate: "1995-05-15",
			gender: "male",
			bio: "Test user 1",
		});

		const u2 = await createUserAndAccessToken({
			email: "user2@test.com",
			username: "user2",
			firstName: "Jane",
			lastName: "Smith",
			password: "TestPassword123!",
			birthDate: "1993-08-20",
			gender: "female",
			bio: "Test user 2",
		});

		authUser1 = { userId: u1.userId, token: u1.token };
		authUser2 = { userId: u2.userId, token: u2.token };

		// Create a chat room
		const chatRoomResult = await testQuery(
			"INSERT INTO chat_rooms (user1_id, user2_id) VALUES ($1, $2) RETURNING id",
			[
				authUser1.userId < authUser2.userId ? authUser1.userId : authUser2.userId,
				authUser1.userId < authUser2.userId ? authUser2.userId : authUser1.userId,
			],
		);
		chatRoomId = chatRoomResult.rows[0].id;
		// Chat is only usable between connected users: a match (from two likes).
		await connect(authUser1.userId, authUser2.userId);

		// Create some test messages
		await testQuery(
			`INSERT INTO chat_messages (chat_room_id, sender_id, message_type, content) 
       VALUES ($1, $2, 'text', 'Hello from user 1'), 
              ($1, $3, 'text', 'Hello from user 2'),
              ($1, $2, 'text', 'How are you?'),
              ($1, $3, 'text', 'I am fine, thanks!')`,
			[chatRoomId, authUser1.userId, authUser2.userId],
		);
	});

	describe("GET /chat/user", () => {
		it("should return user chat rooms", async () => {
			const response = await request(app)
				.get("/chat/user")
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(200);

			const rooms = response.body as ChatRoom[];
			expect(Array.isArray(rooms)).toBe(true);
			expect(rooms).toHaveLength(1);
			expect(rooms[0]).toHaveProperty("id", chatRoomId);
			expect(rooms[0]).toHaveProperty("small_user1");
			expect(rooms[0]).toHaveProperty("small_user2");
		});

		it("should return 401 without auth token", async () => {
			await request(app).get("/chat/user").expect(401);
		});
	});

	describe("GET /chat/:id", () => {
		it("should return specific chat room", async () => {
			const response = await request(app)
				.get(`/chat/${chatRoomId}`)
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(200);

			const room = response.body as ChatRoom;
			expect(room).toHaveProperty("id", chatRoomId);
			expect(room).toHaveProperty("small_user1");
			expect(room).toHaveProperty("small_user2");
		});

		it("should return 404 for non-existent chat room", async () => {
			const fakeId = "123e4567-e89b-12d3-a456-426614174000";
			await request(app)
				.get(`/chat/${fakeId}`)
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(404);
		});
	});

	describe("GET /chat/:id/messages", () => {
		it("should return paginated messages with default pagination", async () => {
			const response = await request(app)
				.get(`/chat/${chatRoomId}/messages`)
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(200);

			const payload = response.body as ChatMessagesPaginatedResponse;
			expect(payload).toHaveProperty("data");
			expect(payload).toHaveProperty("meta");
			expect(payload).toHaveProperty("links");

			expect(Array.isArray(payload.data)).toBe(true);
			expect(payload.data).toHaveLength(4);

			expect(payload.meta).toMatchObject({
				total_items: 4,
				total_pages: 1,
				current_page: 1,
				per_page: 10,
				has_previous: false,
				has_next: false,
			});

			expect(payload.links).toHaveProperty("first");
			expect(payload.links).toHaveProperty("last");
			expect(payload.links).toHaveProperty("self");
		});

		it("should return paginated messages with custom pagination", async () => {
			const response = await request(app)
				.get(`/chat/${chatRoomId}/messages`)
				.query({ page: 1, limit: 2, sort: "created_at", order: "asc" })
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(200);

			const payload = response.body as ChatMessagesPaginatedResponse;
			expect(payload.data).toHaveLength(2);
			expect(payload.meta).toMatchObject({
				total_items: 4,
				total_pages: 2,
				current_page: 1,
				per_page: 2,
				has_previous: false,
				has_next: true,
			});

			// Check that messages are sorted by created_at ASC
			const messages = payload.data;
			expect(messages[0].content).toBe("Hello from user 1");
			expect(messages[1].content).toBe("Hello from user 2");
		});

		it("should return second page of messages", async () => {
			const response = await request(app)
				.get(`/chat/${chatRoomId}/messages`)
				.query({ page: 2, limit: 2, sort: "created_at", order: "asc" })
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(200);

			const payload = response.body as ChatMessagesPaginatedResponse;
			expect(payload.data).toHaveLength(2);
			expect(payload.meta).toMatchObject({
				total_items: 4,
				total_pages: 2,
				current_page: 2,
				per_page: 2,
				has_previous: true,
				has_next: false,
			});

			const messages = payload.data;
			expect(messages[0].content).toBe("How are you?");
			expect(messages[1].content).toBe("I am fine, thanks!");
		});

		it("should return 403 for unauthorized chat room access", async () => {
			// Create a third user
			const authUser3 = await createUserAndAccessToken({
				email: "user3@test.com",
				username: "user3",
				firstName: "Bob",
				lastName: "Wilson",
				password: "TestPassword123!",
				birthDate: "1990-01-01",
				gender: "male",
			});

			// Create a chat room between user2 and user3 (excluding user1)
			const anotherChatResult = await testQuery(
				"INSERT INTO chat_rooms (user1_id, user2_id) VALUES ($1, $2) RETURNING id",
				[authUser2.userId, authUser3.userId].sort(),
			);

			// User1 should not be able to access this chat room
			await request(app)
				.get(`/chat/${anotherChatResult.rows[0].id}/messages`)
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(403);
		});
	});

	describe("DELETE /chat/:id", () => {
		it("should delete chat room", async () => {
			await request(app)
				.delete(`/chat/${chatRoomId}`)
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(204);

			// Verify chat room is deleted
			const result = await testQuery("SELECT * FROM chat_rooms WHERE id = $1", [chatRoomId]);
			expect(result.rows).toHaveLength(0);
		});

		it("should return 404 for non-existent chat room", async () => {
			const fakeId = "123e4567-e89b-12d3-a456-426614174000";
			await request(app)
				.delete(`/chat/${fakeId}`)
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(404);
		});
	});
	describe("chat requires a connection", () => {
		it("refuses messages and history once the pair is no longer connected", async () => {
			await testQuery("DELETE FROM matches");

			const history = await request(app)
				.get(`/chat/${chatRoomId}/messages`)
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(403);
			expect(history.body.error).toBe("NOT_CONNECTED");

			const send = await request(app)
				.post(`/chat/${chatRoomId}/messages`)
				.set("Authorization", `Bearer ${authUser1.token}`)
				.send({ content: "hello?" })
				.expect(403);
			expect(send.body.error).toBe("NOT_CONNECTED");

			const rooms = await request(app)
				.get("/chat/user")
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(200);
			expect(rooms.body).toHaveLength(0);
		});

		it("refuses chat when either user blocked the other, even with a match", async () => {
			await testQuery("INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)", [
				authUser2.userId,
				authUser1.userId,
			]);
			await request(app)
				.get(`/chat/${chatRoomId}`)
				.set("Authorization", `Bearer ${authUser1.token}`)
				.expect(403);
		});

		it("sends a message between connected users", async () => {
			const response = await request(app)
				.post(`/chat/${chatRoomId}/messages`)
				.set("Authorization", `Bearer ${authUser1.token}`)
				.send({ content: "  hi there  " })
				.expect(201);
			expect(response.body).toMatchObject({
				chat_room_id: chatRoomId,
				sender_id: authUser1.userId,
				content: "hi there",
				message_type: "text",
			});
		});

		it("rejects an empty message", async () => {
			await request(app)
				.post(`/chat/${chatRoomId}/messages`)
				.set("Authorization", `Bearer ${authUser1.token}`)
				.send({ content: "   " })
				.expect(400);
		});
	});
});
