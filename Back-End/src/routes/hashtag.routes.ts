import { HashtagController } from "@controllers/hashtag.controller";
import { HashtagService } from "@services/hashtag.service";
import type { Router } from "express";
import { Router as createRouter } from "express";

const hashtagRoutes = (): Router => {
	const router = createRouter();
	const controller = new HashtagController(new HashtagService());

	router.get("/", controller.list.bind(controller));
	router.get("/search", controller.search.bind(controller));
	router.get("/me", controller.mine.bind(controller));
	router.post("/", controller.createAndAttach.bind(controller));
	router.post("/:id", controller.attach.bind(controller));
	router.delete("/:id", controller.detach.bind(controller));
	return router;
};

export default hashtagRoutes;
