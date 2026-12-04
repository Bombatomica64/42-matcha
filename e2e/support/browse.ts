/** Reads what Discover and Search received, to check order and filters against the cards. */
import type { Locator, Page } from "@playwright/test";
import type { Paginated, PublicUserSummary } from "./api.ts";
import { expect, visit } from "./fixtures.ts";

export interface BrowseResult {
	query: URLSearchParams;
	users: PublicUserSummary[];
	total: number;
}

/** Runs `action` and returns the GET /users/{discover|search} response it triggers. */
export async function browseResponse(
	page: Page,
	endpoint: "discover" | "search",
	action: () => Promise<unknown>,
): Promise<BrowseResult> {
	const [response] = await Promise.all([
		page.waitForResponse(
			(r) => r.request().method() === "GET" && new URL(r.url()).pathname === `/users/${endpoint}`,
		),
		action(),
	]);
	const body = (await response.json()) as Paginated<PublicUserSummary>;
	return {
		query: new URL(response.url()).searchParams,
		users: body.data,
		total: body.meta.total_items,
	};
}

/** Opens Discover's "Sort and filter" sheet, where sorting, filters and swipe/grid live. */
export async function openTuning(page: Page): Promise<Locator> {
	await page.getByRole("button", { name: /^Sort and filter/ }).click();
	const sheet = page.getByRole("dialog", { name: "Sort and filter" });
	await expect(sheet).toBeVisible();
	return sheet;
}

export async function closeTuning(page: Page): Promise<void> {
	const sheet = page.getByRole("dialog", { name: "Sort and filter" });
	await sheet.getByRole("button", { name: "Close" }).click();
	await expect(sheet).toBeHidden();
}

/** Opens Discover (a swipe deck by default), switches to the grid and returns what it loaded. */
export async function discoverGrid(page: Page): Promise<BrowseResult> {
	// Let the deck's own first load land, or it could be taken for the grid's.
	await browseResponse(page, "discover", () => visit(page, "/discover"));
	const sheet = await openTuning(page);
	const grid = sheet.getByRole("button", { name: "Grid" });
	const result = await browseResponse(page, "discover", () => grid.click());
	await expect(grid).toHaveAttribute("aria-pressed", "true");
	await closeTuning(page);
	return result;
}

export function isSorted(values: number[], direction: "asc" | "desc"): boolean {
	return values.every(
		(v, i) => i === 0 || (direction === "asc" ? values[i - 1] <= v : values[i - 1] >= v),
	);
}

/** A profile card's heading: the first name, then the age ("Anna 31"; punctuation may vary). */
export function cardTitle(user: Pick<PublicUserSummary, "first_name" | "age">): RegExp {
	return new RegExp(`^${user.first_name}\\W+${user.age}$`);
}
