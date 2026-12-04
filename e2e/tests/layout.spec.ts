/** III General instructions: header, main and footer on every page; usable on a phone. */
import { expect, test, visit } from "../support/fixtures.ts";
import { discoverGrid } from "../support/browse.ts";

test.describe("layout", () => {
	test("every page has a header, a main section and a footer", async ({
		page,
		api,
		user,
		session,
	}) => {
		for (const path of ["/login", "/register", "/forgot-password"]) {
			await visit(page, path);
			await expect(page.getByRole("banner"), path).toBeVisible();
			await expect(page.getByRole("main"), path).toBeVisible();
			await expect(page.getByRole("contentinfo"), path).toBeVisible();
		}
		const other = await api.createUser({ photo: true });
		const signedIn = await session(user);
		for (const path of [
			"/discover",
			"/search",
			"/profile",
			"/chat",
			`/users/${other.id}`,
			"/me/visitors",
			"/dates",
			"/map",
		]) {
			await visit(signedIn, path);
			await expect(signedIn.getByRole("banner"), path).toBeVisible();
			await expect(signedIn.getByRole("main"), path).toBeVisible();
			await expect(signedIn.getByRole("contentinfo"), path).toBeAttached();
		}
	});

	test("no page scrolls sideways on a 360 px phone", async ({
		page,
		api,
		user,
		session,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "mobile", "phone layout: the mobile project only");
		const overflow = () =>
			document.documentElement.scrollWidth - document.documentElement.clientWidth;
		for (const path of ["/login", "/register"]) {
			await visit(page, path);
			expect(await page.evaluate(overflow), path).toBeLessThanOrEqual(0);
		}
		const other = await api.createUser({ photo: true, tags: ["music", "travel"] });
		const roomId = await api.match(user, other);
		const signedIn = await session(user);
		expect(signedIn.viewportSize()?.width).toBe(360);
		for (const path of [
			"/discover",
			"/search",
			"/profile",
			"/chat",
			`/chat/${roomId}`,
			`/users/${other.id}`,
			"/me/likers",
			"/dates",
			"/map",
		]) {
			await visit(signedIn, path);
			await expect(signedIn.getByRole("main")).toBeVisible();
			expect(await signedIn.evaluate(overflow), path).toBeLessThanOrEqual(0);
		}
		// The grid's prints are tilted; once they are dealt they must not widen the page either.
		await discoverGrid(signedIn);
		await expect(signedIn.locator("app-user-card").first()).toBeVisible();
		expect(await signedIn.evaluate(overflow), "/discover grid").toBeLessThanOrEqual(0);
	});
});
