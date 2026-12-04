/** V Bonus: users map, dates, audio calls, photo editor, OAuth. */
import { randomInt } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, httpError, test, visit } from "../support/fixtures.ts";
import { photoFile } from "../support/images.ts";

const REALTIME = { timeout: 10_000 };
const bell = (page: Page) => page.getByRole("button", { name: /^Notifications/ });

/** `YYYY-MM-DDTHH:mm` in the browser's local time, as a datetime-local input takes it. */
function localDateTime(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

test.describe("bonus", () => {
	test("the users map shows the people in view and opens a profile", async ({
		newUser,
		session,
	}) => {
		// A random spot in the Alps, away from the seeded profiles and from other tests.
		const spot = {
			latitude: 46 + randomInt(0, 9000) / 10_000,
			longitude: 13 + randomInt(0, 9000) / 10_000,
		};
		const me = await newUser({ photo: true, location: spot });
		const other = await newUser({
			photo: true,
			location: { latitude: spot.latitude + 0.02, longitude: spot.longitude },
		});
		const page = await session(me);
		await visit(page, "/map");
		await expect(page.getByText(/[1-9]\d* (person|people) in view/)).toBeVisible();
		await page.getByRole("button", { name: other.username, exact: true }).click();
		await page.getByRole("link", { name: /View profile/ }).click();
		await expect(page).toHaveURL(new RegExp(`/users/${other.id}$`));
		await expect(
			page.getByRole("heading", { name: `${other.firstName} ${other.lastName}` }),
		).toBeVisible();
	});

	test("a date proposed in the chat is accepted by the other person, both are notified", async ({
		api,
		newUser,
		session,
	}) => {
		const alice = await newUser({ photo: true });
		const bob = await newUser({ photo: true });
		const roomId = await api.match(alice, bob);
		const alicePage = await session(alice);
		const bobPage = await session(bob);
		await visit(bobPage, "/discover");
		await visit(alicePage, `/chat/${roomId}`);
		const bobUnread = await bell(bobPage).getAttribute("aria-label");

		await alicePage.getByRole("button", { name: "Propose a date" }).click();
		const dialog = alicePage.getByRole("dialog", { name: "Propose a date" });
		await dialog
			.getByLabel("When")
			.fill(localDateTime(new Date(Date.now() + 3 * 24 * 3600 * 1000)));
		await dialog.getByLabel("Where").fill("Caffè Gilli, Piazza della Repubblica");
		await dialog.getByRole("button", { name: "Send invitation" }).click();
		await expect(dialog.getByText("Invitation sent!")).toBeVisible();
		await dialog.getByRole("button", { name: "Done" }).click();

		await expect(bell(bobPage)).not.toHaveAccessibleName(bobUnread ?? "", REALTIME);
		await bell(bobPage).click();
		await expect(
			bobPage
				.getByRole("region", { name: "Notifications" })
				.getByText(`${alice.username} invited you on a date`),
		).toBeVisible();

		await visit(bobPage, "/dates");
		await bobPage.getByRole("tab", { name: /Pending/ }).click();
		await expect(bobPage.getByText("Caffè Gilli, Piazza della Repubblica")).toBeVisible();
		await expect(bobPage.getByText("Waiting for you")).toBeVisible();
		await bobPage.getByRole("button", { name: "Accept" }).click();
		await bobPage.getByRole("tab", { name: "Upcoming" }).click();
		await expect(bobPage.getByText("Confirmed")).toBeVisible();

		await bell(alicePage).click();
		await expect(
			alicePage
				.getByRole("region", { name: "Notifications" })
				.getByText(`${bob.username} accepted your date`),
		).toBeVisible(REALTIME);
	});

	test("an audio call between two connected users connects, and hanging up ends it on both sides", async ({
		api,
		newUser,
		session,
	}, testInfo) => {
		test.skip(
			Boolean(process.env.CI) && testInfo.project.name === "firefox",
			"Firefox on the GitHub runner finds no ICE pair without a TURN server; it passes locally",
		);
		const alice = await newUser({ photo: true });
		const bob = await newUser({ photo: true });
		const roomId = await api.match(alice, bob);
		const alicePage = await session(alice);
		const bobPage = await session(bob);
		await visit(bobPage, "/discover");
		await visit(alicePage, `/chat/${roomId}`);

		const incoming = bobPage.getByRole("dialog").filter({ hasText: "Incoming audio call" });
		// Bob's call socket connects right after his page loads; until then he is "not online".
		await expect(async () => {
			await alicePage.getByRole("button", { name: "Audio call" }).click();
			await expect(incoming).toBeVisible({ timeout: 2000 });
		}).toPass(REALTIME);
		await incoming.getByRole("button", { name: "Accept" }).click();

		const timer = /^\d\d:\d\d$/;
		await expect(alicePage.getByText(timer)).toBeVisible(REALTIME);
		await expect(bobPage.getByText(timer)).toBeVisible(REALTIME);

		await alicePage.getByRole("button", { name: "Hang up" }).click();
		await expect(alicePage.getByRole("button", { name: "Hang up" })).toHaveCount(0);
		await expect(bobPage.getByRole("button", { name: "Hang up" })).toHaveCount(0, REALTIME);
		await expect(bobPage.getByText("Call ended.")).toBeVisible();
	});

	test("the photo editor rotates and crops before the upload", async ({ newUser, session }) => {
		const me = await newUser();
		const page = await session(me);
		await visit(page, "/profile");
		await page.getByLabel(/Drop a photo here/).setInputFiles(photoFile(120, 80));
		const crop = page.getByRole("slider", { name: /Crop area/ });
		await expect(crop).toHaveAttribute("aria-valuetext", "120 × 80");
		await page.getByRole("button", { name: "Rotate right" }).click();
		await expect(crop).toHaveAttribute("aria-valuetext", "80 × 120");
		await page.getByRole("button", { name: "1:1" }).click();
		await expect(crop).toHaveAttribute("aria-valuetext", "80 × 80");
		await page.getByRole("button", { name: "Upload photo" }).click();
		await expect(page.getByText("Photo added.")).toBeVisible();

		const picture = page.getByRole("img", { name: "Your profile picture" });
		await expect(picture).toBeVisible();
		await expect
			.poll(() =>
				picture.evaluate((img: HTMLImageElement) => `${img.naturalWidth}x${img.naturalHeight}`),
			)
			.toBe("80x80");
	});

	test("OAuth: no provider buttons without configuration; a bad code lands on the login page", async ({
		page,
		consoleGuard,
	}) => {
		consoleGuard.allow(httpError(401), "the API refuses the made-up OAuth code");
		const providers = page.waitForResponse((r) => new URL(r.url()).pathname === "/auth/providers");
		await visit(page, "/login");
		expect(await (await providers).json()).toEqual([]);
		await expect(page.getByRole("link", { name: /Continue with/ })).toHaveCount(0);

		await page.goto("/oauth/callback?code=bad");
		await expect(page).toHaveURL(/\/login\?error=oauth_failed/);
		await expect(page.getByText("Signing in with that provider did not work.")).toBeVisible();
		await expect(page.getByRole("button", { name: "Log out" })).toHaveCount(0);
	});
});
