import type { HashtagService } from "@services/hashtag.service";
import { bodyObject, notFound, optionalString, requireUserId } from "@utils/http";
import type { Request, Response } from "express";
import { buildBaseUrl, extractPaginationQuery } from "../utils/pagination";

/** A numeric tag id from the path; anything else is a 404. */
function tagIdParam(value: unknown): number {
	const id = typeof value === "string" && /^\d{1,9}$/.test(value) ? Number(value) : Number.NaN;
	if (!Number.isInteger(id) || id < 1) throw notFound("Hashtag not found");
	return id;
}

export class HashtagController {
	constructor(private hashtagService: HashtagService) {}

	/** GET /hashtags: every tag, paginated. */
	public async list(req: Request, res: Response): Promise<void> {
		res.json(await this.hashtagService.listAll(extractPaginationQuery(req), buildBaseUrl(req)));
	}

	/** GET /hashtags/search?q=prefix: up to 10 `{id, name}`, most used first. */
	public async search(req: Request, res: Response): Promise<void> {
		const q = optionalString("q", req.query.q, { maxLength: 100 }) ?? "";
		res.json(await this.hashtagService.search(q));
	}

	/** GET /hashtags/me: the caller's tags. */
	public async mine(_req: Request, res: Response): Promise<void> {
		res.json(await this.hashtagService.mine(requireUserId(res)));
	}

	/** POST /hashtags {name}: create the tag if missing and attach it to the caller. */
	public async createAndAttach(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		res.json(await this.hashtagService.createAndAttach(userId, bodyObject(req.body).name));
	}

	/** POST /hashtags/:id: attach an existing tag. */
	public async attach(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const tag = await this.hashtagService.attach(userId, tagIdParam(req.params.id));
		if (!tag) throw notFound("Hashtag not found");
		res.json({ message: "Hashtag added successfully", hashtag: tag });
	}

	/** DELETE /hashtags/:id: detach a tag from the caller. */
	public async detach(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const removed = await this.hashtagService.detach(userId, tagIdParam(req.params.id));
		if (!removed) throw notFound("Hashtag not found on your profile");
		res.json({ message: "Hashtag removed successfully" });
	}
}
