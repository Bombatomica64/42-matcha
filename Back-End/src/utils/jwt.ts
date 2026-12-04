import { env } from "@config/env";
import jwt from "jsonwebtoken";

const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface JwtPayload {
	userId: string;
	username: string;
	type: "access" | "refresh";
	iat?: number;
	exp?: number;
}

function isJwtPayload(value: unknown): value is JwtPayload {
	if (typeof value !== "object" || value === null) return false;
	const { userId, username, type } = value as Record<string, unknown>;
	return (
		typeof userId === "string" &&
		typeof username === "string" &&
		(type === "access" || type === "refresh")
	);
}

export function signJwt(
	payload: Omit<JwtPayload, "iat" | "exp">,
	expiresIn: number = ACCESS_TTL_SECONDS,
): string {
	return jwt.sign(payload, env.JWT_SECRET, { expiresIn });
}

/** Verify signature and expiry; null when invalid. */
export function verifyJwt(token: string): JwtPayload | null {
	try {
		const decoded = jwt.verify(token, env.JWT_SECRET);
		return isJwtPayload(decoded) ? decoded : null;
	} catch {
		return null;
	}
}

/** Decode WITHOUT verifying (used to tell an expired token from a forged one). */
export function decodeJwt(token: string): JwtPayload | null {
	try {
		const decoded = jwt.decode(token);
		return isJwtPayload(decoded) ? decoded : null;
	} catch {
		return null;
	}
}

interface TokenSubject {
	id: string;
	username: string;
}

export function generateAuthToken(user: TokenSubject): string {
	return signJwt({ userId: user.id, username: user.username, type: "access" });
}

export function generateRefreshToken(user: TokenSubject): string {
	return signJwt(
		{ userId: user.id, username: user.username, type: "refresh" },
		REFRESH_TTL_SECONDS,
	);
}

export function generateTokenPair(user: TokenSubject): {
	accessToken: string;
	refreshToken: string;
} {
	return {
		accessToken: generateAuthToken(user),
		refreshToken: generateRefreshToken(user),
	};
}

export function refreshAccessToken(refreshToken: string): string | null {
	const payload = verifyJwt(refreshToken);
	if (!payload || payload.type !== "refresh") return null;
	return signJwt({ userId: payload.userId, username: payload.username, type: "access" });
}
