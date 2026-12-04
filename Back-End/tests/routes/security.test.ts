import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server } from "../../src/server";
import { hashResetToken } from "../../src/services/auth.services";
import { createTestApp } from "../helpers/app.helper";
import { createUserAndAccessToken, createUserAndTokens } from "../helpers/auth.helper";
import { clearDatabase, closeTestPool, seedTestData, testQuery } from "../helpers/database.helper";

const PNG_1X1 = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
	"base64",
);

const registration = (overrides: Record<string, unknown> = {}) => ({
	username: "newuser",
	email: "new@example.com",
	password: "Zebra-Quartz-42",
	first_name: "New",
	last_name: "User",
	birth_date: "1995-04-02",
	gender: "female",
	sexual_orientation: "bisexual",
	...overrides,
});

describe("Security hardening", () => {
	let app: Express;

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
	});

	describe("ORDER BY whitelist", () => {
		it("ignores a sort parameter that is not a known column", async () => {
			const { token } = await createUserAndAccessToken({
				email: "s@example.com",
				username: "sorter",
			});
			const response = await request(app)
				.get("/hashtags")
				.query({ sort: "name; DROP TABLE users; --", order: "asc" })
				.set("Authorization", `Bearer ${token}`)
				.expect(200);

			expect(Array.isArray(response.body.data)).toBe(true);
			const users = await testQuery("SELECT COUNT(*)::int AS n FROM users");
			expect(users.rows[0].n).toBeGreaterThan(0);
		});
	});

	describe("Private fields", () => {
		it("never returns email or secrets for another user, but does for yourself", async () => {
			const me = await createUserAndAccessToken({ email: "me@example.com", username: "meuser" });
			const other = await createUserAndAccessToken({
				email: "other@example.com",
				username: "otheruser",
			});

			const theirs = await request(app)
				.get(`/users/${other.userId}`)
				.set("Authorization", `Bearer ${me.token}`)
				.expect(200);
			const body = JSON.stringify(theirs.body);
			expect(body).not.toContain("other@example.com");
			for (const field of [
				"email",
				"password",
				"email_verification_token",
				"password_reset_token",
			]) {
				expect(theirs.body.user).not.toHaveProperty(field);
			}

			const mine = await request(app)
				.get("/users/profile")
				.set("Authorization", `Bearer ${me.token}`)
				.expect(200);
			expect(mine.body.user.email).toBe("me@example.com");
			expect(mine.body.user).not.toHaveProperty("password");
		});

		it("does not let a client write fame_rating", async () => {
			const { token } = await createUserAndAccessToken({
				email: "f@example.com",
				username: "famous",
			});
			await request(app)
				.patch("/users/profile")
				.set("Authorization", `Bearer ${token}`)
				.send({ fame_rating: 5 })
				.expect(400);
		});
	});

	describe("Password policy", () => {
		it("rejects a password built on a common English word", async () => {
			const response = await request(app)
				.post("/auth/register")
				.send(registration({ password: "Sunshine2024!" }))
				.expect(400);
			expect(response.body.error).toBe("WEAK_PASSWORD");
		});

		it("rejects a password containing the username", async () => {
			const response = await request(app)
				.post("/auth/register")
				.send(registration({ username: "qxvbanana", password: "Qxvbanana99" }))
				.expect(400);
			expect(response.body.error).toBe("WEAK_PASSWORD");
		});

		it("accepts a strong password and stores a verification token that is cleared to NULL", async () => {
			await request(app).post("/auth/register").send(registration()).expect(201);
			const before = await testQuery(
				"SELECT email_verification_token AS t FROM users WHERE email = 'new@example.com'",
			);
			const token: string = before.rows[0].t;
			expect(token).toMatch(/^[0-9a-f]{64}$/);

			await request(app).get("/auth/verifyEmail").query({ token }).expect(200);
			const after = await testQuery(
				"SELECT email_verification_token AS t, activated FROM users WHERE email = 'new@example.com'",
			);
			expect(after.rows[0]).toEqual({ t: null, activated: true });
			await request(app).get("/auth/verifyEmail").query({ token }).expect(400);
		});
	});

	describe("Password reset", () => {
		it("answers the same for known and unknown emails", async () => {
			await createUserAndAccessToken({ email: "known@example.com", username: "known" });
			const known = await request(app)
				.post("/auth/resetPassword")
				.send({ email: "known@example.com" })
				.expect(200);
			const unknown = await request(app)
				.post("/auth/resetPassword")
				.send({ email: "nobody@example.com" })
				.expect(200);
			expect(unknown.body).toEqual(known.body);

			const stored = await testQuery(
				"SELECT password_reset_token AS t, password_reset_expires_at AS e FROM users WHERE email = 'known@example.com'",
			);
			expect(stored.rows[0].t).toMatch(/^[0-9a-f]{64}$/);
			const ttl = new Date(stored.rows[0].e).getTime() - Date.now();
			expect(ttl).toBeGreaterThan(55 * 60 * 1000);
			expect(ttl).toBeLessThanOrEqual(60 * 60 * 1000 + 5000);
		});

		it("uses a reset token once", async () => {
			const user = await createUserAndAccessToken({
				email: "reset@example.com",
				username: "resetme",
			});
			const token = "a".repeat(64);
			await testQuery(
				"UPDATE users SET password_reset_token = $2, password_reset_expires_at = NOW() + INTERVAL '1 hour' WHERE id = $1",
				[user.userId, hashResetToken(token)],
			);

			await request(app)
				.post("/auth/changePassword")
				.send({ token, newPassword: "Weak1" })
				.expect(400);
			await request(app)
				.post("/auth/changePassword")
				.send({ token, newPassword: "Glacier-Otter-77" })
				.expect(200);
			await request(app)
				.post("/auth/changePassword")
				.send({ token, newPassword: "Another-Otter-78" })
				.expect(400);

			await request(app)
				.post("/auth/login")
				.send({ email_or_username: "reset@example.com", password: "Glacier-Otter-77" })
				.expect(200);
		});

		it("rejects an expired reset token", async () => {
			const user = await createUserAndAccessToken({ email: "late@example.com", username: "late" });
			const token = "b".repeat(64);
			await testQuery(
				"UPDATE users SET password_reset_token = $2, password_reset_expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1",
				[user.userId, hashResetToken(token)],
			);
			await request(app)
				.post("/auth/changePassword")
				.send({ token, newPassword: "Glacier-Otter-77" })
				.expect(400);
		});
	});

	describe("Sessions", () => {
		it("refreshes from the httpOnly cookie and logs out to offline", async () => {
			const user = await createUserAndTokens({ email: "cookie@example.com", username: "cookie" });
			const refreshed = await request(app)
				.post("/auth/refresh")
				.set("Cookie", `refreshToken=${user.refreshToken}`)
				.expect(200);
			expect(typeof refreshed.body.access_token).toBe("string");

			await testQuery("UPDATE users SET online_status = true WHERE id = $1", [user.userId]);
			const logout = await request(app)
				.post("/auth/logout")
				.set("Authorization", `Bearer ${user.accessToken}`)
				.expect(200);
			expect(String(logout.headers["set-cookie"])).toContain("refreshToken=;");
			const row = await testQuery(
				"SELECT online_status, last_seen > NOW() - INTERVAL '1 minute' AS recent FROM users WHERE id = $1",
				[user.userId],
			);
			expect(row.rows[0]).toEqual({ online_status: false, recent: true });
		});
	});

	describe("Uploads", () => {
		it("rejects a text file renamed .jpg", async () => {
			const { token } = await createUserAndAccessToken({
				email: "u@example.com",
				username: "uploader",
			});
			const response = await request(app)
				.post("/photos")
				.set("Authorization", `Bearer ${token}`)
				.attach("photo", Buffer.from("just some text, not an image"), {
					filename: "evil.jpg",
					contentType: "image/jpeg",
				})
				.expect(400);
			expect(response.body.error).toBe("INVALID_IMAGE");
		});

		it("names the file randomly with the detected extension and serves it with nosniff", async () => {
			const { token } = await createUserAndAccessToken({
				email: "p@example.com",
				username: "pnguser",
			});
			const response = await request(app)
				.post("/photos")
				.set("Authorization", `Bearer ${token}`)
				.attach("photo", PNG_1X1, { filename: "holiday.jpg.php", contentType: "image/jpeg" })
				.expect(201);

			const { image_url: imageUrl, mime_type: mimeType } = response.body.photo;
			expect(mimeType).toBe("image/png");
			expect(imageUrl).toMatch(/^\/uploads\/users\/[0-9a-f-]+\/[0-9a-f]{32}\.png$/);

			const file = await request(app).get(imageUrl).expect(200);
			expect(file.headers["x-content-type-options"]).toBe("nosniff");
			expect(file.headers["cross-origin-resource-policy"]).toBe("cross-origin");
			expect(file.headers["content-type"]).toBe("image/png");
		});
	});
});

describe("Client IP behind the proxies", () => {
	it("trusts private-network hops only, so req.ip is the visitor's public address", async () => {
		const { app } = await import("../../src/server");
		const trust = app.get("trust proxy fn") as (address: string, hop: number) => boolean;
		// cloudflared and Traefik live on the Docker network; the visitor does not.
		expect(trust("127.0.0.1", 0)).toBe(true);
		expect(trust("172.18.0.5", 1)).toBe(true);
		expect(trust("203.0.113.7", 2)).toBe(false);
	});
});
