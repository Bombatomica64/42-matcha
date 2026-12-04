import { createServer } from "node:http";
import path from "node:path";
import process from "node:process";
import { env } from "@config/env";
import type { SelfUser } from "@mappers/user.mapper";
import { jwtMiddleware } from "@middleware/jwt.middleware";
import { InvalidColumnError } from "@orm/base-repository";
import authRoutes from "@routes/auth.routes";
import callRoutes from "@routes/call.routes";
import chatRoutes from "@routes/chat.routes";
import dateProposalRoutes from "@routes/date-proposal.routes";
import hashtagRoutes from "@routes/hashtag.routes";
import notificationRoutes from "@routes/notification.routes";
import oauthRoutes from "@routes/oauth.routes";
import photoRoutes from "@routes/photo.routes";
import userRoutes from "@routes/user.routes";
import usersMapRoutes from "@routes/users-map.routes";
import { errorBody, HttpError } from "@utils/http";
import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import session from "express-session";
import helmet from "helmet";
import multer from "multer";
import pino, { stdTimeFunctions } from "pino";
import pinoHttp from "pino-http";
import swaggerJSDoc from "swagger-jsdoc";
import swaggerUi from "swagger-ui-express";
import passport from "./auth/passport.config";
import { pool } from "./database";

const logger = pino({
	name: "matcha-server",
	...(env.NODE_ENV === "test"
		? { level: "silent" } // Silent logger for tests to avoid pino-pretty issues
		: {
				// Add caller information for debugging
				base: {
					pid: false, // Remove process ID for cleaner output
				},
				timestamp: stdTimeFunctions.isoTime,
				transport: {
					target: "pino-pretty",
					options: {
						colorize: true,
						translateTime: "SYS:yyyy-mm-dd HH:MM:ss",
						ignore: "hostname,pid", // Remove hostname and pid for cleaner output
						// Show caller info when available
						include: "level,time,caller,msg",
					},
				},
			}),
});

const app: Express = express();
// Create the HTTP server here to avoid circular init with sockets
const server = createServer(app);

declare module "express-serve-static-core" {
	interface Locals {
		user?: SelfUser;
	}
}

// Requests arrive through private-network proxies (cloudflared, then Traefik). Trusting private
// addresses only, req.ip is the first public address in X-Forwarded-For: the visitor's.
app.set("trust proxy", "loopback, uniquelocal");

// Middlewares
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// HTTP request/response logging (skip in tests to avoid noise)
if (env.NODE_ENV !== "test") {
	app.use(
		pinoHttp({
			logger,
			// Don't log health checks and static assets
			autoLogging: {
				ignore: (req) =>
					req.url === "/health" ||
					req.url?.startsWith("/uploads") ||
					req.url?.startsWith("/api-docs"),
			},
		}),
	);
}

app.use(
	cors({
		origin: env.CORS_ORIGIN,
		credentials: true,
	}),
);
app.use(helmet());

// Minimal session setup required for some passport strategies (even if we use session: false on routes)
app.use(
	session({
		secret: env.SESSION_SECRET,
		resave: false,
		saveUninitialized: false,
		cookie: { secure: env.NODE_ENV === "production", sameSite: "lax" },
	}),
);
app.use(passport.initialize());

// Rate limiters
const globalLimiter = rateLimit({
	windowMs: 15 * 60 * 1000, // 15 minutes
	limit: env.RATE_LIMIT_MAX, // max requests per IP per window (default 6000)
	standardHeaders: true, // add RateLimit headers
	legacyHeaders: false,
	validate: true,
	message: { error: "TOO_MANY_REQUESTS", message: "Too many requests, please try again later." },
	skip: (req) =>
		req.method === "OPTIONS" ||
		req.path === "/health" ||
		req.path.startsWith("/api-docs") ||
		req.path.startsWith("/uploads"),
});

const authLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	limit: env.AUTH_RATE_LIMIT_MAX, // stricter limit for auth endpoints (default 600)
	standardHeaders: true,
	legacyHeaders: false,
	validate: true,
	message: {
		error: "TOO_MANY_REQUESTS",
		message: "Too many auth attempts, please try again later.",
	},
});

// Apply global limiter before route handling
app.use(globalLimiter);

if (env.NODE_ENV !== "test") {
	pool.connect((err, _client, release) => {
		if (err) {
			logger.error(`Database connection failed: ${err}`);
			process.exit(1); // Exit if DB is not connected in non-test envs
		} else {
			logger.info("Database connected successfully");
			pool.query("SELECT COUNT(*) FROM users", (err, result) => {
				if (err) {
					logger.error(`Error fetching user count: ${err}`);
				} else {
					logger.info(`Total users in database: ${result.rows[0].count}`);
					if (parseInt(result.rows[0].count, 10) === 0) {
						logger.warn("No users found in database. Auto-seeding 500 users...");
						import("@utils/seeder")
							.then(({ seedUsers }) => {
								seedUsers(500)
									.then((result) => {
										logger.info(`✅ Auto-seeding completed: ${result.usersCreated} users created`);
									})
									.catch((error) => {
										logger.error("❌ Auto-seeding failed:", error);
									});
							})
							.catch(logger.error);
					}
				}
			});
			release(); // Release the client back to the pool
		}
	});
} else {
	logger.info("Test environment detected: skipping DB connect check and auto-seeding");
}

// Swagger Configuration
const swaggerOptions = {
	definition: {
		openapi: "3.0.0",
		info: {
			title: "Matcha Dating App API",
			version: "1.0.0",
			description: "A comprehensive dating app API with location-based matching",
		},
		servers: [
			{
				url: env.API_URL,
				description: "Development server",
			},
		],
		components: {
			securitySchemes: {
				bearerAuth: {
					type: "http",
					scheme: "bearer",
					bearerFormat: "JWT",
				},
			},
		},
	},
	apis: ["./src/routes/*.js", "./src/controllers/*.js"], // Path to the API files
};

const swaggerSpec = swaggerJSDoc(swaggerOptions);

// Swagger UI
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

//HEALTH
app.get("/health", (_req, res) => {
	res.json({
		status: "ok",
		timestamp: new Date(),
	});
});

// Root endpoint
app.get("/", (_req, res) => {
	res.json({
		message: "Welcome to Matcha Dating App API",
		documentation: "/api-docs",
		version: "1.0.0",
	});
});

// Uploaded photos are public on purpose: <img> tags cannot send a Bearer header. File names are
// 128-bit random, so they cannot be enumerated. nosniff stops a browser from treating a file as
// anything but its declared image type; CORP cross-origin lets the frontend (another origin)
// display them, which helmet's default same-origin would block.
app.use(
	"/uploads",
	express.static(path.join(process.cwd(), "uploads"), {
		dotfiles: "deny",
		index: false,
		fallthrough: false,
		setHeaders: (res) => {
			res.setHeader("X-Content-Type-Options", "nosniff");
			res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
			res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
		},
	}),
);
app.use("/auth", oauthRoutes()); // public OAuth/SSO routes (bonus), before the JWT gate
app.use(jwtMiddleware);

// API Routes
app.use("/auth", authLimiter, authRoutes());
app.use("/users/map", usersMapRoutes());
app.use("/users", userRoutes());
app.use("/photos", photoRoutes());
app.use("/hashtags", hashtagRoutes());
app.use("/chat", chatRoutes());
app.use("/notifications", notificationRoutes());
app.use("/dates", dateProposalRoutes());
app.use("/calls", callRoutes());

// Unknown routes and every error end here as `{ error: CODE, message }`.
app.use((_req: Request, res: Response) => {
	res.status(404).json(errorBody("NOT_FOUND", "Route not found"));
});

function errorStatus(err: unknown): number {
	if (
		typeof err === "object" &&
		err !== null &&
		"status" in err &&
		typeof err.status === "number"
	) {
		return err.status;
	}
	return 500;
}

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
	if (res.headersSent) return next(err);
	if (err instanceof HttpError) {
		res.status(err.status).json(errorBody(err.code, err.message, err.details));
		return;
	}
	if (err instanceof multer.MulterError) {
		const tooLarge = err.code === "LIMIT_FILE_SIZE";
		const code = tooLarge ? "FILE_TOO_LARGE" : "INVALID_UPLOAD";
		res
			.status(400)
			.json(errorBody(code, tooLarge ? "Photos must be 5 MB or smaller" : err.message));
		return;
	}
	if (err instanceof InvalidColumnError) {
		res.status(400).json(errorBody("VALIDATION_ERROR", "Unknown field"));
		return;
	}
	const status = errorStatus(err);
	if (status < 500) {
		// e.g. body-parser: malformed JSON (400) or a body that is too large (413)
		res.status(status).json(errorBody("BAD_REQUEST", "Malformed request"));
		return;
	}
	logger.error({ err, path: req.path }, "Unhandled error");
	res.status(500).json(errorBody("SERVER_ERROR", "Internal server error"));
});

export { app, logger, server };
