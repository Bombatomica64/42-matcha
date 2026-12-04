import { NotificationRepository } from "@repositories/notification.repository";
import { createPaginatedResponse } from "@utils/pagination";

export class NotificationService {
	constructor(private repo: NotificationRepository = new NotificationRepository()) {}

	async list(userId: string, page: number, limit: number, sort?: string, order?: "asc" | "desc") {
		const { rows, total } = await this.repo.getPage(userId, { page, limit, sort, order });
		return createPaginatedResponse(rows, total, page, limit, "/notifications");
	}

	async listUnread(userId: string, page: number, limit: number) {
		const { rows, total } = await this.repo.getPage(userId, { page, limit, unreadOnly: true });
		return createPaginatedResponse(rows, total, page, limit, "/notifications/unread");
	}

	async unreadCount(userId: string) {
		return { unread: await this.repo.countUnread(userId) };
	}

	async markRead(userId: string, id: string) {
		return this.repo.markRead(userId, id);
	}

	async markAllRead(userId: string) {
		return { updated: await this.repo.markAllRead(userId) };
	}
}
