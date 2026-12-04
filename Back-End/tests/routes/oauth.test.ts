import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	jest,
} from "@jest/globals";
import type { Express } from "express";
import request from "supertest";
import { getRedisClient } from "../../src/config/redis";
import { server } from "../../src/server";
import { loginCodeKey, OAuthLoginService } from "../../src/services/oauth-login.service";
import { verifyJwt } from "../../src/utils/jwt";
import { createTestApp } from "../helpers/app.helper";
import { createUserAndAccessToken } from "../helpers/auth.helper";
import { clearDatabase, closeTestPool, testQuery } from "../helpers/database.helper";

const FRONT = "http://front.test";

function jsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

const ME = {
	id: 4242,
	login: "jdoe",
	email: "JDoe@student.42.fr",
	first_name: "John",
	last_name: "Doe",
	image: { link: "https://cdn.intra.42.fr/users/jdoe.jpg" },
};

/** Mock the two 42 endpoints the callback calls. */
function mockFortyTwo(me: unknown = ME, tokenStatus = 200) {
	return jest.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
		const url = String(input instanceof Request ? input.url : input);
		if (url === "https://api.intra.42.fr/oauth/token") {
			return tokenStatus === 200
				? jsonResponse(200, { access_token: "42-access-token", token_type: "bearer" })
				: jsonResponse(tokenStatus, { error: "invalid_grant" });
		}
		if (url === "https://api.intra.42.fr/v2/me") return jsonResponse(200, me);
		throw new Error(`unexpected fetch ${url}`);
	});
}

describe("OAuth sign-in (bonus)", () => {
	let app: Express;
	const saved = { ...process.env };
	const logins = new OAuthLoginService(getRedisClient);

	beforeAll(async () => {
		process.env.CORS_ORIGIN = FRONT;
		process.env.FORTYTWO_CLIENT_ID = "client-id";
		process.env.FORTYTWO_CLIENT_SECRET = "client-secret";
		process.env.FORTYTWO_CALLBACK_URL = "http://api.test/auth/fortytwo/callback";
		app = await createTestApp();
	});

	afterAll(async () => {
		process.env = saved;
		await closeTestPool();
		await getRedisClient().quit();
		server.close();
	});

	beforeEach(async () => {
		await clearDatabase();
		// clearDatabase truncates the seeded providers too.
		await testQuery(
			`INSERT INTO auth_providers(key, name, type) VALUES
			 ('google', 'Google', 'oauth2'), ('fortytwo', '42', 'oauth2')
			 ON CONFLICT (key) DO NOTHING`,
		);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	/** Start the 42 flow and return the state the API generated. */
	async function startFortyTwo(): Promise<string> {
		const res = await request(app).get("/auth/fortytwo").expect(302);
		const location = new URL(res.headers.location);
		expect(location.origin + location.pathname).toBe("https://api.intra.42.fr/oauth/authorize");
		expect(location.searchParams.get("client_id")).toBe("client-id");
		expect(location.searchParams.get("redirect_uri")).toBe(
			"http://api.test/auth/fortytwo/callback",
		);
		expect(location.searchParams.get("response_type")).toBe("code");
		const state = location.searchParams.get("state");
		expect(state).toMatch(/^[A-Za-z0-9_-]{32}$/);
		return state as string;
	}

	function codeFrom(location: string): string {
		const url = new URL(location);
		expect(url.origin + url.pathname).toBe(`${FRONT}/oauth/callback`);
		return url.searchParams.get("code") as string;
	}

	it("lists only the configured providers", async () => {
		const res = await request(app).get("/auth/providers").expect(200);
		expect(res.body).toEqual([{ key: "fortytwo", name: "42" }]);
	});

	it("rejects a 42 callback whose state was never issued", async () => {
		const fetchSpy = mockFortyTwo();
		const res = await request(app)
			.get("/auth/fortytwo/callback")
			.query({ code: "abc", state: "x".repeat(32) })
			.expect(302);
		expect(res.headers.location).toBe(`${FRONT}/login?error=oauth_failed`);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it("does not accept the same state twice", async () => {
		mockFortyTwo();
		const state = await startFortyTwo();
		await request(app).get("/auth/fortytwo/callback").query({ code: "abc", state }).expect(302);
		const replay = await request(app)
			.get("/auth/fortytwo/callback")
			.query({ code: "abc", state })
			.expect(302);
		expect(replay.headers.location).toBe(`${FRONT}/login?error=oauth_failed`);
	});

	it("redirects with an error when 42 refuses the code", async () => {
		mockFortyTwo(ME, 401);
		const state = await startFortyTwo();
		const res = await request(app)
			.get("/auth/fortytwo/callback")
			.query({ code: "bad", state })
			.expect(302);
		expect(res.headers.location).toBe(`${FRONT}/login?error=oauth_failed`);
	});

	it("creates an activated account and logs in through the single-use code", async () => {
		const fetchSpy = mockFortyTwo();
		const state = await startFortyTwo();
		const callback = await request(app)
			.get("/auth/fortytwo/callback")
			.query({ code: "good-code", state })
			.expect(302);
		const code = codeFrom(callback.headers.location);

		const tokenCall = fetchSpy.mock.calls[0];
		expect(String(tokenCall[0])).toBe("https://api.intra.42.fr/oauth/token");
		expect(String((tokenCall[1] as RequestInit).body)).toContain("code=good-code");

		const exchange = await request(app).post("/auth/oauth/exchange").send({ code }).expect(200);
		expect(exchange.body).toEqual({
			message: "Login successful",
			token: expect.any(String),
			user_id: expect.any(String),
		});
		expect(verifyJwt(exchange.body.token)?.userId).toBe(exchange.body.user_id);
		expect(String(exchange.headers["set-cookie"])).toContain("refreshToken=");

		const user = await testQuery(
			"SELECT username, email, activated, first_name FROM users WHERE id = $1",
			[exchange.body.user_id],
		);
		expect(user.rows[0]).toEqual({
			username: "jdoe",
			email: "jdoe@student.42.fr",
			activated: true,
			first_name: "John",
		});
		const identity = await testQuery(
			`SELECT ui.provider_user_id FROM user_identities ui
			 JOIN auth_providers ap ON ap.id = ui.provider_id
			 WHERE ui.user_id = $1 AND ap.key = 'fortytwo'`,
			[exchange.body.user_id],
		);
		expect(identity.rows).toEqual([{ provider_user_id: "4242" }]);

		// Reused code
		await request(app).post("/auth/oauth/exchange").send({ code }).expect(401);
	});

	it("links the 42 identity to an existing account with the same e-mail", async () => {
		const existing = await createUserAndAccessToken({
			email: "jdoe@student.42.fr",
			username: "johnny",
		});
		mockFortyTwo();
		const state = await startFortyTwo();
		const callback = await request(app)
			.get("/auth/fortytwo/callback")
			.query({ code: "c", state })
			.expect(302);
		const exchange = await request(app)
			.post("/auth/oauth/exchange")
			.send({ code: codeFrom(callback.headers.location) })
			.expect(200);
		expect(exchange.body.user_id).toBe(existing.userId);
		const count = await testQuery("SELECT COUNT(*)::int AS n FROM users");
		expect(count.rows[0].n).toBe(1);
	});

	it("refuses invalid, unknown and expired codes", async () => {
		await request(app).post("/auth/oauth/exchange").send({}).expect(400);
		await request(app).post("/auth/oauth/exchange").send({ code: 12 }).expect(400);
		await request(app).post("/auth/oauth/exchange").send({ code: "not-a-code" }).expect(401);
		await request(app)
			.post("/auth/oauth/exchange")
			.send({ code: "A".repeat(43) })
			.expect(401);

		const { userId } = await createUserAndAccessToken({ email: "exp@test.com", username: "exp" });
		const code = await logins.createLoginCode(userId);
		const ttl = await getRedisClient().ttl(loginCodeKey(code));
		expect(ttl).toBeGreaterThan(0);
		expect(ttl).toBeLessThanOrEqual(60);
		await getRedisClient().pexpire(loginCodeKey(code), 1);
		await new Promise((r) => setTimeout(r, 20));
		await request(app).post("/auth/oauth/exchange").send({ code }).expect(401);
	});

	it("answers 404 for 42 sign-in when it is not configured", async () => {
		const id = process.env.FORTYTWO_CLIENT_ID;
		delete process.env.FORTYTWO_CLIENT_ID;
		try {
			await request(app).get("/auth/fortytwo").expect(404);
			const providers = await request(app).get("/auth/providers").expect(200);
			expect(providers.body).toEqual([]);
		} finally {
			process.env.FORTYTWO_CLIENT_ID = id;
		}
	});
});
