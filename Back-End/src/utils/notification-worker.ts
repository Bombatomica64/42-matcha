import { pool } from "../database";
import { NotificationRepository } from "../repositories/notification.repository";
import { logger } from "../server";
import { emitNotificationToUser } from "../sockets/notifications.socket";
import type { NotificationDTO, NotificationType } from "../types/notification";

/**
 * Worker side of a notification: store it (skipped when the pair is blocked) and push it to the
 * recipient's sockets. Kept apart from the emitter so the BullMQ worker has no circular import.
 */
export async function createAndEmitNotification(
	userId: string,
	actorId: string | null,
	type: NotificationType,
	metadata: Record<string, unknown> | null,
): Promise<NotificationDTO | null> {
	const repository = new NotificationRepository(pool);
	const dto = await repository.create({ user_id: userId, actor_id: actorId, type, metadata });
	if (!dto) {
		logger.debug({ userId, actorId, type }, "[NotificationWorker] Skipped (blocked pair or self)");
		return null;
	}

	try {
		emitNotificationToUser(userId, dto);
	} catch (err) {
		logger.error({ err }, "[NotificationWorker] Socket emit failed");
		await repository.markFailed(dto.id);
	}
	return dto;
}
