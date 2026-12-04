import "@config/env";
import { getRedisClient } from "@config/redis";
import { Strategy as SamlStrategy } from "@node-saml/passport-saml";
import { OAuthAccountRepository, type OAuthUser } from "@repositories/oauth-account.repository";
import { OAuthLoginService } from "@services/oauth-login.service";
import type { Request } from "express";
import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import type { StateStore } from "passport-oauth2";
import { pool } from "../database";
import { googleConfigured, universitySamlConfigured } from "./oauth.config";

/**
 * Passport strategies for the optional Google OAuth2 and University SAML sign-in (bonus).
 * Both run without sessions: the verify callback resolves a local user, and the route handler
 * hands the browser a single-use login code (see routes/oauth.routes.ts).
 * 42 intra sign-in is implemented by hand in auth/fortytwo.client.ts.
 */

const accounts = new OAuthAccountRepository(pool);

/** CSRF `state` for the Google flow, kept in Redis instead of a server session. */
class RedisStateStore {
	constructor(private readonly provider: string) {}

	store(_req: Request, callback: (err: Error | null, state?: string) => void): void {
		new OAuthLoginService(getRedisClient)
			.createState(this.provider)
			.then((state) => callback(null, state))
			.catch((err: Error) => callback(err));
	}

	verify(
		_req: Request,
		state: string,
		callback: (err: Error | null, ok: boolean, state?: string) => void,
	): void {
		new OAuthLoginService(getRedisClient)
			.consumeState(this.provider, state)
			.then((ok) => callback(null, ok, state))
			.catch((err: Error) => callback(err, false));
	}
}

type Done = (err: unknown, user?: OAuthUser | false) => void;

export const oauthProviders = {
	google: googleConfigured(),
	university: universitySamlConfigured(),
};

if (oauthProviders.google) {
	passport.use(
		new GoogleStrategy(
			{
				clientID: process.env.GOOGLE_CLIENT_ID ?? "",
				clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
				callbackURL: process.env.GOOGLE_CALLBACK_URL || "/auth/google/callback",
				store: new RedisStateStore("google") as unknown as StateStore,
			},
			(_accessToken, _refreshToken, profile, done: Done) => {
				const email = profile.emails?.find((e) => e.verified !== false)?.value;
				if (!email) {
					done(null, false);
					return;
				}
				accounts
					.findOrCreate({
						provider: "google",
						providerUserId: profile.id,
						email: email.toLowerCase(),
						firstName: profile.name?.givenName ?? "",
						lastName: profile.name?.familyName ?? "",
						usernameHint: email.split("@")[0] ?? "user",
						profile: { displayName: profile.displayName, provider: "google" },
					})
					.then((user) => done(null, user))
					.catch((err: unknown) => done(err, false));
			},
		),
	);
}

if (oauthProviders.university) {
	const samlOptions = {
		entryPoint: process.env.UNIVERSITY_SAML_ENTRY_POINT,
		issuer: process.env.UNIVERSITY_SAML_ISSUER || "matcha-app",
		callbackUrl: process.env.UNIVERSITY_SAML_CALLBACK_URL || "/auth/university/callback",
		idpCert: process.env.UNIVERSITY_SAML_CERT,
		cert: process.env.UNIVERSITY_SAML_CERT,
		identifierFormat: "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress",
		signatureAlgorithm: "sha256",
		digestAlgorithm: "sha256",
		acceptedClockSkewMs: 60000,
	} as unknown as ConstructorParameters<typeof SamlStrategy>[0];

	const verify = (profile: unknown, done: Done) => {
		const p = (profile ?? {}) as Record<string, unknown>;
		const str = (v: unknown) => (typeof v === "string" ? v : "");
		const email = str(p.email) || str(p.nameID);
		const universityId = str(p.nameID) || str(p.uid);
		if (!email.includes("@") || !universityId) {
			done(null, false);
			return;
		}
		accounts
			.findOrCreate({
				provider: "university_saml",
				providerUserId: universityId,
				email: email.toLowerCase(),
				firstName: str(p.firstName) || str(p.givenName),
				lastName: str(p.lastName) || str(p.surname),
				usernameHint: email.split("@")[0] ?? "user",
				profile: { provider: "saml" },
			})
			.then((user) => done(null, user))
			.catch((err: unknown) => done(err, false));
	};

	type SamlCtor = new (
		options: ConstructorParameters<typeof SamlStrategy>[0],
		verify: (profile: unknown, done: Done) => void,
	) => passport.Strategy;
	passport.use(
		"university-saml",
		new (SamlStrategy as unknown as SamlCtor)(samlOptions, verify) as passport.Strategy,
	);
}

export default passport;
