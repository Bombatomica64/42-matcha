import { OAuthAccountRepository, type OAuthUser } from "@repositories/oauth-account.repository";
import { UserRepository } from "@repositories/user.repository";
import { AuthService } from "@services/auth.services";
import type { OAuthLoginService } from "@services/oauth-login.service";
import {
	ACCESS_COOKIE,
	accessCookieOptions,
	REFRESH_COOKIE,
	refreshCookieOptions,
} from "@utils/cookies";
import { generateTokenPair } from "@utils/jwt";
import type { Request, Response } from "express";
import {
	fortyTwoAuthorizeUrl,
	fortyTwoExchangeCode,
	fortyTwoFetchProfile,
} from "../auth/fortytwo.client";
import { configuredProviders, fortyTwoConfig, frontendOrigin } from "../auth/oauth.config";
import { pool } from "../database";
import { logger } from "../server";

export class OAuthController {
	private readonly accounts = new OAuthAccountRepository(pool);
	private readonly users = new UserRepository(pool);

	constructor(private readonly logins: OAuthLoginService) {}

	/** GET /auth/providers -> [{key, name}] of the configured providers. */
	providers(_req: Request, res: Response): void {
		res.json(configuredProviders());
	}

	/** Redirect target when anything in an OAuth flow goes wrong. */
	fail(res: Response, reason: string): void {
		logger.warn(`OAuth sign-in failed: ${reason}`);
		res.redirect(302, `${frontendOrigin()}/login?error=oauth_failed`);
	}

	/** Hand the browser a single-use code; the SPA trades it for tokens via POST /auth/oauth/exchange. */
	async complete(res: Response, user: OAuthUser | undefined | false): Promise<void> {
		if (!user) return this.fail(res, "no user");
		const code = await this.logins.createLoginCode(user.id);
		res.redirect(302, `${frontendOrigin()}/oauth/callback?code=${encodeURIComponent(code)}`);
	}

	/** GET /auth/fortytwo -> 302 to the 42 consent page. */
	async fortyTwoStart(_req: Request, res: Response): Promise<void> {
		const config = fortyTwoConfig();
		if (!config) {
			res.status(404).json({ error: "PROVIDER_DISABLED", message: "42 sign-in is not configured" });
			return;
		}
		const state = await this.logins.createState("fortytwo");
		res.redirect(302, fortyTwoAuthorizeUrl(config, state));
	}

	/** GET /auth/fortytwo/callback?code&state */
	async fortyTwoCallback(req: Request, res: Response): Promise<void> {
		const config = fortyTwoConfig();
		if (!config) return this.fail(res, "42 not configured");
		const { code, state, error } = req.query;
		if (typeof error === "string") return this.fail(res, `42 returned ${error.slice(0, 64)}`);
		if (!(await this.logins.consumeState("fortytwo", state))) {
			return this.fail(res, "state mismatch");
		}
		if (typeof code !== "string" || code.length === 0 || code.length > 512) {
			return this.fail(res, "missing code");
		}
		try {
			const accessToken = await fortyTwoExchangeCode(config, code);
			const me = await fortyTwoFetchProfile(accessToken);
			const user = await this.accounts.findOrCreate({
				provider: "fortytwo",
				providerUserId: me.id,
				email: me.email,
				firstName: me.firstName,
				lastName: me.lastName,
				usernameHint: me.login,
				profile: { login: me.login, image: me.imageUrl, provider: "fortytwo" },
			});
			await this.complete(res, user);
		} catch (err) {
			this.fail(res, String(err));
		}
	}

	/** POST /auth/oauth/exchange {code} -> same payload as POST /auth/login. */
	async exchange(req: Request, res: Response): Promise<void> {
		const code = (req.body as { code?: unknown } | undefined)?.code;
		if (typeof code !== "string" || code.length === 0 || code.length > 256) {
			res.status(400).json({ error: "VALIDATION_ERROR", message: "code is required" });
			return;
		}
		const userId = await this.logins.consumeLoginCode(code);
		const user = userId ? await this.users.findById(userId) : null;
		if (!user) {
			res
				.status(401)
				.json({ error: "INVALID_CODE", message: "This sign-in link is invalid or has expired" });
			return;
		}

		const { accessToken, refreshToken } = generateTokenPair({
			id: user.id,
			username: user.username,
		});
		// Same cookies and IP-location fallback as AuthController.login.
		res.cookie(REFRESH_COOKIE, refreshToken, refreshCookieOptions);
		res.cookie(ACCESS_COOKIE, accessToken, accessCookieOptions);
		if (!user.location) void new AuthService().locateFromIp(user.id, req.ip);
		res.status(200).json({ message: "Login successful", token: accessToken, user_id: user.id });
	}
}
