import { errorBody } from "@utils/http";
import type { Request, Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

/**
 * Per-user limit for social actions (like, unlike, block, report): enough for real use, low
 * enough to stop scripted mass-liking or report spam. Runs after jwtMiddleware, so the key is
 * the caller's id.
 */
export const interactionLimiter = rateLimit({
	windowMs: 60 * 1000,
	limit: 30,
	standardHeaders: true,
	legacyHeaders: false,
	keyGenerator: (req: Request, res: Response) =>
		res.locals.user?.id ?? ipKeyGenerator(req.ip ?? "unknown"),
	message: errorBody("TOO_MANY_REQUESTS", "Too many actions, slow down a little."),
});

/** Passing (swipe left) is quick and harmless to others, so it gets a looser per-user limit. */
export const passLimiter = rateLimit({
	windowMs: 60 * 1000,
	limit: 90,
	standardHeaders: true,
	legacyHeaders: false,
	keyGenerator: (req: Request, res: Response) =>
		res.locals.user?.id ?? ipKeyGenerator(req.ip ?? "unknown"),
	message: errorBody("TOO_MANY_REQUESTS", "Too many actions, slow down a little."),
});
