import { toSelfUser } from "@mappers/user.mapper";
import { UserRepository } from "@repositories/user.repository";
import { ACCESS_COOKIE, accessCookieOptions, REFRESH_COOKIE, readCookie } from "@utils/cookies";
import { sendError } from "@utils/http";
import { decodeJwt, refreshAccessToken, verifyJwt } from "@utils/jwt";
import type { NextFunction, Request, Response } from "express";
import { pool } from "../database";
import { logger } from "../server";

const nonProtectedEndpoints: ReadonlySet<string> = new Set([
	"/auth/login",
	"/auth/register",
	"/auth/verifyEmail",
	"/auth/resetPassword",
	"/auth/changePassword",
	"/auth/refresh",
	"/auth/google",
	"/auth/google/callback",
	"/auth/university/login",
	"/auth/university/callback",
]);

const userRepository = new UserRepository(pool);

function bearerToken(req: Request): string | undefined {
	const header = req.headers.authorization;
	if (!header?.toLowerCase().startsWith("bearer ")) return undefined;
	return header.slice(7).trim() || undefined;
}

/**
 * Authenticate with `Authorization: Bearer <access token>`. When the access token has expired
 * but the httpOnly refresh cookie is valid, a new access token is issued in `X-New-Access-Token`.
 * Sets `res.locals.user` to the caller's own profile.
 */
export const jwtMiddleware = async (req: Request, res: Response, next: NextFunction) => {
	if (nonProtectedEndpoints.has(req.path)) {
		return next();
	}

	let token = bearerToken(req);
	if (!token) {
		return sendError(res, 401, "AUTH_REQUIRED", "Unauthorized");
	}

	try {
		const decoded = decodeJwt(token);
		if (!decoded?.userId || decoded.type !== "access") {
			return sendError(res, 401, "INVALID_TOKEN", "Invalid token type");
		}

		if (decoded.exp && Date.now() >= decoded.exp * 1000) {
			const refreshToken = readCookie(req.headers, REFRESH_COOKIE);
			const refreshed = refreshToken ? refreshAccessToken(refreshToken) : null;
			if (!refreshed) {
				return sendError(res, 401, "TOKEN_EXPIRED", "Access token expired");
			}
			token = refreshed;
			res.setHeader("X-New-Access-Token", refreshed);
			res.cookie(ACCESS_COOKIE, refreshed, accessCookieOptions);
		}

		const verified = verifyJwt(token);
		if (!verified?.userId || verified.type !== "access") {
			return sendError(res, 401, "INVALID_TOKEN", "Token verification failed");
		}

		const user = await userRepository.findUserById(verified.userId);
		if (!user) {
			return sendError(res, 401, "USER_NOT_FOUND", "User not found");
		}

		res.locals.user = toSelfUser(user);
		next();
	} catch (error) {
		logger.error(`JWT middleware error: ${error}`);
		return sendError(res, 401, "INVALID_TOKEN", "Invalid token");
	}
};
