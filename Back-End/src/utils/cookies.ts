import type { IncomingHttpHeaders } from "node:http";
import { env } from "@config/env";
import type { CookieOptions } from "express";

/**
 * Read one cookie from the raw `Cookie` header. We have no cookie-parser: the only cookie the
 * server reads is the httpOnly refresh token (Bearer is the primary auth).
 */
export function readCookie(headers: IncomingHttpHeaders, name: string): string | undefined {
	const header = headers.cookie;
	if (!header) return undefined;
	for (const part of header.split(";")) {
		const separator = part.indexOf("=");
		if (separator === -1) continue;
		if (part.slice(0, separator).trim() !== name) continue;
		const value = part.slice(separator + 1).trim();
		try {
			return decodeURIComponent(value);
		} catch {
			return value;
		}
	}
	return undefined;
}

export const REFRESH_COOKIE = "refreshToken";
export const ACCESS_COOKIE = "access_token";

export const refreshCookieOptions: CookieOptions = {
	httpOnly: true,
	secure: env.NODE_ENV === "production",
	sameSite: "strict",
	maxAge: 7 * 24 * 60 * 60 * 1000,
};

/** Readable by the frontend, which mirrors it into its Bearer header; the server never reads it. */
export const accessCookieOptions: CookieOptions = {
	httpOnly: false,
	secure: env.NODE_ENV === "production",
	sameSite: "lax",
	maxAge: 15 * 60 * 1000,
};
