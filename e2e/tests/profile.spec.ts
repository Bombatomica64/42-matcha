/** IV.2 User profile. */
import { randomLetters } from "../support/api.ts";
import { expect, test, visit } from "../support/fixtures.ts";
import { photoFile } from "../support/images.ts";

test.describe("own profile", () => {
	test("edits names, e-mail, gender, orientation and biography", async ({
		loggedInPage: page,
		api,
		user,
	}) => {
		await visit(page, "/profile");
		const email = `e2e_${randomLetters(10)}@matcha.test`;
		await page.getByLabel("First name").fill("Renamed");
		await page.getByLabel("Last name").fill("Person");
		await page.getByLabel("Email").fill(email);
		await page.getByRole("radio", { name: "Woman" }).check();
		await page.getByRole("radio", { name: "Homosexual" }).check();
		await page.getByLabel("Biography").fill("Climbing, coffee and long walks.");
		await page.getByRole("button", { name: "Save changes" }).click();
		await expect(page.getByText("Profile saved.")).toBeVisible();

		await visit(page, "/profile");
		await expect(page.getByLabel("First name")).toHaveValue("Renamed");
		await expect(page.getByLabel("Email")).toHaveValue(email);
		await expect(page.getByRole("radio", { name: "Woman" })).toBeChecked();
		await expect(page.getByRole("radio", { name: "Homosexual" })).toBeChecked();
		const saved = await api.profile(user);
		expect(saved).toMatchObject({
			first_name: "Renamed",
			last_name: "Person",
			email,
			gender: "female",
			sexual_orientation: "homosexual",
			bio: "Climbing, coffee and long walks.",
		});
	});

	test("adds a tag from the autocomplete (reusing an existing one) and removes it", async ({
		loggedInPage: page,
		api,
		newUser,
	}) => {
		const tag = `e2e_${randomLetters(8)}`;
		await api.addTag(await newUser(), tag); // someone else created it first
		await visit(page, "/profile");
		await page.getByLabel("Add a tag").fill(tag.slice(0, 9));
		await page
			.getByRole("option")
			.getByRole("button", { name: `#${tag}` })
			.click();
		const mine = page.getByRole("list", { name: "Your tags" });
		await expect(mine.getByText(`#${tag}`)).toBeVisible();

		await page.getByRole("button", { name: `Remove #${tag}` }).click();
		await expect(mine.getByText(`#${tag}`)).toHaveCount(0);
	});

	test("uploads photos through the editor, rejects non-images, picks the profile picture, stops at 5", async ({
		newUser,
		session,
		api,
	}) => {
		const user = await newUser();
		const page = await session(user);
		await visit(page, "/profile");
		const picker = page.getByLabel(/Drop a photo here/);

		await picker.setInputFiles({
			name: "notes.txt",
			mimeType: "text/plain",
			buffer: Buffer.from("hello"),
		});
		await expect(page.getByText("Use a JPEG, PNG, WebP or GIF image.")).toBeVisible();

		await picker.setInputFiles(photoFile());
		await page.getByRole("button", { name: "Upload photo" }).click();
		await expect(page.getByText("Photo added.")).toBeVisible();
		await expect(page.getByRole("img", { name: "Your profile picture" })).toBeVisible();

		for (let i = 0; i < 4; i++) await api.uploadPhoto(user, photoFile(60 + i * 10, 60));
		await visit(page, "/profile");
		await expect(page.getByText("You have 5 photos, the maximum")).toBeVisible();
		await expect(page.getByLabel(/You have 5 photos/)).toBeDisabled();

		const other = page
			.getByRole("listitem")
			.filter({ has: page.getByRole("button", { name: "Use as profile picture" }) })
			.last();
		const src = await other.getByRole("img").getAttribute("src");
		await other.getByRole("button", { name: "Use as profile picture" }).click();
		await expect(page.getByText("Profile picture updated.")).toBeVisible();
		await expect(page.getByRole("img", { name: "Your profile picture" })).toHaveAttribute(
			"src",
			src ?? "",
		);
	});

	test("lists who viewed and who liked me, and shows my fame rating", async ({
		loggedInPage: page,
		api,
		user,
		newUser,
	}) => {
		const fan = await newUser({ photo: true });
		await api.view(fan, user);
		await api.like(fan, user);

		await visit(page, "/profile");
		await expect(page.getByText(/Fame \d\.\d \/ 5/)).toBeVisible();
		await page.getByRole("link", { name: "Who viewed me" }).click();
		await expect(page.getByRole("heading", { name: "Who viewed your profile" })).toBeVisible();
		await expect(page.getByRole("link", { name: new RegExp(fan.firstName) })).toBeVisible();
		await page.getByRole("link", { name: "Likes", exact: true }).click();
		await expect(page.getByRole("heading", { name: "Who likes you" })).toBeVisible();
		await expect(page.getByRole("link", { name: new RegExp(fan.firstName) })).toBeVisible();
	});

	test("moves the position by hand on the map", async ({ loggedInPage: page, api, user }) => {
		const before = await api.profile(user);
		await visit(page, "/profile");
		const map = page.getByTestId("profile-location-map");
		await map.scrollIntoViewIfNeeded();
		const box = await map.boundingBox();
		if (!box) throw new Error("the map has no box");
		await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.3);
		await page.getByRole("button", { name: "Save location" }).click();
		await expect(page.getByText("Location saved.")).toBeVisible();

		const after = await api.profile(user);
		expect(after.location_manual).toBe(true);
		expect(after.location).not.toEqual(before.location);
		await visit(page, "/profile");
		await expect(page.getByText("You set your position by hand.")).toBeVisible();
	});
});
