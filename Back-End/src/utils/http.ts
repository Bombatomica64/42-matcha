/**
 * Small typed helpers for controllers: one error shape, and parsing of untrusted query/body input
 * into typed values. A parse failure throws HttpError(400), which the error handler in server.ts
 * turns into `{ error: CODE, message }`.
 */
import type { Response } from "express";

export interface ApiError {
	error: string;
	message: string;
	code: string;
	details?: Record<string, unknown>;
}

export class HttpError extends Error {
	constructor(
		public readonly status: number,
		public readonly code: string,
		message: string,
		public readonly details?: Record<string, unknown>,
	) {
		super(message);
		this.name = "HttpError";
	}
}

export const badRequest = (message: string, code = "VALIDATION_ERROR") =>
	new HttpError(400, code, message);
export const notFound = (message = "Not found", code = "NOT_FOUND") =>
	new HttpError(404, code, message);
export const forbidden = (message: string, code = "FORBIDDEN") => new HttpError(403, code, message);
export const unauthorized = (message = "Authentication required", code = "AUTH_REQUIRED") =>
	new HttpError(401, code, message);

export function errorBody(
	code: string,
	message: string,
	details?: Record<string, unknown>,
): ApiError {
	return { error: code, message, code, ...(details && { details }) };
}

export function sendError(
	res: Response,
	status: number,
	code: string,
	message: string,
	details?: Record<string, unknown>,
): void {
	res.status(status).json(errorBody(code, message, details));
}

/** The authenticated caller's id (set by jwtMiddleware), or a 401. */
export function requireUserId(res: Response): string {
	const id = res.locals.user?.id;
	if (!id) throw unauthorized();
	return id;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
	return typeof value === "string" && UUID_RE.test(value);
}

/** A path/body id that must be a UUID; anything else is a 404 (it cannot exist). */
export function parseUuidParam(value: unknown, what = "Resource"): string {
	if (!isUuid(value)) throw notFound(`${what} not found`);
	return value;
}

type QueryValue = unknown;

/** A single string value: arrays (`?a=1&a=2`) and nested objects are rejected. */
function single(name: string, value: QueryValue): string | undefined {
	if (value === undefined || value === "") return undefined;
	if (typeof value !== "string") throw badRequest(`'${name}' must be a single value`);
	return value;
}

export function optionalString(
	name: string,
	value: QueryValue,
	opts: { maxLength?: number } = {},
): string | undefined {
	const raw = single(name, value);
	if (raw === undefined) return undefined;
	if (opts.maxLength !== undefined && raw.length > opts.maxLength) {
		throw badRequest(`'${name}' must be at most ${opts.maxLength} characters`);
	}
	return raw;
}

export function optionalNumber(
	name: string,
	value: QueryValue,
	opts: { min?: number; max?: number; integer?: boolean } = {},
): number | undefined {
	const raw = single(name, value);
	if (raw === undefined) return undefined;
	const parsed = Number(raw);
	if (!Number.isFinite(parsed) || (opts.integer && !Number.isInteger(parsed))) {
		throw badRequest(`'${name}' must be ${opts.integer ? "an integer" : "a number"}`);
	}
	if (opts.min !== undefined && parsed < opts.min) {
		throw badRequest(`'${name}' must be >= ${opts.min}`);
	}
	if (opts.max !== undefined && parsed > opts.max) {
		throw badRequest(`'${name}' must be <= ${opts.max}`);
	}
	return parsed;
}

export function optionalInt(
	name: string,
	value: QueryValue,
	opts: { min?: number; max?: number } = {},
): number | undefined {
	return optionalNumber(name, value, { ...opts, integer: true });
}

export function optionalEnum<const T extends string>(
	name: string,
	value: QueryValue,
	allowed: readonly T[],
): T | undefined {
	const raw = single(name, value);
	if (raw === undefined) return undefined;
	const match = allowed.find((candidate) => candidate === raw);
	if (match === undefined) {
		throw badRequest(`'${name}' must be one of: ${allowed.join(", ")}`);
	}
	return match;
}

/** Comma-separated list (`?tags=a,b`), trimmed, empty items dropped. */
export function optionalList(name: string, value: QueryValue): string[] | undefined {
	const raw = single(name, value);
	if (raw === undefined) return undefined;
	const items = raw
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);
	return items.length > 0 ? items : undefined;
}

export interface PageQuery {
	page: number;
	limit: number;
}

export function parsePageQuery(query: Record<string, QueryValue>, defaultLimit = 20): PageQuery {
	return {
		page: optionalInt("page", query.page, { min: 1, max: 100000 }) ?? 1,
		limit: optionalInt("limit", query.limit, { min: 1, max: 100 }) ?? defaultLimit,
	};
}

/** A JSON body as a plain object, or a 400. */
export function bodyObject(body: unknown): Record<string, unknown> {
	if (typeof body !== "object" || body === null || Array.isArray(body)) {
		throw badRequest("Request body must be a JSON object");
	}
	return body as Record<string, unknown>;
}
