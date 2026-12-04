import { AuthController } from "@controllers/auth.controller";
import { UserIdentityRepository } from "@repositories/user-identity.repository";
import { AuthService } from "@services/auth.services";
import { requireUserId } from "@utils/http";
import type { Router } from "express";
import { Router as createRouter } from "express";
import { pool } from "../database";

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

	// OAuth / SSO sign-in lives in oauth.routes.ts (public, mounted before jwtMiddleware).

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
