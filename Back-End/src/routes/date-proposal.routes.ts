import { DateProposalController } from "@controllers/date-proposal.controller";
import { Router as createRouter, type Router } from "express";

/** Bonus: schedule real-life dates between connected users. Mounted at /dates. */
const dateProposalRoutes = (): Router => {
	const router = createRouter();
	const controller = new DateProposalController();

	router.get("/", controller.list);
	router.post("/", controller.create);
	router.post("/:id/accept", controller.accept);
	router.post("/:id/decline", controller.decline);
	router.post("/:id/cancel", controller.cancel);

	return router;
};

export default dateProposalRoutes;
