import type { FortyTwoConfig } from "./oauth.config";

/**
 * Minimal 42 intra OAuth2 client (authorization code flow), written with fetch so no extra
 * passport strategy is needed. Docs: https://api.intra.42.fr/apidoc/guides/web_application_flow
 */

export const FORTYTWO_AUTHORIZE_URL = "https://api.intra.42.fr/oauth/authorize";
export const FORTYTWO_TOKEN_URL = "https://api.intra.42.fr/oauth/token";
export const FORTYTWO_ME_URL = "https://api.intra.42.fr/v2/me";

export interface FortyTwoProfile {
	id: string;
	login: string;
	email: string;
	firstName: string;
	lastName: string;
	imageUrl: string | null;
}

export class FortyTwoError extends Error {}

const TIMEOUT_MS = 10_000;

export function fortyTwoAuthorizeUrl(config: FortyTwoConfig, state: string): string {
	const url = new URL(FORTYTWO_AUTHORIZE_URL);
	url.searchParams.set("client_id", config.clientId);
	url.searchParams.set("redirect_uri", config.callbackUrl);
	url.searchParams.set("response_type", "code");
	url.searchParams.set("scope", "public");
	url.searchParams.set("state", state);
	return url.toString();
}

export async function fortyTwoExchangeCode(config: FortyTwoConfig, code: string): Promise<string> {
	const res = await fetch(FORTYTWO_TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
		body: new URLSearchParams({
			grant_type: "authorization_code",
			client_id: config.clientId,
			client_secret: config.clientSecret,
			code,
			redirect_uri: config.callbackUrl,
		}).toString(),
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	if (!res.ok) throw new FortyTwoError(`42 token endpoint answered ${res.status}`);
	const body = (await res.json()) as { access_token?: unknown };
	if (typeof body.access_token !== "string" || !body.access_token) {
		throw new FortyTwoError("42 token response has no access_token");
	}
	return body.access_token;
}

export async function fortyTwoFetchProfile(accessToken: string): Promise<FortyTwoProfile> {
	const res = await fetch(FORTYTWO_ME_URL, {
		headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	if (!res.ok) throw new FortyTwoError(`42 /v2/me answered ${res.status}`);
	const me = (await res.json()) as Record<string, unknown>;
	const id = me.id;
	const login = me.login;
	const email = me.email;
	if ((typeof id !== "number" && typeof id !== "string") || typeof login !== "string") {
		throw new FortyTwoError("42 profile is missing id or login");
	}
	if (typeof email !== "string" || !email.includes("@")) {
		throw new FortyTwoError("42 profile has no email");
	}
	const image = me.image as { link?: unknown } | undefined;
	return {
		id: String(id),
		login,
		email: email.toLowerCase(),
		firstName: typeof me.first_name === "string" ? me.first_name : "",
		lastName: typeof me.last_name === "string" ? me.last_name : "",
		imageUrl: typeof image?.link === "string" ? image.link : null,
	};
}
