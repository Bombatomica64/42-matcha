import type { SelfUser } from "@mappers/user.mapper";
import { toSelfUser } from "@mappers/user.mapper";
import { UserRepository } from "@repositories/user.repository";
import { verifyJwt } from "@utils/jwt";
import type { Server, Socket } from "socket.io";
import { pool } from "../database";
import { logger } from "../server";
import { registerChatNamespace } from "./chat.sockets";
import { getIO } from "./init.socket";
import { setupNotificationHandlers } from "./notifications.socket";

declare module "socket.io" {
	interface Socket {
		userId: string;
		user: SelfUser;
	}
}

const userRepository = new UserRepository(pool);

export const userRoom = (userId: string) => `user_${userId}`;

/** The token from the handshake: `auth.token`, a Bearer header, or `?token=`. */
function handshakeToken(socket: Socket): string | null {
	const { auth, headers, query } = socket.handshake;
	if (typeof auth.token === "string" && auth.token) return auth.token;
	const header = headers.authorization;
	if (header?.startsWith("Bearer ")) return header.slice("Bearer ".length);
	return typeof query.token === "string" && query.token ? query.token : null;
}

/** Socket.IO middleware: a valid access token, and the user it names, or the connection fails. */
export async function authenticateSocket(socket: Socket, next: (err?: Error) => void) {
	try {
		const token = handshakeToken(socket);
		if (!token) return next(new Error("Authentication error: No token provided"));
		const decoded = verifyJwt(token);
		if (!decoded || decoded.type !== "access") {
			return next(new Error("Authentication error: Invalid token"));
		}
		const user = await userRepository.findUserById(decoded.userId);
		if (!user) return next(new Error("Authentication error: User not found"));
		socket.userId = user.id;
		socket.user = toSelfUser(user);
		next();
	} catch (err) {
		logger.error({ err }, "Socket authentication error");
		next(new Error("Authentication error: Invalid token"));
	}
}

/** Presence: a user is online while at least one of their sockets is connected. */
export async function markOnline(userId: string): Promise<void> {
	await userRepository.setOnlineStatus(userId, true);
}

/**
 * Called after one of the user's sockets disconnected: when it was the last one, the user goes
 * offline and last_seen becomes now.
 */
export async function markOfflineIfLastSocket(io: Server, userId: string): Promise<boolean> {
	const remaining = await io.in(userRoom(userId)).fetchSockets();
	if (remaining.length > 0) return false;
	await userRepository.setOnlineStatus(userId, false);
	return true;
}

export function registerConnectionHandlers() {
	const io = getIO();

	// Custom namespaces (must happen after io is initialised in index.ts)
	registerChatNamespace(io);

	io.use((socket, next) => {
		void authenticateSocket(socket, next);
	});

	io.on("connection", (socket: Socket) => {
		const { userId } = socket;
		logger.info(`User ${userId} connected via Socket.IO (${socket.id})`);
		socket.join(userRoom(userId));
		setupNotificationHandlers(socket);

		markOnline(userId)
			.then(() => socket.broadcast.emit("userStatusUpdate", { userId, status: "online" }))
			.catch((err) => logger.error({ err, userId }, "Failed to mark user online"));

		socket.on("ping", (data: unknown) => {
			socket.emit("pong", {
				event: "pong",
				message: "Pong! Server is alive",
				timestamp: new Date().toISOString(),
				originalData: data,
				userId,
			});
		});

		socket.on("disconnect", (reason) => {
			logger.info(`User ${userId} disconnected: ${reason} (${socket.id})`);
			markOfflineIfLastSocket(io, userId)
				.then((offline) => {
					if (offline) {
						socket.broadcast.emit("userStatusUpdate", {
							userId,
							status: "offline",
							last_seen: new Date().toISOString(),
						});
					}
				})
				.catch((err) => logger.error({ err, userId }, "Failed to mark user offline"));
		});
	});
}
