import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import type { Express } from "express";
import request from "supertest";
import { server } from "../../src/server";
import { blurCoordinates } from "../../src/services/users-map.service";
import { createTestApp } from "../helpers/app.helper";
import { createUserAndAccessToken } from "../helpers/auth.helper";
import { clearDatabase, closeTestPool, testQuery } from "../helpers/database.helper";

type MapPoint = {
	id: string;
	name: string;
	age: number | null;
	fame_rating: number;
	online_status: boolean;
	main_photo_url: string | null;
	latitude: number;
	longitude: number;
};

const PARIS_BOX = { north: "49", south: "48.5", east: "2.6", west: "2.0" };

async function placeUser(userId: string, lng: number, lat: number): Promise<void> {
	await testQuery(
		"UPDATE users SET location = ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography WHERE id = $1",
		[userId, lng, lat],
	);
}

describe("GET /users/map", () => {
	let app: Express;
	let caller: { userId: string; token: string };
	let inside: { userId: string };
	let outside: { userId: string };
	let blocker: { userId: string };
	let blockedByCaller: { userId: string };

	beforeAll(async () => {
		app = await createTestApp();
	});

	afterAll(async () => {
		await closeTestPool();
		server.close();
	});

	beforeEach(async () => {
		await clearDatabase();
		const mk = (n: string) =>
			createUserAndAccessToken({ email: `${n}@map.test`, username: n, birthDate: "1995-03-10" });
		caller = await mk("caller");
		inside = await mk("inside");
		outside = await mk("outside");
		blocker = await mk("blocker");
		blockedByCaller = await mk("blockedbycaller");

		await placeUser(caller.userId, 2.35, 48.85);
		await placeUser(inside.userId, 2.3522, 48.8566);
		await placeUser(outside.userId, 12.4964, 41.9028); // Rome
		await placeUser(blocker.userId, 2.34, 48.86);
		await placeUser(blockedByCaller.userId, 2.33, 48.87);
		await testQuery("INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2), ($3, $4)", [
			blocker.userId,
			caller.userId,
			caller.userId,
			blockedByCaller.userId,
		]);
	});

	it("returns only visible users inside the box, blurred and without private fields", async () => {
		const res = await request(app)
			.get("/users/map")
			.query(PARIS_BOX)
			.set("Authorization", `Bearer ${caller.token}`);

		expect(res.status).toBe(200);
		const points = res.body.data as MapPoint[];
		expect(points.map((p) => p.id)).toEqual([inside.userId]);
		expect(res.body.truncated).toBe(false);

		const [point] = points;
		expect(Object.keys(point).sort()).toEqual(
			[
				"age",
				"fame_rating",
				"id",
				"latitude",
				"longitude",
				"main_photo_url",
				"name",
				"online_status",
			].sort(),
		);
		expect(JSON.stringify(res.body)).not.toMatch(/email|password/);
		expect(point.name).toBe("inside");
		// The position is blurred, not exact, but stays within about a kilometre.
		expect(point).toMatchObject(blurCoordinates(inside.userId, 48.8566, 2.3522));
		expect(point.latitude).not.toBe(48.8566);
		expect(Math.abs(point.latitude - 48.8566)).toBeLessThan(0.011);
		expect(Math.abs(point.longitude - 2.3522)).toBeLessThan(0.011);
	});

	it("handles a whole-world box", async () => {
		const res = await request(app)
			.get("/users/map")
			.query({ north: "90", south: "-90", east: "180", west: "-180" })
			.set("Authorization", `Bearer ${caller.token}`);
		expect(res.status).toBe(200);
		const ids = (res.body.data as MapPoint[]).map((p) => p.id).sort();
		expect(ids).toEqual([inside.userId, outside.userId].sort());
	});

	it("rejects a malformed or inverted box with 400", async () => {
		const auth = { Authorization: `Bearer ${caller.token}` };
		const missing = await request(app).get("/users/map").query({ north: "49" }).set(auth);
		expect(missing.status).toBe(400);
		const inverted = await request(app)
			.get("/users/map")
			.query({ ...PARIS_BOX, south: "50" })
			.set(auth);
		expect(inverted.status).toBe(400);
		const injected = await request(app)
			.get("/users/map")
			.query({ ...PARIS_BOX, west: "2;DROP TABLE users" })
			.set(auth);
		expect(injected.status).toBe(400);
		const tooMany = await request(app)
			.get("/users/map")
			.query({ ...PARIS_BOX, limit: "5000" })
			.set(auth);
		expect(tooMany.status).toBe(400);
	});

	it("requires authentication", async () => {
		const res = await request(app).get("/users/map").query(PARIS_BOX);
		expect(res.status).toBe(401);
	});
});
