/**
 * Google OAuth2 and University SAML through passport (bonus). Both strategies only register
 * when their variables are set at import time, so this file sets them before anything loads.
 * The two network legs of each provider (Google's token and profile endpoints, the SAML
 * assertion's signature check) are replaced; everything of ours runs for real.
 */
import type { Express } from "express";
import passport from "passport";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const FRONT = "http://front.test";

vi.hoisted(() => {
	process.env.CORS_ORIGIN = "http://front.test";
	process.env.GOOGLE_CLIENT_ID = "google-client";
	process.env.GOOGLE_CLIENT_SECRET = "google-secret";
	process.env.GOOGLE_CALLBACK_URL = "http://api.test/auth/google/callback";
	process.env.UNIVERSITY_SAML_ENTRY_POINT = "https://idp.university.test/sso";
	process.env.UNIVERSITY_SAML_CERT = "MIIBfakecertificate";
});

import { server } from "../../src/server";
import { createTestApp } from "../helpers/app.helper";
import { clearDatabase, closeTestPool, testQuery } from "../helpers/database.helper";

interface GoogleProfile {
	id: string;
	displayName: string;
	name?: { givenName?: string; familyName?: string };
	emails?: { value: string; verified?: boolean }[];
}

type StrategyInternals = {
	_oauth2: {
		getOAuthAccessToken: (
			code: string,
			params: unknown,
			cb: (err: unknown, access?: string, refresh?: string, extra?: unknown) => void,
		) => void;
	};
	userProfile: (token: string, done: (err: unknown, profile?: GoogleProfile) => void) => void;
	_signonVerify: (profile: unknown, done: (err: unknown, user?: unknown) => void) => void;
};

const strategy = (name: string) =>
	(passport as unknown as { _strategy(name: string): StrategyInternals })._strategy(name);

describe("Google and SAML sign-in (bonus)", () => {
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
		await testQuery(
			`INSERT INTO auth_providers(key, name, type) VALUES
			 ('google', 'Google', 'oauth2'), ('university_saml', 'University', 'saml')
			 ON CONFLICT (key) DO NOTHING`,
		);
	});

	function fakeGoogle(profile: GoogleProfile) {
		const google = strategy("google");
		google._oauth2.getOAuthAccessToken = (_code, _params, cb) =>
			cb(null, "g-access", "g-refresh", {});
		google.userProfile = (_token, done) => done(null, profile);
	}

	async function startGoogle(): Promise<string> {
		const res = await request(app).get("/auth/google").expect(302);
		const url = new URL(res.headers.location);
		expect(url.host).toBe("accounts.google.com");
		expect(url.searchParams.get("client_id")).toBe("google-client");
		expect(url.searchParams.get("redirect_uri")).toBe("http://api.test/auth/google/callback");
		return url.searchParams.get("state") as string;
	}

	it("offers Google and the university on the login page", async () => {
		const res = await request(app).get("/auth/providers").expect(200);
		const keys = (res.body as { key: string }[]).map((p) => p.key);
		expect(keys).toEqual(expect.arrayContaining(["google", "university_saml"]));
	});

	it("signs a new user in with Google through a single-use code", async () => {
		fakeGoogle({
			id: "g-123",
			displayName: "Grace Hopper",
			name: { givenName: "Grace", familyName: "Hopper" },
			emails: [{ value: "Grace@Example.com", verified: true }],
		});
		const state = await startGoogle();

		const res = await request(app)
			.get("/auth/google/callback")
			.query({ code: "c", state })
			.expect(302);
		const back = new URL(res.headers.location);
		expect(back.origin + back.pathname).toBe(`${FRONT}/oauth/callback`);
		const code = back.searchParams.get("code") as string;

		const login = await request(app).post("/auth/oauth/exchange").send({ code }).expect(200);
		expect(login.body.token).toEqual(expect.any(String));
		const user = await testQuery("SELECT first_name, activated FROM users WHERE email = $1", [
			"grace@example.com",
		]);
		expect(user.rows[0]).toEqual({ first_name: "Grace", activated: true });

		// The state was single-use.
		const replay = await request(app)
			.get("/auth/google/callback")
			.query({ code: "c", state })
			.expect(302);
		expect(new URL(replay.headers.location).searchParams.get("error")).toBe("oauth_failed");
	});

	it("refuses a Google account without a verified e-mail, and a forged state", async () => {
		fakeGoogle({
			id: "g-9",
			displayName: "No Mail",
			emails: [{ value: "x@example.com", verified: false }],
		});
		const state = await startGoogle();
		const refused = await request(app)
			.get("/auth/google/callback")
			.query({ code: "c", state })
			.expect(302);
		expect(new URL(refused.headers.location).searchParams.get("error")).toBe("oauth_failed");

		const forged = await request(app)
			.get("/auth/google/callback")
			.query({ code: "c", state: "never-issued" })
			.expect(302);
		expect(new URL(forged.headers.location).searchParams.get("error")).toBe("oauth_failed");
		const users = await testQuery("SELECT COUNT(*)::int AS n FROM users");
		expect(users.rows[0].n).toBe(0);
	});

	it("sends the browser to the university's identity provider", async () => {
		const res = await request(app).get("/auth/university/login").expect(302);
		const url = new URL(res.headers.location);
		expect(url.origin + url.pathname).toBe("https://idp.university.test/sso");
		expect(url.searchParams.get("SAMLRequest")).toEqual(expect.any(String));
	});

	it("turns a SAML profile into a local account, and refuses one without e-mail or id", async () => {
		const verify = (profile: unknown) =>
			new Promise<unknown>((resolve, reject) =>
				strategy("university-saml")._signonVerify(profile, (err, user) =>
					err ? reject(err) : resolve(user),
				),
			);

		expect(await verify({ nameID: "not-an-email" })).toBe(false);
		expect(await verify(null)).toBe(false);

		const user = (await verify({
			nameID: "Ada@Uni.test",
			uid: "u-1",
			givenName: "Ada",
			surname: "Lovelace",
		})) as { id: string };
		expect(user.id).toEqual(expect.any(String));
		const row = await testQuery("SELECT email, first_name, last_name FROM users WHERE id = $1", [
			user.id,
		]);
		expect(row.rows[0]).toEqual({
			email: "ada@uni.test",
			first_name: "Ada",
			last_name: "Lovelace",
		});

		// The same identity again is the same account.
		const again = (await verify({ nameID: "Ada@Uni.test", givenName: "Ada" })) as { id: string };
		expect(again.id).toBe(user.id);
	});

	it("bounces a SAML callback with an invalid assertion back to the login page", async () => {
		const res = await request(app)
			.post("/auth/university/callback")
			.type("form")
			.send({ SAMLResponse: Buffer.from("<not-saml/>").toString("base64") })
			.expect(302);
		expect(new URL(res.headers.location).searchParams.get("error")).toBe("oauth_failed");
	});
});
