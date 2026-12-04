import { UsersMapController } from "@controllers/users-map.controller";
import { Router as createRouter, type Router } from "express";

/**
 * Bonus: interactive map of users. Mounted at /users/map, before the /users router,
 * whose `/:id` route would otherwise capture "map".
 */
const usersMapRoutes = (): Router => {
	const router = createRouter();
	const controller = new UsersMapController();

	router.get("/", controller.getUsersInBox);

	return router;
};

export default usersMapRoutes;
