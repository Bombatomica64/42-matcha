import process from "node:process";
import { config } from "dotenv";

config({ quiet: true });

const NODE_ENV = process.env.NODE_ENV || "development";
const isTest = NODE_ENV === "test";

/**
 * A secret the server cannot run without. Tests get a fixed throwaway value; every other
 * environment must set it, or the process stops here with a clear message.
 */
function requiredSecret(name: string): string {
	const value = process.env[name];
	if (value && value.length >= 16) return value;
	if (isTest) return value || `test-${name.toLowerCase()}-not-for-production`;
	throw new Error(
		`${name} is ${value ? "too short (need at least 16 characters)" : "not set"}. ` +
			`Set it in Back-End/.env (see .env.example), e.g. ${name}=$(openssl rand -hex 32)`,
	);
}

export const env = {
	NODE_ENV,
	PORT: Number(process.env.PORT) || 3000,
	HOST: process.env.HOST || "localhost",

	DATABASE_URL: process.env.DATABASE_URL || "",
	REDIS_URL: process.env.REDIS_URL || "redis://redis:6379",

	JWT_SECRET: requiredSecret("JWT_SECRET"),
	SESSION_SECRET: requiredSecret("SESSION_SECRET"),

	// Frontend origin: CORS and links in emails
	CORS_ORIGIN: process.env.CORS_ORIGIN || "http://localhost:4200",
	API_URL: process.env.API_URL || "http://localhost:3000",

	// Requests per IP per 15 minutes: everything, and the /auth routes. The e2e suite raises them
	// because all its browsers share one address.
	RATE_LIMIT_MAX: Number(process.env.RATE_LIMIT_MAX) || 6000,
	AUTH_RATE_LIMIT_MAX: Number(process.env.AUTH_RATE_LIMIT_MAX) || 600,

	BCRYPT_SALT_ROUNDS: Number(process.env.BCRYPT_SALT_ROUNDS) || 12,

	// Approximate location from the login IP (users who never set one). Private and loopback
	// addresses, and any lookup failure, fall back to this point (default: 42 Firenze).
	GEOIP_LOOKUP: (process.env.GEOIP_LOOKUP ?? (isTest ? "false" : "true")) === "true",
	FALLBACK_LOCATION_LAT: Number(process.env.FALLBACK_LOCATION_LAT) || 43.7696,
	FALLBACK_LOCATION_LNG: Number(process.env.FALLBACK_LOCATION_LNG) || 11.2558,

	// Portraits for the 500 seeded profiles (generated faces, see utils/seed-faces.ts), fetched
	// once when an empty database is seeded. Empty: drawn avatars only. Tests never download.
	SEED_FACES_URL:
		process.env.SEED_FACES_URL ??
		(isTest
			? ""
			: "https://github.com/Bombatomica64/42-matcha/releases/download/seed-faces-v1/seed-faces.tar.gz"),

	GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || "",
	GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || "",
	GOOGLE_CALLBACK_URL: process.env.GOOGLE_CALLBACK_URL || "/auth/google/callback",

	UNIVERSITY_SAML_ENTRY_POINT: process.env.UNIVERSITY_SAML_ENTRY_POINT || "",
	UNIVERSITY_SAML_ISSUER: process.env.UNIVERSITY_SAML_ISSUER || "matcha-app",
	UNIVERSITY_SAML_CALLBACK_URL:
		process.env.UNIVERSITY_SAML_CALLBACK_URL || "/auth/university/callback",
	UNIVERSITY_SAML_CERT: process.env.UNIVERSITY_SAML_CERT || "",
} as const;
