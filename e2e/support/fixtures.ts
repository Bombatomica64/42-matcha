/**
 * The suite's `test`: every browser context is watched by the console guard and has the map
 * tiles stubbed; `api`/`mail` set up state; `session(user)` opens a signed-in page in a fresh
 * context (one per user, so two users can talk to each other in one test).
 */
import {
	type Browser,
	type BrowserContext,
	test as base,
	expect,
	type Page,
} from "@playwright/test";
import { Api, type NewUserOptions, type TestUser } from "./api.ts";
import { urls } from "./env.ts";
import { png } from "./images.ts";
import { Mailpit } from "./mailpit.ts";

interface Allowed {
	pattern: RegExp;
	reason: string;
}

/** The only messages accepted in every test. Keep this list tiny and say why for each. */
const ALWAYS_ALLOWED: readonly Allowed[] = [
	{
		// Firefox only: Leaflet 1.9 copies every property of a MouseEvent when it simulates a
		// click on the map, which touches these deprecated Mozilla-only fields. Third-party code,
		// no user impact.
		pattern: /MouseEvent\.moz(Pressure|InputSource) is deprecated/,
		reason: "Leaflet 1.9 reads deprecated MouseEvent fields in Firefox",
	},
];

/**
 * Fails the test on any console error or warning and any uncaught page error, in every context
 * the test opens (subject: no errors, warnings or notices on the client side).
 */
export class ConsoleGuard {
	private readonly problems: string[] = [];
	private readonly allowed: Allowed[] = [...ALWAYS_ALLOWED];

	watch(context: BrowserContext): void {
		context.on("console", (msg) => {
			const type = msg.type();
			if (type !== "error" && type !== "warning") return;
			const where = msg.location().url
				? ` (${msg.location().url}:${msg.location().lineNumber})`
				: "";
			this.record(`console.${type}: ${msg.text()}${where}`);
		});
		context.on("weberror", (error) => this.record(`uncaught: ${error.error().message}`));
	}

	/**
	 * Accept one expected message in this test, e.g. the browser's own "Failed to load resource:
	 * ... 401" line when the test submits wrong credentials on purpose. Give the reason.
	 */
	allow(pattern: RegExp, reason: string): void {
		this.allowed.push({ pattern, reason });
	}

	private record(text: string): void {
		if (this.allowed.some((a) => a.pattern.test(text))) return;
		this.problems.push(text);
	}

	assertClean(): void {
		expect(this.problems, "browser console errors, warnings or uncaught errors").toEqual([]);
	}
}

/** The browser logs every 4xx response of a fetch; tests that expect one allow exactly it. */
export const httpError = (status: number): RegExp =>
	new RegExp(`Failed to load resource: the server responded with a status of ${status}`);

const TILE = png(256, 256, [232, 236, 240]);

/** OpenStreetMap tiles are external: serve a blank tile so maps work offline and fast. */
async function stubTiles(context: BrowserContext): Promise<void> {
	await context.route(/tile\.openstreetmap\.org\//, (route) =>
		route.fulfill({ status: 200, contentType: "image/png", body: TILE }),
	);
}

/**
 * page.goto, then wait until Angular has hydrated the server-rendered page (it removes the
 * `ngh` markers when done). Typing into an input before that is lost when hydration binds the
 * form, and a link clicked before it does a full page load.
 */
export async function visit(page: Page, path: string): Promise<void> {
	await page.goto(path);
	await page.waitForFunction(
		() => document.querySelector("app-root") !== null && document.querySelector("[ngh]") === null,
	);
}

export function storageStateFor(user: TestUser) {
	return {
		cookies: [],
		origins: [{ origin: urls.web, localStorage: [{ name: "access_token", value: user.token }] }],
	};
}

interface Fixtures {
	consoleGuard: ConsoleGuard;
	mail: Mailpit;
	api: Api;
	/** A fresh verified user with a profile picture. */
	user: TestUser;
	/** `page`, signed in as `user`. */
	loggedInPage: Page;
	/** Opens a new context signed in as `user` (or signed out with null) and returns its page. */
	session: (user: TestUser | null) => Promise<Page>;
	/** Shorthand for api.createUser. */
	newUser: (options?: NewUserOptions) => Promise<TestUser>;
}

async function openContext(
	browser: Browser,
	guard: ConsoleGuard,
	user: TestUser | null,
): Promise<BrowserContext> {
	const context = await browser.newContext(user ? { storageState: storageStateFor(user) } : {});
	guard.watch(context);
	await stubTiles(context);
	return context;
}

export const test = base.extend<Fixtures>({
	consoleGuard: [
		async ({ context }, use) => {
			const guard = new ConsoleGuard();
			guard.watch(context);
			await stubTiles(context);
			await use(guard);
			guard.assertClean();
		},
		{ auto: true },
	],

	// biome-ignore lint/correctness/noEmptyPattern: Playwright fixtures need the destructuring.
	mail: async ({}, use) => {
		await use(new Mailpit());
	},

	api: async ({ mail }, use) => {
		const api = await Api.create(mail);
		await use(api);
		await api.dispose();
	},

	newUser: async ({ api }, use) => {
		await use((options) => api.createUser(options));
	},

	user: async ({ api }, use) => {
		await use(await api.createUser({ photo: true }));
	},

	loggedInPage: async ({ page, user }, use) => {
		await visit(page, "/login");
		await page.evaluate((token) => localStorage.setItem("access_token", token), user.token);
		await use(page);
	},

	session: async ({ browser, consoleGuard }, use) => {
		const contexts: BrowserContext[] = [];
		await use(async (user) => {
			const context = await openContext(browser, consoleGuard, user);
			contexts.push(context);
			return context.newPage();
		});
		for (const context of contexts) await context.close();
	},
});

export { expect };
