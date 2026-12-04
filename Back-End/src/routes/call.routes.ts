import { CallController } from "@controllers/call.controller";
import { Router as createRouter, type Router } from "express";

/** Mounted under /calls, behind jwtMiddleware. */
const callRoutes = (): Router => {
	const router = createRouter();
	const controller = new CallController();
	router.get("/ice-servers", controller.getIceServers.bind(controller));
	return router;
};

export default callRoutes;
