import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { onShutdown } from "../utils/shutdown";

let io: Server | null = null;

export function initSocket(httpServer: HttpServer): Server {
	io = new Server(httpServer, {
		// Enable webtransport with fallbacks
		transports: ["websocket", "polling"],

		allowUpgrades: true,
		cors: {
			origin: [
				"https://matcha.bombatomica64.dev",
				"http://localhost:4200",
				"http://172.18.0.3:4200", // Docker network address
				process.env.CORS_ORIGIN || "http://localhost:3000",
			],
			methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
			credentials: true, // Required for HTTP-only cookies
			allowedHeaders: ["Content-Type", "Authorization", "x-new-access-token"],
		},
		// Add connection settings for better stability
		pingTimeout: 60000,
		pingInterval: 25000,
		connectTimeout: 45000,
	});
	const created = io;
	onShutdown("socket.io", () => new Promise<void>((resolve) => created.close(() => resolve())));
	return io;
}

export function getIO(): Server {
	if (!io) {
		throw new Error("Socket.IO not initialized. Call initSocket(httpServer) first.");
	}
	return io;
}
