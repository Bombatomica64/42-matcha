/** GET /users/discover and GET /users/search: who is suggested, filters and sorting. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import type { Express } from "express";
import request from "supertest";
import { server } from "../../src/server";
import { createTestApp } from "../helpers/app.helper";
import { clearDatabase, closeTestPool, testQuery } from "../helpers/database.helper";
import {
	bearer,
	MILAN,
	makeUser,
	ROME,
	ROME_NEARBY,
	type SocialUser,
} from "../helpers/social.helper";

interface Listed {
	id: string;
	name: string;
	age: number;
	distance_km: number | null;
	common_tags: number;
	fame_rating: number;
	email?: string;
}

describe("Browsing: discover and search", () => {
	let app: Express;
	let me: SocialUser;

	const names = (body: { data: Listed[] }) => body.data.map((u) => u.name);

	async function discover(query: Record<string, string | number> = {}) {
		const response = await request(app).get("/users/discover").set(bearer(me)).query(query);
		expect(response.status).toBe(200);
		return response.body as { data: Listed[]; meta: { total_items: number } };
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
		// A heterosexual man in Rome who likes music and travel.
		me = await makeUser({
			username: "me",
			gender: "male",
			orientation: "heterosexual",
			at: ROME,
			tags: ["music", "travel"],
		});
	});

	describe("two-sided orientation", () => {
		it("suggests only users whose orientation also accepts me", async () => {
			await makeUser({
				username: "straight_woman",
				gender: "female",
				orientation: "heterosexual",
				at: ROME,
			});
			await makeUser({ username: "bi_woman", gender: "female", orientation: "bisexual", at: ROME });
			await makeUser({
				username: "lesbian",
				gender: "female",
				orientation: "homosexual",
				at: ROME,
			});
			await makeUser({
				username: "straight_man",
				gender: "male",
				orientation: "heterosexual",
				at: ROME,
			});
			await makeUser({ username: "gay_man", gender: "male", orientation: "homosexual", at: ROME });

			expect(names(await discover()).sort()).toEqual(["bi_woman", "straight_woman"]);
		});

		it("treats an unset orientation as bisexual", async () => {
			await testQuery("UPDATE users SET sexual_orientation = NULL WHERE id = $1", [me.id]);
			await makeUser({ username: "gay_man", gender: "male", orientation: "homosexual", at: ROME });
			await makeUser({
				username: "straight_woman",
				gender: "female",
				orientation: "heterosexual",
				at: ROME,
			});
			expect(names(await discover()).sort()).toEqual(["gay_man", "straight_woman"]);
		});
	});

	describe("exclusions", () => {
		it("excludes users blocked in either direction, users I liked, and myself", async () => {
			const blockedByMe = await makeUser({ username: "blocked_by_me", gender: "female", at: ROME });
			const blockedMe = await makeUser({ username: "blocked_me", gender: "female", at: ROME });
			const liked = await makeUser({ username: "liked", gender: "female", at: ROME });
			await makeUser({ username: "visible", gender: "female", at: ROME });
			await testQuery(
				"INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2), ($3, $1)",
				[me.id, blockedByMe.id, blockedMe.id],
			);
			await testQuery("INSERT INTO user_likes (liker_id, liked_id) VALUES ($1, $2)", [
				me.id,
				liked.id,
			]);

			expect(names(await discover())).toEqual(["visible"]);

			// Search keeps liked users but still hides blocked ones.
			const search = await request(app).get("/users/search").set(bearer(me)).expect(200);
			expect(names(search.body).sort()).toEqual(["liked", "visible"]);
		});

		it("returns 200 with an empty page when nobody matches", async () => {
			const body = await discover();
			expect(body.data).toEqual([]);
			expect(body.meta.total_items).toBe(0);
		});

		it("never exposes email", async () => {
			await makeUser({ username: "someone", gender: "female", at: ROME });
			const body = await discover();
			expect(body.data[0]).not.toHaveProperty("email");
		});
	});

	describe("default score: same area first, then distance, tags, fame", () => {
		it("puts the same area first even with fewer tags and less fame", async () => {
			await makeUser({
				username: "far_famous",
				gender: "female",
				at: MILAN,
				tags: ["music", "travel"],
				fame: { likes: 50, views: 50, matches: 20 },
			});
			await makeUser({ username: "near_plain", gender: "female", at: ROME_NEARBY });
			await makeUser({ username: "near_tags", gender: "female", at: ROME_NEARBY, tags: ["music"] });

			const body = await discover();
			expect(names(body)).toEqual(["near_tags", "near_plain", "far_famous"]);
			expect(body.data[0].distance_km).toBeGreaterThan(0);
			expect(body.data[0].distance_km).toBeLessThan(50);
			expect(body.data[0].common_tags).toBe(1);
		});
	});

	describe("sorting and filtering", () => {
		beforeEach(async () => {
			await makeUser({
				username: "young_near",
				gender: "female",
				birthDate: "2003-01-01",
				at: ROME_NEARBY,
				tags: ["music"],
			});
			await makeUser({
				username: "old_far",
				gender: "female",
				birthDate: "1970-01-01",
				at: MILAN,
				tags: ["music", "travel"],
				fame: { likes: 40, views: 40, matches: 10 },
			});
			await makeUser({ username: "mid_rome", gender: "female", birthDate: "1990-01-01", at: ROME });
		});

		it("sorts by age (ascending by default) and by fame (descending by default)", async () => {
			expect(names(await discover({ sort: "age" }))).toEqual(["young_near", "mid_rome", "old_far"]);
			expect(names(await discover({ sort: "age", order: "desc" }))).toEqual([
				"old_far",
				"mid_rome",
				"young_near",
			]);
			expect(names(await discover({ sort: "fame" }))[0]).toBe("old_far");
		});

		it("sorts by distance and by common tags", async () => {
			expect(names(await discover({ sort: "distance" }))).toEqual([
				"mid_rome",
				"young_near",
				"old_far",
			]);
			expect(names(await discover({ sort: "tags" }))[0]).toBe("old_far");
		});

		it("filters by age, distance, fame, common tags and tag names", async () => {
			expect(names(await discover({ ageMin: 30, ageMax: 40 }))).toEqual(["mid_rome"]);
			expect(names(await discover({ maxDistance: 100 })).sort()).toEqual([
				"mid_rome",
				"young_near",
			]);
			expect(names(await discover({ minFame: 1 }))).toEqual(["old_far"]);
			expect(names(await discover({ minCommonTags: 2 }))).toEqual(["old_far"]);
			expect(names(await discover({ tags: "#Music,cooking" })).sort()).toEqual([
				"old_far",
				"young_near",
			]);
		});

		it("rejects invalid parameters with 400", async () => {
			for (const query of [
				{ sort: "random" },
				{ ageMin: "abc" },
				{ ageMin: 40, ageMax: 30 },
				{ order: "up" },
			]) {
				const response = await request(app).get("/users/discover").set(bearer(me)).query(query);
				expect(response.status).toBe(400);
				expect(response.body).toHaveProperty("error");
			}
		});
	});

	describe("search", () => {
		it("filters by a fame range", async () => {
			await makeUser({ username: "unknown", gender: "female", at: ROME });
			await makeUser({
				username: "known",
				gender: "female",
				at: ROME,
				fame: { likes: 10, views: 20, matches: 2 },
			});
			await makeUser({
				username: "star",
				gender: "female",
				at: ROME,
				fame: { likes: 50, views: 50, matches: 20 },
			});
			const response = await request(app)
				.get("/users/search")
				.set(bearer(me))
				.query({ minFame: 1, maxFame: 4, sort: "fame" })
				.expect(200);
			expect(names(response.body)).toEqual(["known"]);
			expect(response.body.data[0].fame_rating).toBeGreaterThanOrEqual(1);
			expect(response.body.data[0].fame_rating).toBeLessThanOrEqual(4);
		});

		it("uses lat/lng/radius as the location criterion and distance origin", async () => {
			await makeUser({ username: "in_milan", gender: "female", at: MILAN });
			await makeUser({ username: "in_rome", gender: "female", at: ROME });
			const response = await request(app)
				.get("/users/search")
				.set(bearer(me))
				.query({ lat: MILAN[0], lng: MILAN[1], radius: 20 })
				.expect(200);
			expect(names(response.body)).toEqual(["in_milan"]);
			expect(response.body.data[0].distance_km).toBeLessThan(1);
		});

		it("requires lat and lng together", async () => {
			await request(app).get("/users/search").set(bearer(me)).query({ lat: 45 }).expect(400);
		});
	});
});
