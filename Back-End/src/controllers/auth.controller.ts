import type { components } from "@generated/typescript/api";
import type { Gender, SexualOrientation } from "@models/user.entity";
import type { AuthService } from "@services/auth.services";
import {
	ACCESS_COOKIE,
	accessCookieOptions,
	REFRESH_COOKIE,
	readCookie,
	refreshCookieOptions,
} from "@utils/cookies";
import { badRequest, bodyObject, requireUserId, sendError } from "@utils/http";
import { ValidationSchemas } from "@utils/validation";
import type { Request, Response } from "express";

type RegisterResponse = components["schemas"]["RegisterResponse"];
type LoginResponse = components["schemas"]["LoginResponse"];
type LogoutResponse = components["schemas"]["LogoutResponse"];
type VerifyEmailResponse = components["schemas"]["verifyEmailResponse"];
type ResetPasswordResponse = components["schemas"]["ResetPasswordResponse"];

const GENDERS: readonly Gender[] = ["male", "female", "other"];
const ORIENTATIONS: readonly (SexualOrientation | "other")[] = [
	"heterosexual",
	"homosexual",
	"bisexual",
	"other",
];

function requiredString(body: Record<string, unknown>, key: string, maxLength = 255): string {
	const value = body[key];
	if (typeof value !== "string" || value.trim() === "") {
		throw badRequest("Missing required fields");
	}
	if (value.length > maxLength) throw badRequest(`'${key}' is too long`);
	return value.trim();
}

function finiteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export class AuthController {
	constructor(private authService: AuthService) {}

	async register(req: Request, res: Response): Promise<void> {
		const body = bodyObject(req.body);
		const username = requiredString(body, "username", 20);
		const email = requiredString(body, "email", 100);
		const firstName = requiredString(body, "first_name", 50);
		const lastName = requiredString(body, "last_name", 50);
		const birthDateRaw = requiredString(body, "birth_date", 30);
		const gender = GENDERS.find((g) => g === body.gender);
		const orientation = ORIENTATIONS.find((o) => o === body.sexual_orientation);
		if (typeof body.password !== "string" || !gender || !orientation) {
			throw badRequest("Missing required fields");
		}
		if (!ValidationSchemas.validateEmail(email)) {
			throw badRequest("Invalid email format", "INVALID_EMAIL");
		}
		if (!ValidationSchemas.validateUsername(username)) {
			throw badRequest(
				"Username must be 3-20 characters, alphanumeric and underscore only",
				"INVALID_USERNAME",
			);
		}
		const birthDate = new Date(birthDateRaw);
		if (Number.isNaN(birthDate.getTime()) || birthDate > new Date()) {
			throw badRequest("Invalid birth date", "INVALID_BIRTH_DATE");
		}
		const bio = typeof body.bio === "string" ? body.bio.slice(0, 500) : undefined;

		const rawLocation =
			typeof body.location === "object" && body.location !== null ? body.location : {};
		const lat = finiteNumber("lat" in rawLocation ? rawLocation.lat : undefined);
		const lng = finiteNumber("lng" in rawLocation ? rawLocation.lng : undefined);
		const hasLocation =
			lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

		const newUser = await this.authService.registerUser({
			username,
			email,
			password: body.password,
			first_name: firstName,
			last_name: lastName,
			birth_date: birthDate,
			bio,
			gender,
			sexual_orientation: orientation,
			location: hasLocation ? { type: "Point", coordinates: [lng, lat] } : undefined,
			location_manual: hasLocation && body.location_manual === true,
		});

		const response: RegisterResponse = {
			message: "User registered successfully",
			user_id: newUser.id,
		};
		res.status(201).json(response);
	}

	async login(req: Request, res: Response): Promise<void> {
		const body = bodyObject(req.body);
		const login = body.email_or_username;
		const password = body.password;
		if (typeof login !== "string" || !login || typeof password !== "string" || !password) {
			throw badRequest("Email/username and password are required");
		}

		const result = await this.authService.loginUser(login, password, req.ip);
		if (!result) {
			sendError(res, 401, "INVALID_CREDENTIALS", "Invalid credentials");
			return;
		}

		res.cookie(REFRESH_COOKIE, result.refreshToken, refreshCookieOptions);
		res.cookie(ACCESS_COOKIE, result.accessToken, accessCookieOptions);
		const response: LoginResponse = {
			message: "Login successful",
			token: result.accessToken,
			user_id: result.user.id,
		};
		res.status(200).json(response);
	}

	/** New access token from the refresh cookie (or the `x-refresh-token` header). */
	async refreshToken(req: Request, res: Response): Promise<void> {
		const header = req.headers["x-refresh-token"];
		const refreshToken =
			readCookie(req.headers, REFRESH_COOKIE) ?? (typeof header === "string" ? header : undefined);
		if (!refreshToken) {
			sendError(res, 401, "TOKEN_REQUIRED", "Refresh token is required");
			return;
		}

		const result = await this.authService.refreshToken(refreshToken);
		if (!result) {
			sendError(res, 401, "INVALID_TOKEN", "Invalid or expired refresh token");
			return;
		}

		res.cookie(ACCESS_COOKIE, result.accessToken, accessCookieOptions);
		res.status(200).json({
			message: "Token refreshed successfully",
			access_token: result.accessToken,
		});
	}

	/** Mark the caller offline (last_seen = now) and clear the auth cookies. */
	async logout(_req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		await this.authService.logoutUser(userId);
		res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOptions, maxAge: undefined });
		res.clearCookie(ACCESS_COOKIE, { ...accessCookieOptions, maxAge: undefined });
		const response: LogoutResponse = { message: "User logged out successfully" };
		res.status(200).json(response);
	}

	async verifyEmail(req: Request, res: Response): Promise<void> {
		const { token } = req.query;
		if (typeof token !== "string" || !token) {
			throw badRequest("Verification token is required", "TOKEN_REQUIRED");
		}
		if (!(await this.authService.verifyEmail(token))) {
			throw badRequest("Invalid or expired verification token", "INVALID_TOKEN");
		}
		const response: VerifyEmailResponse = { message: "Email verified successfully" };
		res.status(200).json(response);
	}

	/** Always the same 200, whether or not the email exists. */
	async resetPassword(req: Request, res: Response): Promise<void> {
		const { email } = bodyObject(req.body);
		if (typeof email !== "string" || !email) {
			throw badRequest("Email is required", "EMAIL_REQUIRED");
		}
		await this.authService.requestPasswordReset(email.trim());
		const response: ResetPasswordResponse = {
			message: "If an account exists for this email, a reset link has been sent",
		};
		res.status(200).json(response);
	}

	/** Set a new password with a reset token (`token` in the body; the query is still accepted). */
	async changePassword(req: Request, res: Response): Promise<void> {
		const body = bodyObject(req.body);
		const token = typeof body.token === "string" ? body.token : req.query.token;
		if (typeof token !== "string" || !token) {
			throw badRequest("Password change token is required", "TOKEN_REQUIRED");
		}
		if (typeof body.newPassword !== "string" || !body.newPassword) {
			throw badRequest("New password is required", "PASSWORD_REQUIRED");
		}
		if (!(await this.authService.resetPassword(token, body.newPassword))) {
			throw badRequest("Invalid, expired or already used reset token", "INVALID_TOKEN");
		}
		const response: ResetPasswordResponse = { message: "Password reset successfully" };
		res.status(200).json(response);
	}
}
