/**
 * Approximate position from an IP address, for users who never set a location (the subject's
 * "even without consent" fallback). Uses the free ip-api.com endpoint with a short timeout.
 * Private, loopback and unknown addresses, a disabled lookup (GEOIP_LOOKUP=false, the default in
 * tests) and any failure all resolve to the configured fallback point, so the result is always
 * a position and never an error.
 */
import { isIP } from "node:net";
import { env } from "@config/env";
import type { LatLng } from "@models/user.entity";

export const GEOIP_TIMEOUT_MS = 1500;

export const fallbackLocation = (): LatLng => ({
	latitude: env.FALLBACK_LOCATION_LAT,
	longitude: env.FALLBACK_LOCATION_LNG,
});

/** Strip an IPv4-mapped IPv6 prefix ("::ffff:1.2.3.4"). */
function normalize(ip: string): string {
	return ip.startsWith("::ffff:") ? ip.slice("::ffff:".length) : ip;
}

/** Addresses that say nothing about where the user is. */
export function isPrivateIp(raw: string | undefined): boolean {
	if (!raw) return true;
	const ip = normalize(raw.trim());
	const version = isIP(ip);
	if (version === 4) {
		const [a, b] = ip.split(".").map(Number);
		return (
			a === 10 ||
			a === 127 ||
			a === 0 ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			(a === 100 && b >= 64 && b <= 127)
		);
	}
	if (version === 6) {
		const lower = ip.toLowerCase();
		return (
			lower === "::1" ||
			lower === "::" ||
			lower.startsWith("fc") ||
			lower.startsWith("fd") ||
			lower.startsWith("fe80")
		);
	}
	return true;
}

function isLatLng(lat: unknown, lon: unknown): lat is number {
	return (
		typeof lat === "number" &&
		typeof lon === "number" &&
		Math.abs(lat) <= 90 &&
		Math.abs(lon) <= 180
	);
}

async function lookup(ip: string): Promise<LatLng | null> {
	const response = await fetch(
		`http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,lat,lon`,
		{
			signal: AbortSignal.timeout(GEOIP_TIMEOUT_MS),
		},
	);
	if (!response.ok) return null;
	const body: unknown = await response.json();
	if (typeof body !== "object" || body === null) return null;
	const fields = new Map(Object.entries(body));
	const lat = fields.get("lat");
	const lon = fields.get("lon");
	if (fields.get("status") !== "success" || !isLatLng(lat, lon) || typeof lon !== "number") {
		return null;
	}
	return { latitude: lat, longitude: lon };
}

/** Where `ip` probably is; the fallback point when that cannot be known. Never throws. */
export async function locateIp(ip: string | undefined): Promise<LatLng> {
	if (!env.GEOIP_LOOKUP || !ip || isPrivateIp(ip)) return fallbackLocation();
	try {
		return (await lookup(normalize(ip))) ?? fallbackLocation();
	} catch {
		return fallbackLocation();
	}
}
