import { getRedisClient } from "@config/redis";
import { OAuthController } from "@controllers/oauth.controller";
import type { OAuthUser } from "@repositories/oauth-account.repository";
import { OAuthLoginService } from "@services/oauth-login.service";
import type { NextFunction, Request, Response } from "express";
import { Router as createRouter, type Router } from "express";
import rateLimit from "express-rate-limit";
import passport, { oauthProviders } from "../auth/passport.config";

/**
 * Public OAuth / SSO routes (bonus), mounted under /auth *before* jwtMiddleware:
 *   GET  /auth/providers                  configured providers for the login page
 *   GET  /auth/fortytwo, /fortytwo/callback          42 intra (hand-written OAuth2)
 *   GET  /auth/google, /google/callback              Google (passport), when configured
 *   GET  /auth/university/login, POST /university/callback   SAML, when configured
 *   POST /auth/oauth/exchange {code}      single-use code -> login token payload
 */
const oauthRoutes = (): Router => {
	const router = createRouter();
	const controller = new OAuthController(new OAuthLoginService(getRedisClient));

	const limiter = rateLimit({
		windowMs: 15 * 60 * 1000,
		limit: 60,
		standardHeaders: true,
		legacyHeaders: false,
		message: { error: "TOO_MANY_REQUESTS", message: "Too many sign-in attempts, try again later." },
	});

	const wrap =
		(handler: (req: Request, res: Response) => Promise<void> | void) =>
		async (req: Request, res: Response) => {
			try {
				await handler(req, res);
			} catch (err) {
				if (!res.headersSent) controller.fail(res, String(err));
			}
		};

	/** Run a passport strategy and finish with the login-code redirect, never an API-host page. */
	const viaPassport =
		(strategy: string, options: passport.AuthenticateOptions = {}) =>
		(req: Request, res: Response, next: NextFunction) => {
			passport.authenticate(
				strategy,
				{ session: false, ...options },
				(err: unknown, user: OAuthUser | false | undefined) => {
					if (err || !user) return controller.fail(res, err ? String(err) : `${strategy} refused`);
					controller.complete(res, user).catch((e: unknown) => controller.fail(res, String(e)));
				},
			)(req, res, next);
		};

	router.get("/providers", (req, res) => controller.providers(req, res));
	router.post(
		"/oauth/exchange",
		limiter,
		wrap(async (req, res) => {
			try {
				await controller.exchange(req, res);
			} catch {
				res.status(500).json({ error: "SERVER_ERROR", message: "Sign-in failed" });
			}
		}),
	);

	router.get(
		"/fortytwo",
		limiter,
		wrap((req, res) => controller.fortyTwoStart(req, res)),
	);
	router.get(
		"/fortytwo/callback",
		limiter,
		wrap((req, res) => controller.fortyTwoCallback(req, res)),
	);

	if (oauthProviders.google) {
		router.get(
			"/google",
			limiter,
			passport.authenticate("google", { scope: ["profile", "email"], session: false }),
		);
		router.get("/google/callback", limiter, viaPassport("google"));
	}

	if (oauthProviders.university) {
		router.get(
			"/university/login",
			limiter,
			passport.authenticate("university-saml", { session: false }),
		);
		router.post("/university/callback", limiter, viaPassport("university-saml"));
	}

	return router;
};

export default oauthRoutes;
