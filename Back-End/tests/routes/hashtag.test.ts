import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import type { Express } from "express";
import request from "supertest";
import { server } from "../../src/server";
import { createTestApp } from "../helpers/app.helper";
import { createUserAndAccessToken } from "../helpers/auth.helper";
import { clearDatabase, closeTestPool, seedTestData, testQuery } from "../helpers/database.helper";

interface TagRef {
	id: number;
	name: string;
}

describe("Hashtag Routes", () => {
	let app: Express;
	let authToken: string;
	let userId: string;

	const auth = () => ({ Authorization: `Bearer ${authToken}` });

	async function searchTags(q: string): Promise<TagRef[]> {
		const response = await request(app)
			.get("/hashtags/search")
			.set(auth())
			.query({ q })
			.expect(200);
		return response.body as TagRef[];
	}

	async function myTags(): Promise<string[]> {
		const result = await testQuery(
			`SELECT h.name FROM user_hashtags uh JOIN hashtags h ON h.id = uh.hashtag_id
			 WHERE uh.user_id = $1 ORDER BY h.name`,
			[userId],
		);
		return result.rows.map((row: { name: string }) => row.name);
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
		await seedTestData();
		const user = await createUserAndAccessToken({
			email: "test@example.com",
			username: "testuser",
			firstName: "Test",
			lastName: "User",
			password: "SecurePassword123!",
			birthDate: "1990-01-01",
			gender: "male",
		});
		authToken = user.token;
		userId = user.userId;
	});

	describe("GET /hashtags/search", () => {
		it("returns up to 10 {id, name} starting with the prefix", async () => {
			const tags = await searchTags("tra");
			expect(tags).toEqual([{ id: expect.any(Number), name: "travel" }]);
		});

		it("ignores a leading # and case", async () => {
			expect((await searchTags("#MUS")).map((t) => t.name)).toEqual(["music"]);
		});

		it("caps the list at 10", async () => {
			const names = Array.from({ length: 15 }, (_, i) => `tag${i}`);
			await testQuery("INSERT INTO hashtags (name) SELECT unnest($1::text[])", [names]);
			expect(await searchTags("tag")).toHaveLength(10);
		});

		it("returns an empty array when nothing matches", async () => {
			expect(await searchTags("zzz")).toEqual([]);
		});

		it("requires authentication", async () => {
			await request(app).get("/hashtags/search").query({ q: "travel" }).expect(401);
		});
	});

	describe("GET /hashtags", () => {
		it("lists every tag, paginated", async () => {
			const response = await request(app).get("/hashtags").set(auth()).expect(200);
			expect(response.body.meta.total_items).toBe(3);
		});
	});

	describe("POST /hashtags (create or attach)", () => {
		it("creates a new tag and attaches it", async () => {
			const response = await request(app)
				.post("/hashtags")
				.set(auth())
				.send({ name: "#Hiking" })
				.expect(200);
			expect(response.body).toEqual({ id: expect.any(Number), name: "hiking" });
			expect(await myTags()).toEqual(["hiking"]);
		});

		it("reuses an existing tag instead of duplicating it", async () => {
			const existing = (await searchTags("travel"))[0];
			const response = await request(app)
				.post("/hashtags")
				.set(auth())
				.send({ name: "travel" })
				.expect(200);
			expect(response.body).toEqual(existing);
			const count = await testQuery(
				"SELECT COUNT(*)::int AS n FROM hashtags WHERE name = 'travel'",
			);
			expect(count.rows[0].n).toBe(1);
			expect(await myTags()).toEqual(["travel"]);
		});

		it("is idempotent for the same user", async () => {
			await request(app).post("/hashtags").set(auth()).send({ name: "music" }).expect(200);
			await request(app).post("/hashtags").set(auth()).send({ name: "music" }).expect(200);
			expect(await myTags()).toEqual(["music"]);
		});

		it.each(["", "has space", "way_too_long_for_a_tag_name_really", "émoji", 42])(
			"rejects the invalid name %p",
			async (name) => {
				const response = await request(app)
					.post("/hashtags")
					.set(auth())
					.send({ name })
					.expect(400);
				expect(response.body.error).toBe("INVALID_TAG");
			},
		);
	});

	describe("POST /hashtags/:id", () => {
		it("attaches an existing tag", async () => {
			const tag = (await searchTags("travel"))[0];
			const response = await request(app).post(`/hashtags/${tag.id}`).set(auth()).expect(200);
			expect(response.body.message).toContain("added");
			expect(await myTags()).toEqual(["travel"]);
		});

		it("returns 404 for an unknown tag", async () => {
			await request(app).post("/hashtags/999999").set(auth()).expect(404);
		});

		it("requires authentication", async () => {
			await request(app).post("/hashtags/1").expect(401);
		});
	});

	describe("DELETE /hashtags/:id", () => {
		it("detaches the tag from the caller and keeps the tag", async () => {
			const tag = (await searchTags("travel"))[0];
			await request(app).post(`/hashtags/${tag.id}`).set(auth()).expect(200);
			const response = await request(app).delete(`/hashtags/${tag.id}`).set(auth()).expect(200);
			expect(response.body.message).toContain("removed");
			expect(await myTags()).toEqual([]);
			expect(await searchTags("travel")).toHaveLength(1);
		});

		it("returns 404 when the tag is not on the profile", async () => {
			await request(app).delete("/hashtags/999999").set(auth()).expect(404);
		});

		it("requires authentication", async () => {
			await request(app).delete("/hashtags/1").expect(401);
		});
	});
});
