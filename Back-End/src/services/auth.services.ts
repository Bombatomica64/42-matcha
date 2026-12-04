import crypto from "node:crypto";
import type { RegisterUserData, User } from "@models/user.entity";
import { UserRepository } from "@repositories/user.repository";
import { emailService } from "@utils/email";
import { locateIp } from "@utils/geoip";
import { comparePassword, hashPassword } from "@utils/hash";
import { HttpError } from "@utils/http";
import { generateTokenPair, refreshAccessToken, verifyJwt } from "@utils/jwt";
import { checkPasswordPolicy } from "@utils/password-policy";
import { pool } from "../database";
import { logger } from "../server";

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

/** Only the SHA-256 of a reset token is stored, so a database leak does not leak live tokens. */
export function hashResetToken(token: string): string {
	return crypto.createHash("sha256").update(token).digest("hex");
}

function assertPasswordPolicy(
	password: unknown,
	username?: string | null,
): asserts password is string {
	const check = checkPasswordPolicy(password, username);
	if (!check.ok) throw new HttpError(400, "WEAK_PASSWORD", check.message);
}

export class AuthService {
	private userRepository: UserRepository;

	constructor() {
		this.userRepository = new UserRepository(pool);
	}

	/**
	 * Register a new user. Local sign-ups must pass the password policy; OAuth sign-ups get a
	 * random unusable password.
	 */
	async registerUser(userData: RegisterUserData): Promise<User> {
		const taken = await this.userRepository.findTaken(userData.email, userData.username);
		if (taken.email) throw new HttpError(400, "EMAIL_TAKEN", "User with this email already exists");
		if (taken.username) throw new HttpError(400, "USERNAME_TAKEN", "Username is already taken");

		if (userData.password !== undefined) {
			assertPasswordPolicy(userData.password, userData.username);
		}
		const rawPassword = userData.password ?? crypto.randomBytes(32).toString("hex");
		const verificationToken = crypto.randomBytes(32).toString("hex");

		const newUser = await this.userRepository.createUser({
			username: userData.username,
			email: userData.email,
			password: await hashPassword(rawPassword),
			first_name: userData.first_name,
			last_name: userData.last_name,
			birth_date: userData.birth_date,
			bio: userData.bio ?? null,
			gender: userData.gender,
			sexual_orientation:
				userData.sexual_orientation === "other" ? "bisexual" : userData.sexual_orientation,
			location: userData.location ?? null,
			location_manual: userData.location_manual ?? false,
			email_verification_token: verificationToken,
			google_id: userData.google_id ?? null,
			university_id: userData.university_id ?? null,
			auth_provider: userData.auth_provider ?? "local",
		});

		try {
			await emailService.sendVerificationEmail(newUser.email, verificationToken);
		} catch (error) {
			logger.error(`Verification email failed for user ${newUser.id}: ${error}`);
		}
		return newUser;
	}

	/**
	 * Check credentials, mark the user online and issue a token pair. Returns null for bad
	 * credentials; throws 403 for an unverified account.
	 */
	async loginUser(
		emailOrUsername: string,
		password: string,
		ip?: string,
	): Promise<{
		user: { id: string; username: string; has_location: boolean };
		accessToken: string;
		refreshToken: string;
	} | null> {
		const credentials = await this.userRepository.findCredentials(emailOrUsername);
		if (!credentials) return null;

		const isPasswordValid = await comparePassword(password, credentials.password);
		if (!isPasswordValid) return null;

		if (!credentials.activated) {
			throw new HttpError(403, "EMAIL_NOT_VERIFIED", "Please verify your email before logging in");
		}

		await this.userRepository.setOnlineStatus(credentials.id, true);
		if (!credentials.has_location) void this.locateFromIp(credentials.id, ip);
		const { accessToken, refreshToken } = generateTokenPair({
			id: credentials.id,
			username: credentials.username,
		});

		return {
			user: {
				id: credentials.id,
				username: credentials.username,
				has_location: credentials.has_location,
			},
			accessToken,
			refreshToken,
		};
	}

	/**
	 * Give a user without a location an approximate one from their IP. Runs in the background
	 * after login: it never delays or fails the login, and never overwrites a location set since.
	 */
	async locateFromIp(userId: string, ip: string | undefined): Promise<void> {
		try {
			const { latitude, longitude } = await locateIp(ip);
			await this.userRepository.setApproximateLocation(userId, latitude, longitude);
		} catch (err) {
			logger.warn({ err, userId }, "Could not set an approximate location from the IP");
		}
	}

	/** Activate the account; the token is cleared (NULL) so it cannot be replayed. */
	async verifyEmail(token: string): Promise<boolean> {
		return this.userRepository.consumeVerificationToken(token);
	}

	/**
	 * Email a single-use reset link valid for one hour. Silent for unknown emails, and never
	 * throws on mail failures, so the response never reveals whether an account exists.
	 */
	async requestPasswordReset(email: string): Promise<void> {
		const user = await this.userRepository.findUserByEmail(email);
		if (!user) return;

		const token = crypto.randomBytes(32).toString("hex");
		await this.userRepository.setPasswordResetToken(
			user.id,
			hashResetToken(token),
			new Date(Date.now() + RESET_TOKEN_TTL_MS),
		);
		try {
			await emailService.sendPasswordResetEmail(user.email, token);
		} catch (error) {
			logger.error(`Password reset email failed for user ${user.id}: ${error}`);
		}
	}

	/**
	 * Set a new password from a reset token. The policy is checked before the token is consumed,
	 * so a rejected password does not burn the link. Returns false for unknown/expired/used tokens.
	 */
	async resetPassword(token: string, newPassword: string): Promise<boolean> {
		const tokenHash = hashResetToken(token);
		const owner = await this.userRepository.findOneBy({ password_reset_token: tokenHash });
		if (
			!owner ||
			!owner.password_reset_expires_at ||
			owner.password_reset_expires_at < new Date()
		) {
			return false;
		}
		assertPasswordPolicy(newPassword, owner.username);

		const consumed = await this.userRepository.consumePasswordResetToken(tokenHash);
		if (!consumed) return false;
		await this.userRepository.setPassword(consumed.id, await hashPassword(newPassword));
		return true;
	}

	async refreshToken(refreshToken: string): Promise<{ accessToken: string } | null> {
		const payload = verifyJwt(refreshToken);
		if (!payload || payload.type !== "refresh") return null;

		const user = await this.userRepository.findUserById(payload.userId);
		if (!user || !user.activated) return null;

		const newAccessToken = refreshAccessToken(refreshToken);
		return newAccessToken ? { accessToken: newAccessToken } : null;
	}

	/** Mark the user offline; last_seen becomes now. */
	async logoutUser(userId: string): Promise<void> {
		await this.userRepository.setOnlineStatus(userId, false);
	}
}
