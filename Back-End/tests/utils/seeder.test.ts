/** The seeder fills an empty database with 500 consistent profiles whose photos really exist. */
import { promises as fs } from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { server } from "../../src/server";
import { detectImageType } from "../../src/utils/image-type";
import { avatarPng, pickFace, type SeedFace, seedUsers } from "../../src/utils/seeder";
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

		// Every profile gets a bundled portrait (src/assets/seed-faces), served as a real JPEG.
		const mimes = await testQuery(
			"SELECT mime_type, COUNT(*)::int AS n FROM user_photos GROUP BY mime_type",
		);
		expect(mimes.rows).toEqual([{ mime_type: "image/jpeg", n: 500 }]);
		const photo = await testQuery("SELECT file_path FROM user_photos LIMIT 1");
		const served = await request(app).get(`/${photo.rows[0].file_path}`).expect(200);
		expect(served.headers["content-type"]).toBe("image/jpeg");
		expect(detectImageType(served.body as Buffer)?.mime).toBe("image/jpeg");
	}, 120000);
});

describe("pickFace", () => {
	const face = (file: string): SeedFace => {
		const [gender, band] = file.split("-") as [SeedFace["gender"], SeedFace["band"]];
		return { file, gender, band };
	};
	const faces = ["m-y-01.jpg", "m-y-02.jpg", "m-o-01.jpg", "w-m-01.jpg", "x-y-01.jpg"].map(face);

	it("matches gender and age band, cycling through the candidates", () => {
		expect(pickFace(faces, "male", 25, 0)?.file).toBe("m-y-01.jpg");
		expect(pickFace(faces, "male", 25, 1)?.file).toBe("m-y-02.jpg");
		expect(pickFace(faces, "male", 25, 2)?.file).toBe("m-y-01.jpg");
		expect(pickFace(faces, "male", 52, 0)?.file).toBe("m-o-01.jpg");
	});

	it("falls back to the same gender in another band, never another gender", () => {
		expect(pickFace(faces, "male", 35, 0)?.gender).toBe("m");
		expect(pickFace(faces, "female", 22, 0)?.file).toBe("w-m-01.jpg");
	});

	it("gives 'other' profiles any face of their band, and nothing without faces", () => {
		expect(pickFace(faces, "other", 22, 0)?.band).toBe("y");
		expect(pickFace([], "female", 30, 0)).toBeNull();
	});
});
