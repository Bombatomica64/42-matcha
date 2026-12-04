import { UserController } from "@controllers/user.controller";
import { interactionLimiter, passLimiter } from "@middleware/rate-limit.middleware";
import { UserService } from "@services/user.services";
import type { Router } from "express";
import { Router as createRouter } from "express";

const userRoutes = (): Router => {
	const router = createRouter();
	const controller = new UserController(new UserService());

	// Fixed paths first: anything after them under "/:id" would otherwise shadow them.
	router.get("/profile", controller.getSelf.bind(controller));
	router.patch("/profile", controller.updateProfile.bind(controller));
	router.put("/profile", controller.updateProfile.bind(controller));

	router.get("/discover", controller.discover.bind(controller));
	router.get("/search", controller.search.bind(controller));

	router.get("/me/visitors", controller.visitors.bind(controller));
	router.get("/me/likers", controller.likers.bind(controller));
	router.get("/me/matches", controller.matches.bind(controller));

	router.get("/:id", controller.getUserById.bind(controller));
	router.post("/:id/like", interactionLimiter, controller.like.bind(controller));
	router.delete("/:id/like", interactionLimiter, controller.unlike.bind(controller));
	router.post("/:id/pass", passLimiter, controller.pass.bind(controller));
	router.delete("/:id/pass", passLimiter, controller.unpass.bind(controller));
	router.post("/:id/block", interactionLimiter, controller.block.bind(controller));
	router.delete("/:id/block", interactionLimiter, controller.unblock.bind(controller));
	router.post("/:id/report", interactionLimiter, controller.report.bind(controller));

	return router;
};

export default userRoutes;
