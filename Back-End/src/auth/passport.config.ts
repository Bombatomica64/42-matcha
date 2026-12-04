import { env } from "@config/env";
import {
	type Profile,
	Strategy as SamlStrategy,
	type VerifiedCallback,
} from "@node-saml/passport-saml";
import { AuthProviderRepository } from "@repositories/auth-provider.repository";
import { UserRepository } from "@repositories/user.repository";
import { UserIdentityRepository } from "@repositories/user-identity.repository";
import { AuthService } from "@services/auth.services";
import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import { pool } from "../database";

const userRepository = new UserRepository(pool);
const authProviderRepo = new AuthProviderRepository(pool);
const userIdentityRepo = new UserIdentityRepository(pool);
const authService = new AuthService();

/**
 * Google OAuth 2.0 Strategy
 */
export const oauthProviders = {
	google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
	university: Boolean(env.UNIVERSITY_SAML_ENTRY_POINT && env.UNIVERSITY_SAML_CERT),
};

if (oauthProviders.google) {
	passport.use(
		new GoogleStrategy(
			{
				clientID: env.GOOGLE_CLIENT_ID,
				clientSecret: env.GOOGLE_CLIENT_SECRET,
				callbackURL: env.GOOGLE_CALLBACK_URL || "/auth/google/callback",
			},
			async (_accessToken, _refreshToken, profile, done) => {
				try {
					// Check if user already exists with this Google ID
					const existingUser = await userRepository.findOneBy({
						google_id: profile.id,
					});

					if (existingUser) {
						// Ensure identity record exists/updated
						const provider = await authProviderRepo.findByKey("google");
						if (provider) {
							await userIdentityRepo.upsertIdentity({
								user_id: existingUser.id,
								provider_id: provider.id,
								provider_user_id: profile.id,
								email: profile.emails?.[0]?.value,
								profile: {
									displayName: profile.displayName,
									name: profile.name,
									photos: profile.photos,
									provider: "google",
								},
							});
						}
						return done(null, existingUser);
					}

					// Check if user exists with this email
					const emailUser = await userRepository.findOneBy({
						email: profile.emails?.[0]?.value,
					});

					if (emailUser) {
						// Link Google account to existing user
						const updatedUser = await userRepository.update(emailUser.id, {
							google_id: profile.id,
							auth_provider: "google",
						});
						// Create/update identity record
						const provider = await authProviderRepo.findByKey("google");
						if (provider && updatedUser) {
							await userIdentityRepo.upsertIdentity({
								user_id: updatedUser.id,
								provider_id: provider.id,
								provider_user_id: profile.id,
								email: profile.emails?.[0]?.value,
								profile: {
									displayName: profile.displayName,
									name: profile.name,
									photos: profile.photos,
									provider: "google",
								},
							});
						}
						return done(null, updatedUser || false);
					}

					// Create new user from Google profile
					const userData = {
						username: `google_${profile.id}`, // Temporary username - user can change later
						email: profile.emails?.[0]?.value || "",
						first_name: profile.name?.givenName || "",
						last_name: profile.name?.familyName || "",
						birth_date: new Date("1990-01-01"), // Default - user must complete profile
						gender: "other" as const, // Default - user must specify
						sexual_orientation: "bisexual" as const, // allowed by DB constraint; user can change later
						google_id: profile.id,
						auth_provider: "google" as const,
						location_manual: false,
					};

					const newUser = await authService.registerUser(userData);
					// Create identity record
					const provider = await authProviderRepo.findByKey("google");
					if (provider && newUser) {
						await userIdentityRepo.upsertIdentity({
							user_id: newUser.id,
							provider_id: provider.id,
							provider_user_id: profile.id,
							email: profile.emails?.[0]?.value,
							profile: {
								displayName: profile.displayName,
								name: profile.name,
								photos: profile.photos,
								provider: "google",
							},
						});
					}
					return done(null, newUser);
				} catch (error) {
					return done(error, false);
				}
			},
		),
	);
}

/**
 * University SAML Strategy (bonus; only when UNIVERSITY_SAML_* are set)
 */
if (oauthProviders.university) {
	const attribute = (profile: Profile, key: string): string | undefined => {
		const value = profile[key];
		return typeof value === "string" && value ? value : undefined;
	};

	const linkIdentity = async (
		userId: string,
		universityId: string,
		email: string,
		profile: Profile,
	) => {
		const provider = await authProviderRepo.findByKey("university_saml");
		if (!provider) return;
		await userIdentityRepo.upsertIdentity({
			user_id: userId,
			provider_id: provider.id,
			provider_user_id: universityId,
			email,
			profile: { provider: "saml", nameID: profile.nameID, issuer: profile.issuer },
		});
	};

	const findOrCreate = async (profile: Profile): Promise<{ id: string; username: string }> => {
		const email = attribute(profile, "email") ?? attribute(profile, "mail") ?? profile.nameID;
		const universityId = profile.nameID || attribute(profile, "uid");
		if (!email || !universityId) {
			throw new Error("Invalid SAML response: missing email or university ID");
		}

		const existingUser = await userRepository.findOneBy({ university_id: universityId });
		if (existingUser) {
			await linkIdentity(existingUser.id, universityId, email, profile);
			return { id: existingUser.id, username: existingUser.username };
		}

		const emailUser = await userRepository.findOneBy({ email });
		if (emailUser) {
			await userRepository.update(emailUser.id, {
				university_id: universityId,
				auth_provider: "university",
			});
			await linkIdentity(emailUser.id, universityId, email, profile);
			return { id: emailUser.id, username: emailUser.username };
		}

		const newUser = await authService.registerUser({
			username: `uni_${universityId.replace(/[^a-zA-Z0-9]/g, "_")}`.slice(0, 20),
			email,
			first_name: attribute(profile, "firstName") ?? attribute(profile, "givenName") ?? "",
			last_name: attribute(profile, "lastName") ?? attribute(profile, "surname") ?? "",
			birth_date: new Date("1990-01-01"),
			gender: "other",
			sexual_orientation: "bisexual",
			university_id: universityId,
			auth_provider: "university",
			location_manual: false,
		});
		await linkIdentity(newUser.id, universityId, email, profile);
		return { id: newUser.id, username: newUser.username };
	};

	const verify = (profile: Profile | null, done: VerifiedCallback): void => {
		if (!profile) {
			done(new Error("Empty SAML profile"));
			return;
		}
		findOrCreate(profile).then(
			(user) => done(null, user),
			(error: unknown) => done(error instanceof Error ? error : new Error(String(error))),
		);
	};

	const strategy = new SamlStrategy(
		{
			entryPoint: env.UNIVERSITY_SAML_ENTRY_POINT,
			issuer: env.UNIVERSITY_SAML_ISSUER,
			callbackUrl: env.UNIVERSITY_SAML_CALLBACK_URL,
			idpCert: env.UNIVERSITY_SAML_CERT,
			identifierFormat: "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress",
			signatureAlgorithm: "sha256",
			digestAlgorithm: "sha256",
			acceptedClockSkewMs: 60000,
		},
		verify,
		verify,
	);
	// passport-saml is typed against Express 4 request types; the runtime contract is identical.
	passport.use("university-saml", strategy as unknown as passport.Strategy);
}

export default passport;
