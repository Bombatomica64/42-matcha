import { randomBytes } from "node:crypto";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { ports, REPO_DIR, urls } from "./support/env.ts";

const CI = !!process.env.CI;
const secret = () => randomBytes(32).toString("hex");
/** Milliseconds between browser actions, so a person can follow a headed run (test:visual). */
const slowMo = Number(process.env.E2E_SLOW_MO) || 0;

/** Fake camera and microphone, granted without a prompt (calls bonus). */
const chromiumArgs = [
	"--use-fake-ui-for-media-stream",
	"--use-fake-device-for-media-stream",
	// Plain host ICE candidates: two pages of one machine connect without mDNS or STUN.
	"--disable-features=WebRtcHideLocalIpsWithMdns",
];
const firefoxUserPrefs = {
	"media.navigator.streams.fake": true,
	"media.navigator.permission.disabled": true,
	"media.peerconnection.ice.obfuscate_host_addresses": false,
	// Tests open pages with a stored session and no click first, which Firefox reads as a bounce
	// tracker and reports on the console ("localhost has been classified as a bounce tracker").
	"privacy.bounceTrackingProtection.mode": 0,
};

export default defineConfig({
	testDir: "./tests",
	globalSetup: "./support/global-setup.ts",
	fullyParallel: true,
	forbidOnly: CI,
	retries: 0,
	workers: Number(process.env.E2E_WORKERS) || (CI ? 2 : 4),
	timeout: slowMo ? 240_000 : 60_000,
	expect: { timeout: 10_000 },
	reporter: [["list"], ["html", { open: "never" }]],
	use: {
		baseURL: urls.web,
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
	},
	projects: [
		{
			name: "chromium",
			use: { ...devices["Desktop Chrome"], launchOptions: { args: chromiumArgs, slowMo } },
		},
		{
			name: "firefox",
			use: { ...devices["Desktop Firefox"], launchOptions: { firefoxUserPrefs, slowMo } },
		},
		{
			name: "mobile",
			use: {
				...devices["Desktop Chrome"],
				viewport: { width: 360, height: 740 },
				deviceScaleFactor: 2,
				isMobile: true,
				hasTouch: true,
				launchOptions: { args: chromiumArgs, slowMo },
			},
		},
	],
	webServer: [
		{
			// Postgres, Redis and Mailpit; Mailpit starts after the other two are healthy.
			name: "stack",
			command: "node scripts/stack.ts",
			url: `${urls.mailpit}/livez`,
			reuseExistingServer: !CI,
			timeout: 300_000,
			gracefulShutdown: { signal: "SIGTERM", timeout: 60_000 },
			stdout: "pipe",
		},
		{
			name: "api",
			command: "npm run dev",
			cwd: path.join(REPO_DIR, "Back-End"),
			url: `${urls.api}/health`,
			reuseExistingServer: !CI,
			timeout: 120_000,
			gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
			env: {
				NODE_ENV: "development",
				HOST: "localhost",
				PORT: String(ports.api),
				API_URL: urls.api,
				CORS_ORIGIN: urls.web,
				DATABASE_URL: `postgres://matcha:matcha@localhost:${ports.db}/matcha_e2e`,
				REDIS_URL: `redis://localhost:${ports.redis}`,
				JWT_SECRET: secret(),
				SESSION_SECRET: secret(),
				EMAIL_HOST: "localhost",
				EMAIL_PORT: String(ports.smtp),
				EMAIL_USER: "e2e",
				EMAIL_API_PSW: "e2e",
				EMAIL_FROM: "Matcha <noreply@matcha.test>",
				GEOIP_LOOKUP: "false",
				RATE_LIMIT_MAX: "100000",
				AUTH_RATE_LIMIT_MAX: "100000",
				ICE_SERVERS: "",
				// Explicitly empty, so a developer's Back-End/.env cannot switch OAuth on here.
				GOOGLE_CLIENT_ID: "",
				GOOGLE_CLIENT_SECRET: "",
				FORTYTWO_CLIENT_ID: "",
				FORTYTWO_CLIENT_SECRET: "",
				FORTYTWO_CALLBACK_URL: "",
				UNIVERSITY_SAML_ENTRY_POINT: "",
				UNIVERSITY_SAML_CERT: "",
			},
		},
		{
			name: "web",
			command: `npx ng serve --configuration=e2e --host localhost --port ${ports.web} --define 'MATCHA_API_URL="${urls.api}"'`,
			cwd: path.join(REPO_DIR, "Front-End"),
			url: `${urls.web}/login`,
			reuseExistingServer: !CI,
			timeout: 240_000,
		},
	],
});
