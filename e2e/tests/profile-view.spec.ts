/** IV.5 Profile view: someone else's profile and the actions on it. */
import { randomLetters } from "../support/api.ts";
import { browseResponse } from "../support/browse.ts";
import { expect, httpError, test, visit } from "../support/fixtures.ts";

test.describe("someone else's profile", () => {
	test("shows their details but not their e-mail, and records my visit", async ({
		loggedInPage: page,
		user,
		newUser,
		session,
	}) => {
		const other = await newUser({ photo: true, tags: ["hiking"], bio: "Mountains first." });
		const [response] = await Promise.all([
			page.waitForResponse(
				(r) => r.request().method() === "GET" && r.url().endsWith(`/users/${other.id}`),
			),
			visit(page, `/users/${other.id}`),
		]);
		const body = await response.text();
		expect(body).not.toContain(other.email);
		expect(body).not.toMatch(/"(email|password)"/);
		await expect(
			page.getByRole("heading", { name: `${other.firstName} ${other.lastName}` }),
		).toBeVisible();
		await expect(page.getByText("Mountains first.")).toBeVisible();
		await expect(page.getByText("#hiking")).toBeVisible();
		await expect(page.getByText(/\d\.\d \/ 5/)).toBeVisible();
		await expect(page.getByText(other.email)).toHaveCount(0);

		const theirs = await session(other);
		await visit(theirs, "/me/visitors");
		await expect(theirs.getByRole("link", { name: new RegExp(user.firstName) })).toBeVisible();
	});

	test("liking needs a profile picture of my own", async ({ newUser, session, consoleGuard }) => {
		consoleGuard.allow(httpError(403), "the API refuses the like: no profile picture");
		const me = await newUser();
		const other = await newUser({ photo: true });
		const page = await session(me);
		await visit(page, `/users/${other.id}`);
		await page.getByRole("button", { name: "Like", exact: true }).click();
		await expect(
			page.getByText("You need a profile picture before you can like someone."),
		).toBeVisible();
		await expect(page.getByRole("link", { name: "Add a photo to your profile" })).toBeVisible();
	});

	test("shows 'likes you', connects on a like back and disconnects on unlike", async ({
		loggedInPage: page,
		api,
		user,
		newUser,
	}) => {
		const other = await newUser({ photo: true });
		await api.like(other, user);
		await visit(page, `/users/${other.id}`);
		await expect(page.getByText("Likes you", { exact: true })).toBeVisible();

		await page.getByRole("button", { name: "Like back" }).click();
		await expect(
			page.getByText(`It's a match! You can now chat with ${other.firstName}.`),
		).toBeVisible();
		await expect(page.getByText("Connected", { exact: true })).toBeVisible();
		await expect(page.getByRole("button", { name: "Chat" })).toBeVisible();

		await page.getByRole("button", { name: "Unlike" }).click();
		await expect(page.getByRole("button", { name: "Like back" })).toBeVisible();
		await expect(page.getByText("Connected", { exact: true })).toHaveCount(0);
		await expect(page.getByRole("button", { name: "Chat" })).toHaveCount(0);
		await visit(page, `/users/${other.id}`);
		await expect(page.getByText("Likes you", { exact: true })).toBeVisible();
	});

	test("shows whether they are online, else when they were last seen", async ({
		loggedInPage: page,
		newUser,
		session,
	}) => {
		const other = await newUser({ photo: true });
		const theirs = await session(other);
		await visit(theirs, "/discover");
		await expect(async () => {
			await visit(page, `/users/${other.id}`);
			await expect(page.getByText("Online now")).toBeVisible({ timeout: 1000 });
		}).toPass({ timeout: 10_000 });

		await theirs.getByRole("button", { name: "Log out" }).click();
		await expect(theirs).toHaveURL(/\/login/);
		await expect(async () => {
			await visit(page, `/users/${other.id}`);
			await expect(page.getByText(/Last seen \d/)).toBeVisible({ timeout: 1000 });
		}).toPass({ timeout: 10_000 });
	});

	test("reports a fake account", async ({ loggedInPage: page, newUser }) => {
		const other = await newUser({ photo: true });
		await visit(page, `/users/${other.id}`);
		await page.getByRole("button", { name: "Report fake account" }).click();
		const dialog = page.getByRole("dialog", { name: "Report a fake account?" });
		await dialog.getByLabel("Reason (optional)").fill("Stock photos only.");
		await dialog.getByRole("button", { name: "Report" }).click();
		await expect(page.getByText("Thank you. The profile has been reported.")).toBeVisible();
		await expect(page.getByRole("button", { name: "Reported" })).toBeDisabled();
	});

	test("a blocked user disappears from discover and search, and the chat stops", async ({
		loggedInPage: page,
		api,
		user,
		newUser,
	}) => {
		const tag = `e2e_${randomLetters(8)}`;
		const other = await newUser({ photo: true, tags: [tag] });
		const roomId = await api.match(user, other);
		const card = page.getByRole("heading", { name: other.firstName });

		await visit(page, "/search");
		await page.getByLabel("Interests").fill(tag);
		await page.getByRole("button", { name: "Search", exact: true }).click();
		await expect(card).toBeVisible();

		await visit(page, `/users/${other.id}`);
		await page.getByRole("button", { name: "Block" }).click();
		await expect(page.getByText(`${other.firstName} is blocked`)).toBeVisible();

		await visit(page, "/search");
		await page.getByLabel("Interests").fill(tag);
		const found = await browseResponse(page, "search", () =>
			page.getByRole("button", { name: "Search", exact: true }).click(),
		);
		expect(found.users.map((u) => u.id)).not.toContain(other.id);
		await expect(page.getByText("No profiles match these criteria.")).toBeVisible();
		const suggested = await api.discover(user, { tags: tag });
		expect(suggested.data.map((u) => u.id)).not.toContain(other.id);

		const send = await api.raw.post(`/chat/${roomId}/messages`, {
			headers: api.auth(other),
			data: { content: "still there?" },
		});
		expect(send.status()).toBeGreaterThanOrEqual(400);
		expect(send.status()).toBeLessThan(500);
		await visit(page, "/chat");
		await expect(page.getByRole("link", { name: new RegExp(other.firstName) })).toHaveCount(0);
	});
});
