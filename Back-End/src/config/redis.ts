import IORedis, { type Redis, type RedisOptions } from "ioredis";
import { onShutdown } from "../utils/shutdown";

const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379";

let client: Redis | null = null;
let subscriber: Redis | null = null;

export function getRedisClient(): Redis {
	if (!client) {
		client = new IORedis(
			REDIS_URL as string,
			{
				maxRetriesPerRequest: 2,
				enableReadyCheck: true,
				lazyConnect: false,
			} as RedisOptions,
		);
		const created = client;
		onShutdown("redis client", () => closeRedis(created));
	}
	return client;
}

export function getRedisSubscriber(): Redis {
	if (!subscriber) {
		subscriber = new IORedis(REDIS_URL as string);
		const created = subscriber;
		onShutdown("redis subscriber", () => closeRedis(created));
	}
	return subscriber;
}

async function closeRedis(redis: Redis): Promise<void> {
	if (redis === client) client = null;
	if (redis === subscriber) subscriber = null;
	if (redis.status !== "end") await redis.quit();
}

export const redisKeys = {
	user: (id: string) => `user:${id}`,
};
