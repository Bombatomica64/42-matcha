import process from "node:process";

/** Shape of one entry of RTCConfiguration.iceServers, as the browser expects it. */
export interface IceServer {
	urls: string | string[];
	username?: string;
	credential?: string;
}

export const DEFAULT_ICE_SERVERS: IceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];

const ICE_URL = /^(stun|stuns|turn|turns):[^\s]{1,250}$/;

function isIceUrl(value: unknown): value is string {
	return typeof value === "string" && ICE_URL.test(value);
}

function parseEntry(raw: unknown): IceServer | null {
	if (!raw || typeof raw !== "object") return null;
	const entry = raw as Record<string, unknown>;
	const { urls, username, credential } = entry;
	const validUrls =
		isIceUrl(urls) || (Array.isArray(urls) && urls.length > 0 && urls.every(isIceUrl));
	if (!validUrls) return null;
	if (username !== undefined && typeof username !== "string") return null;
	if (credential !== undefined && typeof credential !== "string") return null;
	const server: IceServer = { urls: urls as string | string[] };
	if (username !== undefined) server.username = username as string;
	if (credential !== undefined) server.credential = credential as string;
	return server;
}

/**
 * Parse `ICE_SERVERS` (a JSON array of RTCIceServer objects). Anything missing or malformed
 * falls back to Google's public STUN server, so calls work on most networks without config.
 */
export function parseIceServers(raw: string | undefined): IceServer[] {
	if (!raw || raw.trim() === "") return DEFAULT_ICE_SERVERS;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_ICE_SERVERS;
		const servers = parsed.map(parseEntry);
		if (servers.some((s) => s === null)) return DEFAULT_ICE_SERVERS;
		return servers as IceServer[];
	} catch {
		return DEFAULT_ICE_SERVERS;
	}
}

export function getIceServers(): IceServer[] {
	return parseIceServers(process.env.ICE_SERVERS);
}
