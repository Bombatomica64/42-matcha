import { AuthController } from "@controllers/auth.controller";
import { UserIdentityRepository } from "@repositories/user-identity.repository";
import { AuthService } from "@services/auth.services";
import {
	ACCESS_COOKIE,
	accessCookieOptions,
	REFRESH_COOKIE,
	refreshCookieOptions,
} from "@utils/cookies";
import { requireUserId } from "@utils/http";
import { generateTokenPair } from "@utils/jwt";
import type { Request, Response, Router } from "express";
import { Router as createRouter } from "express";
import passport, { oauthProviders } from "../auth/passport.config";
import { pool } from "../database";

/** After a successful OAuth/SAML login: issue our own token pair as cookies and go home. */
function completeExternalLogin(req: Request, res: Response): void {
	const user = req.user;
	if (!user?.id) {
		res.redirect("/login?error=oauth_failed");
		return;
	}
	// Approximate location for accounts that have none yet (background, never blocks the login).
	void new AuthService().locateFromIp(user.id, req.ip);
	const tokens = generateTokenPair({ id: user.id, username: user.username });
	res.cookie(REFRESH_COOKIE, tokens.refreshToken, refreshCookieOptions);
	res.cookie(ACCESS_COOKIE, tokens.accessToken, accessCookieOptions);
	res.redirect("/home");
}

const authRoutes = (): Router => {
	const router = createRouter();

	const authService = new AuthService();
	const authController = new AuthController(authService);
	const identityRepo = new UserIdentityRepository(pool);

	router.post("/register", authController.register.bind(authController));
	router.post("/login", authController.login.bind(authController));
	router.post("/logout", authController.logout.bind(authController));
	router.post("/refresh", authController.refreshToken.bind(authController));
	router.post("/resetPassword", authController.resetPassword.bind(authController));
	router.post("/changePassword", authController.changePassword.bind(authController));
	router.get("/verifyEmail", authController.verifyEmail.bind(authController));

	// OAuth2: Google (only when GOOGLE_CLIENT_ID/SECRET are set)
	if (oauthProviders.google) {
		router.get(
			"/google",
			passport.authenticate("google", { scope: ["profile", "email"], session: false }),
		);
		router.get(
			"/google/callback",
			passport.authenticate("google", { failureRedirect: "/login", session: false }),
			completeExternalLogin,
		);
	}

	// SAML: University (only when UNIVERSITY_SAML_* are set)
	if (oauthProviders.university) {
		router.get("/university/login", passport.authenticate("university-saml", { session: false }));
		router.post(
			"/university/callback",
			passport.authenticate("university-saml", { failureRedirect: "/login", session: false }),
			completeExternalLogin,
		);
	}

	// Linked identities/providers of the current user
	router.get("/identities", async (_req, res) => {
		const identities = await identityRepo.listForUser(requireUserId(res));
		res.json({
			identities: identities.map((i) => ({
				id: i.id,
				provider_key: i.provider_key,
				provider_name: i.provider_name,
				provider_user_id: i.provider_user_id,
				email: i.email,
				created_at: i.created_at,
			})),
		});
	});

	return router;
};

export default authRoutes;
