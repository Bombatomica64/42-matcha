/** The seeder fills an empty database with 500 consistent profiles whose photos really exist. */
import { promises as fs } from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Express } from "express";
import request from "supertest";
import { server } from "../../src/server";
import { detectImageType } from "../../src/utils/image-type";
import { avatarPng, seedUsers } from "../../src/utils/seeder";
import { createTestApp } from "../helpers/app.helper";
import { clearDatabase, closeTestPool, testQuery } from "../helpers/database.helper";

describe("seeder", () => {
	let app: Express;
	let seededIds: string[] = [];

	beforeAll(async () => {
		app = await createTestApp();
		await clearDatabase();
	});

	afterAll(async () => {
		// Remove the avatar files written for this run.
		await Promise.all(
			seededIds.map((id) =>
				fs.rm(path.join(process.cwd(), "uploads", "users", id), { recursive: true, force: true }),
			),
		);
		await clearDatabase();
		await closeTestPool();
		server.close();
	});

	it("generates valid PNG bytes", () => {
		const png = avatarPng(7);
		expect(detectImageType(png)?.mime).toBe("image/png");
		// Walk the chunks: every CRC must match and IDAT must inflate to 256 rows of RGB.
		let offset = 8;
		let idat = Buffer.alloc(0);
		while (offset < png.length) {
			const length = png.readUInt32BE(offset);
			const body = png.subarray(offset + 4, offset + 8 + length);
			expect(png.readUInt32BE(offset + 8 + length)).toBe(zlib.crc32(body));
			if (body.subarray(0, 4).toString("ascii") === "IDAT") {
				idat = Buffer.concat([idat, body.subarray(4)]);
			}
			offset += 12 + length;
		}
		expect(zlib.inflateSync(idat).length).toBe((256 * 3 + 1) * 256);
	});

	it("seeds 500 users with tags, photos, likes, matches and chat rooms", async () => {
		const result = await seedUsers(500);
		expect(result.usersCreated).toBe(500);

		const users = await testQuery("SELECT id FROM users");
		seededIds = users.rows.map((row: { id: string }) => row.id);
		expect(seededIds).toHaveLength(500);

		const stats = await testQuery(`SELECT
			(SELECT COUNT(DISTINCT username) FROM users)::int AS usernames,
			(SELECT COUNT(*) FROM users WHERE location IS NULL)::int AS without_location,
			(SELECT COUNT(*) FROM users u WHERE NOT EXISTS (
				SELECT 1 FROM user_hashtags uh WHERE uh.user_id = u.id))::int AS without_tags,
			(SELECT COUNT(*) FROM user_photos WHERE is_primary)::int AS main_photos,
			(SELECT COUNT(*) FROM matches)::int AS matches,
			(SELECT COUNT(*) FROM chat_rooms)::int AS rooms,
			(SELECT COUNT(*) FROM matches m WHERE NOT (
				EXISTS (SELECT 1 FROM user_likes WHERE liker_id = m.user1_id AND liked_id = m.user2_id) AND
				EXISTS (SELECT 1 FROM user_likes WHERE liker_id = m.user2_id AND liked_id = m.user1_id)
			))::int AS matches_without_mutual_like,
			(SELECT COUNT(*) FROM users WHERE fame_rating > 0)::int AS with_fame`);
		const s = stats.rows[0];
		expect(s.usernames).toBe(500);
		expect(s.without_location).toBe(0);
		expect(s.without_tags).toBe(0);
		expect(s.main_photos).toBe(500);
		expect(s.matches).toBeGreaterThan(0);
		expect(s.rooms).toBe(s.matches);
		expect(s.matches_without_mutual_like).toBe(0);
		expect(s.with_fame).toBeGreaterThan(0);

		// A seeded photo is served as a real image.
		const photo = await testQuery("SELECT file_path FROM user_photos LIMIT 1");
		const served = await request(app).get(`/${photo.rows[0].file_path}`).expect(200);
		expect(served.headers["content-type"]).toBe("image/png");
	}, 120000);
});
