import { type JobsOptions, type Processor, Queue, QueueEvents, Worker } from "bullmq";
import { env } from "../config/env";
import type { NotificationType } from "../types/notification";
import { createAndEmitNotification } from "../utils/notification-worker";
import { onShutdown } from "../utils/shutdown";

const connection = { connection: { url: env.REDIS_URL } };

export const NOTIFICATION_QUEUE = "notifications" as const;

export type NotificationJobData = {
	userId: string;
	actorId: string | null;
	type: NotificationType;
	metadata: Record<string, unknown> | null;
};

export const notificationQueue = new Queue<NotificationJobData>(NOTIFICATION_QUEUE, connection);

const processor: Processor<NotificationJobData> = async (job) => {
	const { userId, actorId, type, metadata } = job.data;
	await createAndEmitNotification(userId, actorId, type, metadata);
};

export const notificationWorker = new Worker<NotificationJobData>(
	NOTIFICATION_QUEUE,
	processor,
	connection,
);

export const notificationEvents = new QueueEvents(NOTIFICATION_QUEUE, connection);

onShutdown("notification queue", async () => {
	await notificationWorker.close();
	await notificationEvents.close();
	await notificationQueue.close();
});

export async function enqueueNotification(data: NotificationJobData, opts?: JobsOptions) {
	return notificationQueue.add("notify", data, {
		attempts: 3,
		backoff: { type: "exponential", delay: 500 },
		removeOnComplete: 1000,
		removeOnFail: 1000,
		...opts,
	});
}
