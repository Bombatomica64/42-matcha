/**
 * /users. Input is parsed into typed values here; rules live in UserService. Errors are thrown as
 * HttpError and rendered by the global error handler.
 */
import { toSelfUser } from "@mappers/user.mapper";
import {
	DISCOVERY_SORTS,
	type DiscoveryQuery,
	defaultOrder,
} from "@repositories/discovery.repository";
import type { PageRequest, UserService } from "@services/user.services";
import {
	badRequest,
	bodyObject,
	notFound,
	optionalEnum,
	optionalInt,
	optionalList,
	optionalNumber,
	parsePageQuery,
	parseUuidParam,
	requireUserId,
} from "@utils/http";
import { buildBaseUrl } from "@utils/pagination";
import { parseProfileUpdate } from "@utils/profile-input";
import type { Request, Response } from "express";

export const MAX_REPORT_REASON = 255;
/** Large enough to mean "anywhere" (the web client sends 100000 for no limit). */
export const MAX_DISTANCE_KM = 100_000;

/** The query parameters that are echoed into pagination links. */
function echoQuery(query: Request["query"]): Record<string, string> {
	const echoed: Record<string, string> = {};
	for (const [key, value] of Object.entries(query)) {
		if (typeof value === "string") echoed[key] = value;
	}
	return echoed;
}

/** Shared by discover and search. Search adds an explicit origin (lat, lng) and radius. */
export function parseDiscoveryQuery(
	req: Request,
	viewerId: string,
	mode: DiscoveryQuery["mode"],
): DiscoveryQuery {
	const q = req.query;
	const { page, limit } = parsePageQuery(q, 20);
	const sort = optionalEnum("sort", q.sort, DISCOVERY_SORTS) ?? "score";
	const order = optionalEnum("order", q.order, ["asc", "desc"]) ?? defaultOrder(sort);
	const ageMin = optionalInt("ageMin", q.ageMin, { min: 18, max: 120 });
	const ageMax = optionalInt("ageMax", q.ageMax, { min: 18, max: 120 });
	const minFame = optionalNumber("minFame", q.minFame, { min: 0, max: 5 });
	const maxFame = optionalNumber("maxFame", q.maxFame, { min: 0, max: 5 });
	if (ageMin !== undefined && ageMax !== undefined && ageMin > ageMax) {
		throw badRequest("'ageMin' must be <= 'ageMax'");
	}
	if (minFame !== undefined && maxFame !== undefined && minFame > maxFame) {
		throw badRequest("'minFame' must be <= 'maxFame'");
	}
	let maxDistance = optionalNumber("maxDistance", q.maxDistance, { min: 0, max: MAX_DISTANCE_KM });
	const tags = optionalList("tags", q.tags)?.map((tag) => tag.replace(/^#/, "").toLowerCase());

	let origin: DiscoveryQuery["origin"];
	if (mode === "search") {
		const lat = optionalNumber("lat", q.lat, { min: -90, max: 90 });
		const lng = optionalNumber("lng", q.lng, { min: -180, max: 180 });
		if ((lat === undefined) !== (lng === undefined)) {
			throw badRequest("'lat' and 'lng' must be given together");
		}
		if (lat !== undefined && lng !== undefined) origin = { lat, lng };
		const radius = optionalNumber("radius", q.radius, { min: 0, max: MAX_DISTANCE_KM });
		if (radius !== undefined) maxDistance = Math.min(radius, maxDistance ?? radius);
	}

	return {
		viewerId,
		mode,
		origin,
		sort,
		order,
		page,
		limit,
		ageMin,
		ageMax,
		maxDistance,
		minFame,
		maxFame,
		minCommonTags: optionalInt("minCommonTags", q.minCommonTags, { min: 0, max: 1000 }),
		tags,
	};
}

export class UserController {
	constructor(private userService: UserService) {}

	private page(req: Request, defaultLimit = 20): PageRequest {
		const { page, limit } = parsePageQuery(req.query, defaultLimit);
		return { page, limit, baseUrl: `${buildBaseUrl(req)}${req.path}` };
	}

	public async getSelf(_req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const user = await this.userService.getUserById(userId);
		if (!user) throw notFound("User profile not found", "USER_NOT_FOUND");
		res.json({ user: toSelfUser(user) });
	}

	/** PATCH: any subset of the editable fields (see utils/profile-input). PUT: all of them. */
	public async updateProfile(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const update = parseProfileUpdate(req.body, { replace: req.method === "PUT" });
		const user = await this.userService.updateProfile(userId, update);
		res.json({ user: toSelfUser(user) });
	}

	public async getUserById(req: Request, res: Response): Promise<void> {
		const viewerId = requireUserId(res);
		const targetId = parseUuidParam(req.params.id, "User");
		res.json({ user: await this.userService.viewProfile(viewerId, targetId) });
	}

	public async discover(req: Request, res: Response): Promise<void> {
		const viewerId = requireUserId(res);
		const query = parseDiscoveryQuery(req, viewerId, "discover");
		res.json(
			await this.userService.browse(query, {
				...this.page(req),
				query: echoQuery(req.query),
			}),
		);
	}

	public async search(req: Request, res: Response): Promise<void> {
		const viewerId = requireUserId(res);
		const query = parseDiscoveryQuery(req, viewerId, "search");
		res.json(
			await this.userService.browse(query, {
				...this.page(req),
				query: echoQuery(req.query),
			}),
		);
	}

	public async like(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const targetId = parseUuidParam(req.params.id, "User");
		res.json(await this.userService.like(userId, targetId));
	}

	public async unlike(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const targetId = parseUuidParam(req.params.id, "User");
		res.json(await this.userService.unlike(userId, targetId));
	}

	public async pass(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const targetId = parseUuidParam(req.params.id, "User");
		res.json(await this.userService.pass(userId, targetId));
	}

	public async unpass(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const targetId = parseUuidParam(req.params.id, "User");
		res.json(await this.userService.unpass(userId, targetId));
	}

	public async block(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const targetId = parseUuidParam(req.params.id, "User");
		res.json(await this.userService.block(userId, targetId));
	}

	public async unblock(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const targetId = parseUuidParam(req.params.id, "User");
		res.json(await this.userService.unblock(userId, targetId));
	}

	public async report(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		const targetId = parseUuidParam(req.params.id, "User");
		const body = req.body === undefined ? {} : bodyObject(req.body);
		const reason = body.reason;
		if (reason !== undefined && reason !== null && typeof reason !== "string") {
			throw badRequest("'reason' must be a string");
		}
		if (typeof reason === "string" && reason.length > MAX_REPORT_REASON) {
			throw badRequest(`'reason' must be at most ${MAX_REPORT_REASON} characters`);
		}
		const text = typeof reason === "string" && reason.trim() ? reason.trim() : null;
		const created = await this.userService.report(userId, targetId, text);
		res.status(created ? 201 : 200).json({ reported: true });
	}

	public async visitors(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		res.json(await this.userService.visitors(userId, this.page(req)));
	}

	public async likers(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		res.json(await this.userService.likers(userId, this.page(req)));
	}

	public async matches(req: Request, res: Response): Promise<void> {
		const userId = requireUserId(res);
		res.json(await this.userService.matches(userId, this.page(req)));
	}
}
