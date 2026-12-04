/** IP geolocation fallback and the ICE server configuration: pure functions plus a fake fetch. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "../../src/config/env";
import { fallbackLocation, isPrivateIp, locateIp } from "../../src/utils/geoip";
import { DEFAULT_ICE_SERVERS, getIceServers, parseIceServers } from "../../src/utils/ice-servers";

describe("isPrivateIp", () => {
	it.each([
		undefined,
		"",
		"10.1.2.3",
		"127.0.0.1",
		"0.0.0.0",
		"169.254.1.1",
		"172.16.0.1",
		"172.31.255.255",
		"192.168.1.10",
		"100.64.0.1",
		"::ffff:192.168.0.1",
		"::1",
		"::",
		"fd12::1",
		"fc00::1",
		"fe80::1",
		"not-an-ip",
	])("treats %s as saying nothing about the user's position", (ip) => {
		expect(isPrivateIp(ip)).toBe(true);
	});

	it.each([
		"8.8.8.8",
		"172.32.0.1",
		"100.128.0.1",
		"151.5.1.1",
		"2001:4860:4860::8888",
		"::ffff:8.8.4.4",
	])("treats %s as public", (ip) => {
		expect(isPrivateIp(ip)).toBe(false);
	});
});

describe("locateIp", () => {
	// `env` is typed read-only; the tests switch the lookup on and off.
	const settings = env as { GEOIP_LOOKUP: boolean };
	const enabled = settings.GEOIP_LOOKUP;

	afterEach(() => {
		settings.GEOIP_LOOKUP = enabled;
		vi.unstubAllGlobals();
	});

	const reply = (body: unknown, ok = true) =>
		vi.fn(async () => ({ ok, json: async () => body }) as Response);

	it("answers the fallback without asking anyone when the lookup is off or the IP is private", async () => {
		const fetch = reply({ status: "success", lat: 1, lon: 2 });
		vi.stubGlobal("fetch", fetch);
		settings.GEOIP_LOOKUP = false;
		expect(await locateIp("8.8.8.8")).toEqual(fallbackLocation());
		settings.GEOIP_LOOKUP = true;
		expect(await locateIp("192.168.1.1")).toEqual(fallbackLocation());
		expect(await locateIp(undefined)).toEqual(fallbackLocation());
		expect(fetch).not.toHaveBeenCalled();
	});

	it("returns the looked-up position, asking with the plain IPv4 address", async () => {
		settings.GEOIP_LOOKUP = true;
		const fetch = reply({ status: "success", lat: 45.46, lon: 9.19 });
		vi.stubGlobal("fetch", fetch);
		expect(await locateIp("::ffff:151.5.1.1")).toEqual({ latitude: 45.46, longitude: 9.19 });
		expect(fetch).toHaveBeenCalledWith(
			expect.stringContaining("/json/151.5.1.1?"),
			expect.anything(),
		);
	});

	it.each([
		["an HTTP error", reply({}, false)],
		["a failed lookup", reply({ status: "fail" })],
		["a non-object body", reply("nope")],
		["coordinates out of range", reply({ status: "success", lat: 123, lon: 9 })],
		["missing coordinates", reply({ status: "success", lat: 45 })],
		[
			"a network error",
			vi.fn(async () => {
				throw new Error("timeout");
			}),
		],
	])("falls back on %s", async (_case, fetch) => {
		settings.GEOIP_LOOKUP = true;
		vi.stubGlobal("fetch", fetch);
		expect(await locateIp("8.8.8.8")).toEqual(fallbackLocation());
	});
});

describe("ICE servers", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("uses public STUN when nothing valid is configured", () => {
		for (const raw of [
			undefined,
			"",
			"  ",
			"not json",
			"{}",
			"[]",
			'[{"urls":"http://x"}]',
			"[null]",
		]) {
			expect(parseIceServers(raw)).toEqual(DEFAULT_ICE_SERVERS);
		}
		expect(parseIceServers('[{"urls":"turn:t.example.com","username":7}]')).toEqual(
			DEFAULT_ICE_SERVERS,
		);
		expect(parseIceServers('[{"urls":"turn:t.example.com","credential":7}]')).toEqual(
			DEFAULT_ICE_SERVERS,
		);
		expect(parseIceServers('[{"urls":[]}]')).toEqual(DEFAULT_ICE_SERVERS);
		// One bad entry discards the whole list rather than half-configuring the browser.
		expect(parseIceServers('[{"urls":"stun:a.example.com"},{"urls":"ftp:b"}]')).toEqual(
			DEFAULT_ICE_SERVERS,
		);
	});

	it("passes valid STUN and TURN entries through, credentials included", () => {
		const servers = [
			{ urls: "stun:stun.example.com:3478" },
			{
				urls: ["turn:turn.example.com:3478", "turns:turn.example.com:5349"],
				username: "u",
				credential: "p",
			},
		];
		expect(parseIceServers(JSON.stringify(servers))).toEqual(servers);
	});

	it("reads ICE_SERVERS from the environment", () => {
		vi.stubEnv("ICE_SERVERS", '[{"urls":"stun:from-env.example.com"}]');
		expect(getIceServers()).toEqual([{ urls: "stun:from-env.example.com" }]);
	});
});
