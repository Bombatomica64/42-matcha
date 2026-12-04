import { NotificationService } from "@services/notification.service";
import { notFound, parseUuidParam, requireUserId } from "@utils/http";
import { extractPaginationQuery } from "@utils/pagination";
import type { Request, Response } from "express";
import { emitAllNotificationsRead, emitNotificationRead } from "../sockets/notifications.socket";

/** Errors are thrown and rendered by the global error handler (Express 5 forwards rejections). */
export class NotificationController {
	constructor(private service: NotificationService = new NotificationService()) {}

	list = async (req: Request, res: Response) => {
		const userId = requireUserId(res);
		const { page, limit, sort, order } = extractPaginationQuery(req);
		res.json(await this.service.list(userId, page ?? 1, limit ?? 10, sort, order));
	};

	listUnread = async (req: Request, res: Response) => {
		const userId = requireUserId(res);
		const { page, limit } = extractPaginationQuery(req);
		res.json(await this.service.listUnread(userId, page ?? 1, limit ?? 10));
	};

	unreadCount = async (_req: Request, res: Response) => {
		const userId = requireUserId(res);
		res.json(await this.service.unreadCount(userId));
	};

	markRead = async (req: Request, res: Response) => {
		const userId = requireUserId(res);
		const id = parseUuidParam(req.params.id, "Notification");
		const row = await this.service.markRead(userId, id);
		if (!row) throw notFound("Notification not found");
		emitNotificationRead(userId, id);
		res.json(row);
	};

	markAllRead = async (_req: Request, res: Response) => {
		const userId = requireUserId(res);
		const result = await this.service.markAllRead(userId);
		emitAllNotificationsRead(userId);
		res.json(result);
	};
}
