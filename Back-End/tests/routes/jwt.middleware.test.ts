/** The JWT gate in front of every protected route: which tokens get in, and the silent refresh. */
import type { Express } from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server } from "../../src/server";
import { REFRESH_COOKIE } from "../../src/utils/cookies";
import { generateRefreshToken, signJwt } from "../../src/utils/jwt";
import { createTestApp } from "../helpers/app.helper";
import { createUserAndTokens } from "../helpers/auth.helper";
import { clearDatabase, closeTestPool, testQuery } from "../helpers/database.helper";

describe("JWT middleware", () => {
	let app: Express;
	let user: Awaited<ReturnType<typeof createUserAndTokens>>;

	const profile = (token?: string, cookie?: string) => {
		const req = request(app).get("/users/profile");
		if (token !== undefined) req.set("Authorization", `Bearer ${token}`);
		if (cookie) req.set("Cookie", cookie);
		return req;
	};
	const expired = () =>
		signJwt({ userId: user.userId, username: user.username, type: "access" }, -60);

	beforeAll(async () => {
		app = await createTestApp();
	});

	afterAll(async () => {
		await closeTestPool();
		server.close();
	});

	beforeEach(async () => {
		await clearDatabase();
		user = await createUserAndTokens({ username: "gatekeeper", email: "gate@example.com" });
	});

	it("lets a valid access token through", async () => {
		const res = await profile(user.accessToken).expect(200);
		expect(JSON.stringify(res.body)).toContain(user.userId);
	});

	it("leaves the public auth endpoints open", async () => {
		const res = await request(app).post("/auth/login").send({});
		expect(res.status).not.toBe(401);
	});

	it.each([
		["no header", undefined, "AUTH_REQUIRED"],
		["an empty bearer", "", "AUTH_REQUIRED"],
		["garbage", "not.a.jwt", "INVALID_TOKEN"],
	])("refuses %s", async (_case, token, code) => {
		const res = await profile(token).expect(401);
		expect(res.body.error ?? res.body.code).toBe(code);
	});

	it("refuses a refresh token used as an access token", async () => {
		const res = await profile(user.refreshToken).expect(401);
		expect(res.body.error).toBe("INVALID_TOKEN");
	});

	it("refuses a token signed with another secret", async () => {
		const forged = jwt.sign(
			{ userId: user.userId, username: user.username, type: "access" },
			"not-the-secret",
			{ expiresIn: 600 },
		);
		const res = await profile(forged).expect(401);
		expect(res.body.error).toBe("INVALID_TOKEN");
	});

	it("refuses an expired token without a usable refresh cookie", async () => {
		expect((await profile(expired()).expect(401)).body.error).toBe("TOKEN_EXPIRED");
		const bogus = `${REFRESH_COOKIE}=nope`;
		expect((await profile(expired(), bogus).expect(401)).body.error).toBe("TOKEN_EXPIRED");
		// An access token in the refresh cookie does not count either.
		const wrongType = `${REFRESH_COOKIE}=${user.accessToken}`;
		expect((await profile(expired(), wrongType).expect(401)).body.error).toBe("TOKEN_EXPIRED");
	});

	it("silently renews an expired token from the refresh cookie", async () => {
		const cookie = `${REFRESH_COOKIE}=${generateRefreshToken({ id: user.userId, username: user.username })}`;
		const res = await profile(expired(), cookie).expect(200);
		const renewed = res.headers["x-new-access-token"];
		expect(renewed).toEqual(expect.any(String));
		await profile(renewed).expect(200);
	});

	it("refuses the token of a deleted user", async () => {
		await testQuery("DELETE FROM users WHERE id = $1", [user.userId]);
		const res = await profile(user.accessToken).expect(401);
		expect(res.body.error).toBe("USER_NOT_FOUND");
	});
});
