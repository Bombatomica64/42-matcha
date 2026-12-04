import process from "node:process";

/**
 * OAuth / SSO provider configuration (bonus). Read at call time, so a provider is enabled by
 * its environment variables alone and everything runs with none of them set.
 */

export type OAuthProviderKey = "google" | "fortytwo" | "university_saml";

export interface FortyTwoConfig {
	clientId: string;
	clientSecret: string;
	callbackUrl: string;
}

const read = (name: string): string => (process.env[name] ?? "").trim();

export function fortyTwoConfig(): FortyTwoConfig | null {
	const clientId = read("FORTYTWO_CLIENT_ID");
	const clientSecret = read("FORTYTWO_CLIENT_SECRET");
	const callbackUrl = read("FORTYTWO_CALLBACK_URL");
	if (!clientId || !clientSecret || !callbackUrl) return null;
	return { clientId, clientSecret, callbackUrl };
}

export function googleConfigured(): boolean {
	return Boolean(read("GOOGLE_CLIENT_ID") && read("GOOGLE_CLIENT_SECRET"));
}

export function universitySamlConfigured(): boolean {
	return Boolean(read("UNIVERSITY_SAML_ENTRY_POINT") && read("UNIVERSITY_SAML_CERT"));
}

/** Frontend origin the OAuth callbacks redirect back to. */
export function frontendOrigin(): string {
	return (read("CORS_ORIGIN") || "http://localhost:4200").replace(/\/+$/, "");
}

/** Providers the login page should offer, in display order. */
export function configuredProviders(): { key: OAuthProviderKey; name: string }[] {
	const list: { key: OAuthProviderKey; name: string }[] = [];
	if (googleConfigured()) list.push({ key: "google", name: "Google" });
	if (fortyTwoConfig()) list.push({ key: "fortytwo", name: "42" });
	if (universitySamlConfigured()) list.push({ key: "university_saml", name: "University" });
	return list;
}
