/** IV.3 Browsing and IV.4 Research, against the 500 seeded profiles (read-only). */
import { randomLetters } from "../support/api.ts";
import {
	browseResponse,
	cardTitle,
	closeTuning,
	discoverGrid,
	isSorted,
	openTuning,
} from "../support/browse.ts";
import { expect, test, visit } from "../support/fixtures.ts";

test.describe("discover", () => {
	test("the swipe deck passes, undoes a pass, and likes; a like back opens the match dialog", async ({
		api,
		newUser,
		session,
	}) => {
		// A tag nobody else has, so the filtered deck holds exactly these two people.
		const tag = `deck_${randomLetters(8)}`;
		const me = await newUser({ photo: true, tags: [tag] });
		const stranger = await newUser({ photo: true, tags: [tag] });
		const fan = await newUser({ photo: true, tags: [tag] });
		await api.like(fan, me);

		const page = await session(me);
		await visit(page, "/discover");
		// Discover shows people only; sorting, filters and the view switch wait behind one button.
		await expect(page.getByLabel("Sort by")).toBeHidden();
		const sheet = await openTuning(page);
		await expect(sheet.getByRole("button", { name: "Swipe" })).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		await page.getByLabel("Interests").fill(`#${tag}`);
		const deckOrder = await browseResponse(page, "discover", () =>
			page.getByRole("button", { name: "Apply filters" }).click(),
		);
		expect(deckOrder.users.map((u) => u.id).sort()).toEqual([stranger.id, fan.id].sort());
		await expect(sheet).toBeHidden();
		await expect(
			page.getByRole("button", { name: "Sort and filter (filters on)" }),
		).toBeVisible();
		const [first, second] = deckOrder.users;
		const deck = page.getByRole("group", { name: /Suggested profile/ });
		const onTop = (u: { first_name: string }) =>
			new RegExp(`^Suggested profile: ${u.first_name}\\.`);
		await expect(deck).toHaveAccessibleName(onTop(first));

		const decision = (method: string, action: "pass" | "like", id: string) =>
			page.waitForResponse(
				(r) =>
					r.request().method() === method && new URL(r.url()).pathname === `/users/${id}/${action}`,
			);
		const passed = decision("POST", "pass", first.id);
		await page.getByRole("button", { name: `Pass on ${first.first_name}` }).click();
		expect((await passed).ok()).toBe(true);
		await expect(deck).toHaveAccessibleName(onTop(second));

		const undone = decision("DELETE", "pass", first.id);
		await page.getByRole("button", { name: `Undo pass on ${first.first_name}` }).click();
		expect((await undone).ok()).toBe(true);
		await expect(deck).toHaveAccessibleName(onTop(first));

		const dialog = page.getByRole("dialog", { name: "It's a match" });
		for (const user of [first, second]) {
			const liked = decision("POST", "like", user.id);
			await page.getByRole("button", { name: `Like ${user.first_name}` }).click();
			expect((await liked).ok()).toBe(true);
			if (user.id === fan.id) {
				await expect(dialog).toBeVisible();
				await dialog.getByRole("button", { name: "Keep swiping" }).click();
				await expect(dialog).toBeHidden();
			} else {
				await expect(dialog).toBeHidden();
			}
		}
		await expect(page.getByText("You've seen everyone who matches these filters.")).toBeVisible();
	});

	test("suggests only profiles compatible with my gender and orientation", async ({
		newUser,
		session,
	}) => {
		const me = await newUser({ gender: "female", orientation: "heterosexual", photo: true });
		const page = await session(me);
		const result = await discoverGrid(page);
		expect(result.users.length).toBeGreaterThan(0);
		for (const u of result.users) {
			expect(u.gender, `${u.first_name} is a man`).toBe("male");
			expect(["heterosexual", "bisexual", null], `${u.first_name} likes women`).toContain(
				u.sexual_orientation,
			);
		}
		await expect(page.getByText(`${result.total} profiles`)).toBeVisible();
		await expect(page.getByRole("heading", { level: 3 }).first()).toHaveText(
			cardTitle(result.users[0]),
		);
	});

	test("sorts by age, distance, fame and common tags", async ({ newUser, session }) => {
		// From Milan: the seeded profiles around Florence are at many different distances, while
		// the users other tests create all sit on the same fallback point.
		const me = await newUser({
			photo: true,
			tags: ["music", "travel", "cooking"],
			location: { latitude: 45.4642, longitude: 9.19 },
		});
		const page = await session(me);
		await discoverGrid(page);
		const sorts = [
			{ label: "Age", direction: "asc", value: (u: { age: number }) => u.age },
			{
				label: "Distance",
				direction: "asc",
				value: (u: { distance_km: number | null }) => u.distance_km ?? 1e9,
			},
			{ label: "Fame", direction: "desc", value: (u: { fame_rating: number }) => u.fame_rating },
			{
				label: "Common tags",
				direction: "desc",
				value: (u: { common_tags: number }) => u.common_tags,
			},
		] as const;
		for (const sort of sorts) {
			await openTuning(page);
			const result = await browseResponse(page, "discover", () =>
				page.getByLabel("Sort by").selectOption({ label: sort.label }),
			);
			await closeTuning(page);
			const values = result.users.map((u) => sort.value(u));
			expect(isSorted(values, sort.direction), `${sort.label}: ${values.join(", ")}`).toBe(true);
			expect(new Set(values).size, `${sort.label} has something to sort`).toBeGreaterThan(1);
			await expect(page.getByRole("heading", { level: 3 }).first()).toHaveText(
				cardTitle(result.users[0]),
			);
		}
		await openTuning(page);
		const reversed = await browseResponse(page, "discover", () =>
			page.getByLabel("Order").selectOption({ label: "Ascending" }),
		);
		expect(
			isSorted(
				reversed.users.map((u) => u.common_tags),
				"asc",
			),
		).toBe(true);
	});

	test("filters narrow the suggestions by age, distance, fame and tags", async ({
		newUser,
		session,
	}) => {
		const me = await newUser({ photo: true });
		const page = await session(me);
		const all = await discoverGrid(page);
		await openTuning(page);
		await page.getByLabel("Minimum age").fill("25");
		await page.getByLabel("Maximum age").fill("40");
		await page.getByLabel("Minimum fame").fill("0.5");
		await page.getByLabel("Within (km)").fill("30");
		await page.getByLabel("Interests").fill("#music");
		const filtered = await browseResponse(page, "discover", () =>
			page.getByRole("button", { name: "Apply filters" }).click(),
		);
		expect(filtered.total).toBeLessThan(all.total);
		expect(filtered.users.length).toBeGreaterThan(0);
		for (const u of filtered.users) {
			expect(u.age).toBeGreaterThanOrEqual(25);
			expect(u.age).toBeLessThanOrEqual(40);
			expect(u.fame_rating).toBeGreaterThanOrEqual(0.5);
			expect(u.distance_km ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(30);
			expect(u.hashtags).toContain("music");
		}
		await expect(page.getByText(`${filtered.total} profile`)).toBeVisible();
	});
});

test.describe("search", () => {
	test("finds profiles by age, fame, location and tags", async ({ newUser, session }) => {
		const me = await newUser({ photo: true });
		const page = await session(me);
		await visit(page, "/search");
		await expect(page.getByText("Choose one or more criteria, then search.")).toBeVisible();
		await page.getByLabel("Minimum age").fill("20");
		await page.getByLabel("Maximum age").fill("45");
		await page.getByLabel("Minimum fame").fill("0.1");
		await page.getByLabel("Interests").fill("travel");
		const map = page.getByTestId("search-location-map");
		await map.scrollIntoViewIfNeeded();
		const box = await map.boundingBox();
		if (!box) throw new Error("the map has no box");
		await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		// Picking a point fills in the default radius; wait for it, or it can land after our value.
		await expect(page.getByLabel("Radius (km)")).toHaveValue("50");
		await page.getByLabel("Radius (km)").fill("40");
		const result = await browseResponse(page, "search", () =>
			page.getByRole("button", { name: "Search", exact: true }).click(),
		);
		expect(result.query.get("lat")).not.toBeNull();
		expect(result.query.get("radius")).toBe("40");
		expect(result.users.length).toBeGreaterThan(0);
		for (const u of result.users) {
			expect(u.age).toBeGreaterThanOrEqual(20);
			expect(u.age).toBeLessThanOrEqual(45);
			expect(u.fame_rating).toBeGreaterThanOrEqual(0.1);
			expect(u.hashtags).toContain("travel");
		}
		await expect(page.getByRole("heading", { level: 3 }).first()).toHaveText(
			cardTitle(result.users[0]),
		);
	});
});
