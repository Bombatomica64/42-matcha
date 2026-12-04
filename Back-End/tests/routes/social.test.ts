/**
 * Profiles of other users, likes, connections, blocks, reports, the visitor/liker/match lists,
 * notifications, profile editing, IP location on login and presence.
 */

import type { Express } from "express";
import { Server } from "socket.io";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server } from "../../src/server";
import { markOfflineIfLastSocket, markOnline } from "../../src/sockets/connection.socket";
import { createAndEmitNotification } from "../../src/utils/notification-worker";
import { createTestApp } from "../helpers/app.helper";
import { createUserAndTokens } from "../helpers/auth.helper";
import { clearDatabase, closeTestPool, testQuery } from "../helpers/database.helper";
import {
	bearer,
	countNotificationsAfterQueueDrains,
	makeUser,
	ROME,
	ROME_NEARBY,
	type SocialUser,
	waitForNotification,
} from "../helpers/social.helper";

describe("Social features", () => {
	let app: Express;
	let alice: SocialUser;
	let bob: SocialUser;

	const like = (from: SocialUser, to: SocialUser) =>
		request(app).post(`/users/${to.id}/like`).set(bearer(from));
	const unlike = (from: SocialUser, to: SocialUser) =>
		request(app).delete(`/users/${to.id}/like`).set(bearer(from));
	const view = (from: SocialUser, to: SocialUser) =>
		request(app).get(`/users/${to.id}`).set(bearer(from));
	const block = (from: SocialUser, to: SocialUser) =>
		request(app).post(`/users/${to.id}/block`).set(bearer(from));

	async function roomOf(a: SocialUser, b: SocialUser): Promise<string | null> {
		const result = await testQuery(
			"SELECT id FROM chat_rooms WHERE user1_id = LEAST($1::uuid, $2::uuid) AND user2_id = GREATEST($1::uuid, $2::uuid)",
			[a.id, b.id],
		);
		return result.rows[0]?.id ?? null;
	}

	beforeAll(async () => {
		app = await createTestApp();
	});

	afterAll(async () => {
		await closeTestPool();
		server.close();
	});

	beforeEach(async () => {
		await clearDatabase();
		alice = await makeUser({
			username: "alice",
			gender: "female",
			at: ROME,
			tags: ["music"],
			withPhoto: true,
		});
		bob = await makeUser({
			username: "bob",
			gender: "male",
			at: ROME_NEARBY,
			tags: ["music", "chess"],
			withPhoto: true,
		});
	});

	describe("GET /users/:id", () => {
		it("returns a public profile with the relation, and never the email", async () => {
			const response = await view(alice, bob).expect(200);
			const user = response.body.user;
			expect(user).toMatchObject({ id: bob.id, name: "bob", common_tags: 1 });
			expect(user).not.toHaveProperty("email");
			expect(user).not.toHaveProperty("password");
			expect(user.distance_km).toBeGreaterThan(0);
			expect(user.relation).toEqual({
				liked_by_me: false,
				likes_me: false,
				connected: false,
				blocked_by_me: false,
				reported_by_me: false,
			});
		});

		it("records the visit, lists the visitor and sends PROFILE_VIEW", async () => {
			await view(alice, bob).expect(200);
			await view(alice, bob).expect(200);

			const visitors = await request(app).get("/users/me/visitors").set(bearer(bob)).expect(200);
			expect(visitors.body.data).toHaveLength(1); // one row per visitor
			expect(visitors.body.data[0].user).toMatchObject({ id: alice.id, name: "alice" });
			expect(visitors.body.data[0].user).not.toHaveProperty("email");
			expect(typeof visitors.body.data[0].viewed_at).toBe("string");

			expect(await waitForNotification(bob.id, "PROFILE_VIEW", alice.id)).not.toHaveLength(0);
		});

		it("is a 404 when the target blocked the caller", async () => {
			await block(bob, alice).expect(200);
			await view(alice, bob).expect(404);
		});

		it("records no visit and no notification when the caller blocked the target", async () => {
			await block(alice, bob).expect(200);
			const response = await view(alice, bob).expect(200);
			expect(response.body.user.relation.blocked_by_me).toBe(true);
			const views = await testQuery("SELECT COUNT(*)::int AS n FROM profile_views");
			expect(views.rows[0].n).toBe(0);
			expect(await countNotificationsAfterQueueDrains(bob.id, "PROFILE_VIEW", alice.id)).toBe(0);
		});

		it("is a 404 for an unknown or malformed id", async () => {
			await request(app)
				.get("/users/00000000-0000-4000-8000-000000000000")
				.set(bearer(alice))
				.expect(404);
			await request(app).get("/users/not-a-uuid").set(bearer(alice)).expect(404);
		});
	});

	describe("likes and connections", () => {
		it("refuses a like without a profile picture", async () => {
			const noPhoto = await makeUser({ username: "nophoto", gender: "male", at: ROME });
			const response = await like(noPhoto, alice).expect(403);
			expect(response.body.error).toBe("NO_PROFILE_PICTURE");
		});

		it("refuses liking yourself, unknown users and blocked users", async () => {
			await like(alice, alice).expect(400);
			await request(app)
				.post("/users/00000000-0000-4000-8000-000000000000/like")
				.set(bearer(alice))
				.expect(404);
			await block(bob, alice).expect(200);
			const response = await like(alice, bob).expect(403);
			expect(response.body.error).toBe("BLOCKED");
		});

		it("a like notifies LIKE; the like back connects both, opens a chat and notifies MATCH", async () => {
			expect((await like(alice, bob).expect(200)).body).toEqual({ liked: true, connected: false });
			expect(await waitForNotification(bob.id, "LIKE", alice.id)).not.toHaveLength(0);
			expect(await roomOf(alice, bob)).toBeNull();

			expect((await like(bob, alice).expect(200)).body).toEqual({ liked: true, connected: true });
			expect(await roomOf(alice, bob)).not.toBeNull();
			expect(await waitForNotification(alice.id, "MATCH", bob.id)).not.toHaveLength(0);
			expect(await waitForNotification(bob.id, "MATCH", alice.id)).not.toHaveLength(0);

			const relation = (await view(alice, bob).expect(200)).body.user.relation;
			expect(relation).toMatchObject({ liked_by_me: true, likes_me: true, connected: true });
		});

		it("is idempotent", async () => {
			await like(alice, bob).expect(200);
			await like(alice, bob).expect(200);
			const likes = await testQuery("SELECT COUNT(*)::int AS n FROM user_likes");
			expect(likes.rows[0].n).toBe(1);
		});

		it("unlike removes the connection, disables the chat and notifies UNLIKE", async () => {
			await like(alice, bob).expect(200);
			await like(bob, alice).expect(200);
			const roomId = await roomOf(alice, bob);
			await request(app).get(`/chat/${roomId}/messages`).set(bearer(bob)).expect(200);

			expect((await unlike(alice, bob).expect(200)).body).toEqual({
				liked: false,
				connected: false,
			});
			expect(await waitForNotification(bob.id, "UNLIKE", alice.id)).not.toHaveLength(0);
			const matches = await testQuery("SELECT COUNT(*)::int AS n FROM matches");
			expect(matches.rows[0].n).toBe(0);

			const chat = await request(app).get(`/chat/${roomId}/messages`).set(bearer(bob)).expect(403);
			expect(chat.body.error).toBe("NOT_CONNECTED");
		});
	});

	describe("pass (swipe left)", () => {
		const pass = (from: SocialUser, to: SocialUser) =>
			request(app).post(`/users/${to.id}/pass`).set(bearer(from));
		const discoverIds = async (user: SocialUser): Promise<string[]> =>
			(await request(app).get("/users/discover").set(bearer(user)).expect(200)).body.data.map(
				(u: { id: string }) => u.id,
			);

		it("hides the user from discover without notifying or counting, and can be undone", async () => {
			expect(await discoverIds(alice)).toContain(bob.id);

			expect((await pass(alice, bob).expect(200)).body).toEqual({ passed: true });
			await pass(alice, bob).expect(200);
			expect(await discoverIds(alice)).not.toContain(bob.id);
			expect(await countNotificationsAfterQueueDrains(bob.id, "LIKE", alice.id)).toBe(0);
			const relation = (await view(bob, alice).expect(200)).body.user.relation;
			expect(relation.likes_me).toBe(false);
			const counters = await testQuery(
				"SELECT likes_received_count AS n FROM users WHERE id = $1",
				[bob.id],
			);
			expect(counters.rows[0].n).toBe(0);

			const undo = await request(app)
				.delete(`/users/${bob.id}/pass`)
				.set(bearer(alice))
				.expect(200);
			expect(undo.body).toEqual({ passed: false });
			expect(await discoverIds(alice)).toContain(bob.id);
		});

		it("a later like replaces the pass, and a pass never removes a like", async () => {
			await pass(alice, bob).expect(200);
			expect((await like(alice, bob).expect(200)).body).toEqual({ liked: true, connected: false });
			expect(await waitForNotification(bob.id, "LIKE", alice.id)).not.toHaveLength(0);

			await pass(alice, bob).expect(200);
			const relation = (await view(alice, bob).expect(200)).body.user.relation;
			expect(relation.liked_by_me).toBe(true);
		});

		it("refuses yourself and unknown or malformed ids", async () => {
			await pass(alice, alice).expect(400);
			await request(app)
				.post("/users/00000000-0000-4000-8000-000000000000/pass")
				.set(bearer(alice))
				.expect(404);
			await request(app).post("/users/nope/pass").set(bearer(alice)).expect(404);
		});
	});

	describe("block", () => {
		it("removes likes and the match in both directions and can be undone", async () => {
			await like(alice, bob).expect(200);
			await like(bob, alice).expect(200);

			expect((await block(alice, bob).expect(200)).body).toEqual({ blocked: true });
			const counts = await testQuery(
				"SELECT (SELECT COUNT(*) FROM user_likes)::int AS likes, (SELECT COUNT(*) FROM matches)::int AS matches",
			);
			expect(counts.rows[0]).toEqual({ likes: 0, matches: 0 });

			const roomId = await roomOf(alice, bob);
			await request(app).get(`/chat/${roomId}`).set(bearer(bob)).expect(403);

			const unblocked = await request(app)
				.delete(`/users/${bob.id}/block`)
				.set(bearer(alice))
				.expect(200);
			expect(unblocked.body).toEqual({ blocked: false });
		});

		it("hides earlier notifications from the blocked user and creates no new ones", async () => {
			await like(alice, bob).expect(200);
			expect(await waitForNotification(bob.id, "LIKE", alice.id)).not.toHaveLength(0);

			await block(bob, alice).expect(200);
			const list = await request(app).get("/notifications").set(bearer(bob)).expect(200);
			expect(list.body.data).toEqual([]);

			// Whatever path queues it, the worker stores nothing for a blocked pair.
			expect(await createAndEmitNotification(bob.id, alice.id, "MESSAGE", null)).toBeNull();
			const rows = await testQuery(
				"SELECT COUNT(*)::int AS n FROM notifications WHERE type = 'MESSAGE'",
			);
			expect(rows.rows[0].n).toBe(0);
		});
	});

	describe("POST /users/:id/report", () => {
		it("returns 201 the first time and 200 on a repeat", async () => {
			const first = await request(app)
				.post(`/users/${bob.id}/report`)
				.set(bearer(alice))
				.send({ reason: "fake account" })
				.expect(201);
			expect(first.body).toEqual({ reported: true });
			await request(app).post(`/users/${bob.id}/report`).set(bearer(alice)).send({}).expect(200);
			const reports = await testQuery("SELECT reason FROM user_reports");
			expect(reports.rows).toEqual([{ reason: "fake account" }]);
			expect((await view(alice, bob)).body.user.relation.reported_by_me).toBe(true);
		});

		it("rejects a reason longer than 255 characters", async () => {
			await request(app)
				.post(`/users/${bob.id}/report`)
				.set(bearer(alice))
				.send({ reason: "x".repeat(256) })
				.expect(400);
		});
	});

	describe("lists", () => {
		it("GET /users/me/likers shows who liked me and whether we are connected", async () => {
			const carol = await makeUser({ username: "carol", gender: "female", withPhoto: true });
			await like(alice, bob).expect(200);
			await like(carol, bob).expect(200);
			await like(bob, carol).expect(200);

			const response = await request(app).get("/users/me/likers").set(bearer(bob)).expect(200);
			const rows: Array<{ user: { name: string }; connected: boolean; liked_at: string }> =
				response.body.data;
			expect(rows.map((r) => [r.user.name, r.connected]).sort()).toEqual([
				["alice", false],
				["carol", true],
			]);
			expect(response.body.meta.total_items).toBe(2);
		});

		it("GET /users/me/matches lists connections with their chat room", async () => {
			await like(alice, bob).expect(200);
			await like(bob, alice).expect(200);
			const response = await request(app).get("/users/me/matches").set(bearer(alice)).expect(200);
			expect(response.body.data).toHaveLength(1);
			expect(response.body.data[0]).toMatchObject({
				user: { id: bob.id, name: "bob" },
				chat_room_id: await roomOf(alice, bob),
			});
			expect(typeof response.body.data[0].matched_at).toBe("string");
		});

		it("returns 200 with an empty page when there is nothing", async () => {
			for (const path of ["/users/me/visitors", "/users/me/likers", "/users/me/matches"]) {
				const response = await request(app).get(path).set(bearer(alice)).expect(200);
				expect(response.body.data).toEqual([]);
			}
		});
	});

	describe("MESSAGE notification", () => {
		it("notifies the recipient of each chat message", async () => {
			await like(alice, bob).expect(200);
			await like(bob, alice).expect(200);
			const roomId = await roomOf(alice, bob);
			await request(app)
				.post(`/chat/${roomId}/messages`)
				.set(bearer(alice))
				.send({ content: "hi bob" })
				.expect(201);
			const rows = await waitForNotification(bob.id, "MESSAGE", alice.id);
			expect(rows).toHaveLength(1);

			const list = await request(app).get("/notifications").set(bearer(bob)).expect(200);
			const message = list.body.data.find((n: { type: string }) => n.type === "MESSAGE");
			expect(message.actor).toEqual({
				id: alice.id,
				name: "alice",
				main_photo_url: `/uploads/users/${alice.id}/main.png`,
			});
			expect(message.metadata.chat_room_id).toBe(roomId);
		});
	});

	describe("fame rating", () => {
		it("is computed in SQL from likes, views and matches", async () => {
			await view(alice, bob).expect(200);
			await like(alice, bob).expect(200);
			const response = await request(app).get("/users/profile").set(bearer(bob)).expect(200);
			// 5 * (0.5 * min(1, 1/1) + 0.3 * 0/20 + 0.2 * 1/50) = 2.52 -> 2.5
			expect(response.body.user.fame_rating).toBe(2.5);
			expect(response.body.user).toMatchObject({ likes_received: 1, views: 1 });
		});
	});

	describe("PATCH /users/profile", () => {
		it("updates names, email and location (which becomes manual)", async () => {
			const response = await request(app)
				.patch("/users/profile")
				.set(bearer(alice))
				.send({
					first_name: "Alicia",
					last_name: "Rossi",
					email: "alicia@example.com",
					location: { latitude: 45.07, longitude: 7.69 },
				})
				.expect(200);
			expect(response.body.user).toMatchObject({
				first_name: "Alicia",
				last_name: "Rossi",
				email: "alicia@example.com",
				location: { latitude: 45.07, longitude: 7.69 },
				location_manual: true,
				has_profile_picture: true,
			});
		});

		it("refuses an email that belongs to someone else", async () => {
			const response = await request(app)
				.patch("/users/profile")
				.set(bearer(alice))
				.send({ email: "bob@example.com" })
				.expect(400);
			expect(response.body.error).toBe("EMAIL_TAKEN");
		});

		it("refuses fame_rating and counters", async () => {
			for (const body of [
				{ fame_rating: 5 },
				{ likes_received: 100 },
				{ location: { latitude: 100, longitude: 0 } },
			]) {
				const response = await request(app).patch("/users/profile").set(bearer(alice)).send(body);
				expect(response.status).toBe(400);
				expect(response.body.error).toBe("VALIDATION_ERROR");
			}
		});
	});

	describe("location from the login IP", () => {
		it("gives a user without a location an approximate one, without making it manual", async () => {
			const user = await createUserAndTokens({ email: "nomap@example.com", username: "nomap" });
			await request(app)
				.post("/auth/login")
				.send({ email_or_username: "nomap@example.com", password: user.password })
				.expect(200);

			// Set in the background after the login response: poll for it.
			let row: { lat: number | null; manual: boolean } = { lat: null, manual: false };
			for (let i = 0; i < 50 && row.lat === null; i++) {
				const result = await testQuery(
					"SELECT ST_Y(location::geometry) AS lat, location_manual AS manual FROM users WHERE id = $1",
					[user.userId],
				);
				row = result.rows[0];
				if (row.lat === null) await new Promise((resolve) => setTimeout(resolve, 100));
			}
			// Loopback in tests: the configured fallback (42 Firenze by default).
			expect(row.lat).toBeCloseTo(43.7696, 3);
			expect(row.manual).toBe(false);
		});
	});

	describe("presence", () => {
		it("is online while a socket is connected, offline with last_seen after the last one", async () => {
			await testQuery(
				"UPDATE users SET online_status = false, last_seen = NOW() - INTERVAL '1 day' WHERE id = $1",
				[alice.id],
			);
			await markOnline(alice.id);
			let row = (await testQuery("SELECT online_status FROM users WHERE id = $1", [alice.id]))
				.rows[0];
			expect(row.online_status).toBe(true);

			const io = new Server(); // not attached to HTTP: alice has no socket left
			expect(await markOfflineIfLastSocket(io, alice.id)).toBe(true);
			row = (
				await testQuery(
					"SELECT online_status, last_seen > NOW() - INTERVAL '1 minute' AS recent FROM users WHERE id = $1",
					[alice.id],
				)
			).rows[0];
			expect(row).toEqual({ online_status: false, recent: true });

			const profile = await view(bob, alice).expect(200);
			expect(profile.body.user.online_status).toBe(false);
			expect(typeof profile.body.user.last_seen).toBe("string");
		});
	});
});
