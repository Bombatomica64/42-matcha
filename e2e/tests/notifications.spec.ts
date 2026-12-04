/** IV.7 Notifications: every event reaches the bell in real time; unread count on every page. */
import type { Page } from "@playwright/test";
import { expect, test, visit } from "../support/fixtures.ts";

const REALTIME = { timeout: 10_000 };

const bell = (page: Page) => page.getByRole("button", { name: /^Notifications/ });

test.describe("notifications", () => {
	test("like, visit, match, message and unlike arrive within 10 s", async ({
		api,
		newUser,
		session,
	}) => {
		const me = await newUser({ photo: true });
		const fan = await newUser({ photo: true });
		const crush = await newUser({ photo: true });
		const page = await session(me);
		await visit(page, "/discover");
		await expect(bell(page)).toHaveAccessibleName("Notifications");

		await api.like(fan, me);
		await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread", REALTIME);
		await api.view(crush, me);
		await expect(bell(page)).toHaveAccessibleName("Notifications, 2 unread", REALTIME);
		await api.like(me, crush);
		await api.like(crush, me); // likes me back: we are connected
		await expect(bell(page)).toHaveAccessibleName(/Notifications, [34] unread/, REALTIME);
		const roomId = await api.chatRoomWith(me, crush);
		const unreadBefore = await bell(page).getAttribute("aria-label");
		await api.sendMessage(crush, roomId, "Hey!");
		await expect(bell(page)).not.toHaveAccessibleName(unreadBefore ?? "", REALTIME);
		const unreadAfterMessage = await bell(page).getAttribute("aria-label");
		await api.unlike(crush, me);
		await expect(bell(page)).not.toHaveAccessibleName(unreadAfterMessage ?? "", REALTIME);

		await bell(page).click();
		const panel = page.getByRole("region", { name: "Notifications" });
		await expect(panel.getByText(`${fan.username} liked you`)).toBeVisible();
		await expect(panel.getByText(`${crush.username} viewed your profile`)).toBeVisible();
		await expect(panel.getByText(`You and ${crush.username} are connected`)).toBeVisible();
		await expect(panel.getByText(`${crush.username} sent you a message`)).toBeVisible();
		await expect(panel.getByText(`${crush.username} unliked you`)).toBeVisible();
	});

	test("the unread count shows on every page and clears when read", async ({
		api,
		newUser,
		session,
	}) => {
		const me = await newUser({ photo: true });
		const a = await newUser({ photo: true });
		const b = await newUser({ photo: true });
		await api.like(a, me);
		await api.like(b, me);
		const page = await session(me);
		for (const path of ["/discover", "/search", "/profile", "/chat", "/me/likers"]) {
			await visit(page, path);
			await expect(bell(page), path).toHaveAccessibleName("Notifications, 2 unread", REALTIME);
		}

		await bell(page).click();
		const panel = page.getByRole("region", { name: "Notifications" });
		await panel
			.getByRole("listitem")
			.filter({ hasText: `${a.username} liked you` })
			.getByRole("button", { name: "Mark as read" })
			.click();
		await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");
		await panel.getByRole("button", { name: "Mark all read" }).click();
		await expect(bell(page)).toHaveAccessibleName("Notifications");
		await visit(page, "/discover");
		await expect(bell(page)).toHaveAccessibleName("Notifications");
	});
});
