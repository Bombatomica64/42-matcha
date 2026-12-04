/** IV.6 Chat: two connected users in two browser contexts. */
import { randomLetters } from "../support/api.ts";
import { expect, test, visit } from "../support/fixtures.ts";

/** The subject's limit for chat and notifications. */
const REALTIME = { timeout: 10_000 };

test.describe("chat", () => {
	test("delivers a message to the other side in real time", async ({ api, newUser, session }) => {
		const alice = await newUser({ photo: true });
		const bob = await newUser({ photo: true });
		const roomId = await api.match(alice, bob);
		const alicePage = await session(alice);
		const bobPage = await session(bob);
		await visit(bobPage, `/chat/${roomId}`);
		await expect(bobPage.getByText("No messages yet. Say hello!")).toBeVisible();
		await visit(alicePage, `/chat/${roomId}`);

		const text = `Hello ${randomLetters(8)}`;
		await alicePage.getByLabel("Message", { exact: true }).fill(text);
		await alicePage.getByRole("button", { name: "Send" }).click();
		await expect(alicePage.getByRole("log", { name: "Messages" }).getByText(text)).toBeVisible();
		await expect(bobPage.getByRole("log", { name: "Messages" }).getByText(text)).toBeVisible(
			REALTIME,
		);

		const reply = `Hi ${randomLetters(8)}`;
		await bobPage.getByLabel("Message", { exact: true }).fill(reply);
		await bobPage.getByLabel("Message", { exact: true }).press("Enter");
		await expect(alicePage.getByRole("log", { name: "Messages" }).getByText(reply)).toBeVisible(
			REALTIME,
		);
	});

	test("shows a new message from any page", async ({ api, newUser, session }) => {
		const alice = await newUser({ photo: true });
		const bob = await newUser({ photo: true });
		const roomId = await api.match(alice, bob);
		const bobPage = await session(bob);
		await visit(bobPage, "/search");
		await expect(bobPage.getByRole("heading", { name: "Search" })).toBeVisible();

		await api.sendMessage(alice, roomId, "Are you free tonight?");
		await expect(bobPage.getByLabel("1 unread messages")).toBeVisible(REALTIME);

		await bobPage
			.getByRole("navigation", { name: "Main" })
			.getByRole("link", { name: /Chat/ })
			.click();
		await bobPage
			.getByRole("link", { name: new RegExp(`${alice.firstName} ${alice.lastName}`) })
			.click();
		await expect(bobPage.getByText("Are you free tonight?")).toBeVisible();
		await expect(bobPage.getByLabel("1 unread messages")).toHaveCount(0);
	});
});
