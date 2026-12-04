import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import type { Express } from "express";
import request from "supertest";
import { server } from "../../src/server";
import { createTestApp } from "../helpers/app.helper";
import { createUserAndAccessToken } from "../helpers/auth.helper";
import { clearDatabase, closeTestPool, testQuery } from "../helpers/database.helper";

type User = { userId: string; token: string };

const inDays = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString();

async function connect(a: User, b: User): Promise<void> {
	const [u1, u2] = a.userId < b.userId ? [a.userId, b.userId] : [b.userId, a.userId];
	await testQuery(
		"INSERT INTO user_likes (liker_id, liked_id, is_like) VALUES ($1, $2, true), ($2, $1, true)",
		[a.userId, b.userId],
	);
	await testQuery("INSERT INTO matches (user1_id, user2_id) VALUES ($1, $2)", [u1, u2]);
}

describe("Dates routes", () => {
	let app: Express;
	let alice: User;
	let bob: User;
	let carol: User;

	const auth = (u: User) => ({ Authorization: `Bearer ${u.token}` });
	const propose = (from: User, to: User, overrides: Record<string, unknown> = {}) =>
		request(app)
			.post("/dates")
			.set(auth(from))
			.send({ userId: to.userId, startsAt: inDays(3), place: "Café de Flore", ...overrides });

	beforeAll(async () => {
		app = await createTestApp();
	});

	afterAll(async () => {
		await closeTestPool();
		server.close();
	});

	beforeEach(async () => {
		await clearDatabase();
		const mk = (n: string) => createUserAndAccessToken({ email: `${n}@dates.test`, username: n });
		alice = await mk("alice");
		bob = await mk("bob");
		carol = await mk("carol");
		await connect(alice, bob);
	});

	it("lets a connected user propose a date and lists it as pending for both", async () => {
		const res = await propose(alice, bob, { note: "Coffee?" });
		expect(res.status).toBe(201);
		expect(res.body).toMatchObject({
			status: "pending",
			place: "Café de Flore",
			note: "Coffee?",
			direction: "outgoing",
			proposer: { id: alice.userId, name: "alice" },
			recipient: { id: bob.userId, name: "bob" },
		});
		expect(JSON.stringify(res.body)).not.toMatch(/email|password/);

		const bobs = await request(app).get("/dates").query({ scope: "pending" }).set(auth(bob));
		expect(bobs.status).toBe(200);
		expect(bobs.body.data).toHaveLength(1);
		expect(bobs.body.data[0]).toMatchObject({ id: res.body.id, direction: "incoming" });

		// The recipient is notified through the BullMQ pipeline.
		let notified = 0;
		for (let i = 0; i < 50 && notified === 0; i++) {
			const rows = await testQuery(
				"SELECT 1 FROM notifications WHERE user_id = $1 AND actor_id = $2 AND type = 'DATE_PROPOSED'",
				[bob.userId, alice.userId],
			);
			notified = rows.rowCount ?? 0;
			if (notified === 0) await new Promise((resolve) => setTimeout(resolve, 100));
		}
		expect(notified).toBe(1);
	});

	it("refuses users who are not connected with 403", async () => {
		const res = await propose(alice, carol);
		expect(res.status).toBe(403);
		expect(res.body.error).toBe("NOT_CONNECTED");
	});

	it("refuses a connected pair once one blocked the other", async () => {
		await testQuery("INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)", [
			bob.userId,
			alice.userId,
		]);
		const res = await propose(alice, bob);
		expect(res.status).toBe(403);
	});

	it("rejects a past, too distant or malformed date with 400", async () => {
		expect((await propose(alice, bob, { startsAt: inDays(-1) })).status).toBe(400);
		expect((await propose(alice, bob, { startsAt: inDays(400) })).status).toBe(400);
		expect((await propose(alice, bob, { startsAt: "tomorrow" })).status).toBe(400);
		expect((await propose(alice, bob, { place: "   " })).status).toBe(400);
		expect((await propose(alice, bob, { place: "x".repeat(121) })).status).toBe(400);
		expect((await propose(alice, bob, { note: "x".repeat(501) })).status).toBe(400);
		expect((await propose(alice, bob, { userId: "not-a-uuid" })).status).toBe(400);
		expect((await propose(alice, alice)).status).toBe(400);
		const list = await request(app).get("/dates").query({ scope: "bogus" }).set(auth(alice));
		expect(list.status).toBe(400);
	});

	it("lets only the recipient accept, then shows the date as upcoming", async () => {
		const { body: date } = await propose(alice, bob);

		const byProposer = await request(app).post(`/dates/${date.id}/accept`).set(auth(alice));
		expect(byProposer.status).toBe(403);
		const byStranger = await request(app).post(`/dates/${date.id}/accept`).set(auth(carol));
		expect(byStranger.status).toBe(404);

		const accepted = await request(app).post(`/dates/${date.id}/accept`).set(auth(bob));
		expect(accepted.status).toBe(200);
		expect(accepted.body.status).toBe("accepted");
		expect(accepted.body.responded_at).toEqual(expect.any(String));

		const again = await request(app).post(`/dates/${date.id}/decline`).set(auth(bob));
		expect(again.status).toBe(409);

		const upcoming = await request(app).get("/dates").query({ scope: "upcoming" }).set(auth(alice));
		expect(upcoming.body.data.map((d: { id: string }) => d.id)).toEqual([date.id]);
	});

	it("lets the proposer cancel a pending date, but not the recipient", async () => {
		const { body: date } = await propose(alice, bob);

		const byRecipient = await request(app).post(`/dates/${date.id}/cancel`).set(auth(bob));
		expect(byRecipient.status).toBe(403);

		const cancelled = await request(app).post(`/dates/${date.id}/cancel`).set(auth(alice));
		expect(cancelled.status).toBe(200);
		expect(cancelled.body.status).toBe("cancelled");

		const accept = await request(app).post(`/dates/${date.id}/accept`).set(auth(bob));
		expect(accept.status).toBe(409);

		const past = await request(app).get("/dates").query({ scope: "past" }).set(auth(bob));
		expect(past.body.data.map((d: { id: string }) => d.id)).toEqual([date.id]);
	});

	it("can be proposed from a chat room id", async () => {
		const [u1, u2] = alice.userId < bob.userId ? [alice, bob] : [bob, alice];
		const room = await testQuery(
			"INSERT INTO chat_rooms (user1_id, user2_id) VALUES ($1, $2) RETURNING id",
			[u1.userId, u2.userId],
		);
		const res = await request(app)
			.post("/dates")
			.set(auth(alice))
			.send({ chatRoomId: room.rows[0].id, startsAt: inDays(2), place: "Parc" });
		expect(res.status).toBe(201);
		expect(res.body.recipient.id).toBe(bob.userId);

		const notMine = await request(app)
			.post("/dates")
			.set(auth(carol))
			.send({ chatRoomId: room.rows[0].id, startsAt: inDays(2), place: "Parc" });
		expect(notMine.status).toBe(404);
	});
});
