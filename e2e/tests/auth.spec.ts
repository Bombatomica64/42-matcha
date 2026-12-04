/** IV.1 Registration and signing-in. */
import { draftUser } from "../support/api.ts";
import { expect, httpError, test, visit } from "../support/fixtures.ts";
import { Mailpit } from "../support/mailpit.ts";

test.describe("registration and sign-in", () => {
	test("the register form validates every field and rejects weak and common-word passwords", async ({
		page,
		consoleGuard,
	}) => {
		consoleGuard.allow(httpError(400), "the API rejects the common-word password with a 400");
		const draft = draftUser();
		await visit(page, "/register");
		await page.getByRole("button", { name: "Create account" }).click();
		await expect(page.getByText("Enter your first name.")).toBeVisible();
		await expect(page.getByText("Enter your email address.")).toBeVisible();
		await expect(page.getByText("Choose a password.")).toBeVisible();
		await expect(page.getByText("Choose your gender.")).toBeVisible();

		await page.getByLabel("First name").fill(draft.firstName);
		await page.getByLabel("Last name").fill(draft.lastName);
		await page.getByLabel("Email").fill("not-an-email");
		await page.getByLabel("Username").fill(draft.username);
		await page.getByLabel("Password", { exact: true }).fill("short1A");
		await expect(page.getByText("Enter a valid email address.")).toBeVisible();
		await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
		await page.getByLabel("Password", { exact: true }).fill("alllowercase1");
		await expect(page.getByText("Add an upper-case letter.")).toBeVisible();

		// Passes every client rule; only the server knows "sunshine" is a common word.
		await page.getByLabel("Email").fill(draft.email);
		await page.getByLabel("Password", { exact: true }).fill("Sunshine2024");
		await page.getByLabel("Confirm password").fill("Sunshine2024");
		await page.getByLabel("Birth date").fill("1995-04-12");
		await page.getByRole("radio", { name: "Woman" }).check();
		await page.getByRole("radio", { name: "Bisexual" }).check();
		await page.getByRole("button", { name: "Create account" }).click();
		await expect(page.getByText("Password is based on a common English word")).toBeVisible();
		await expect(page.getByText(/Account created/)).toHaveCount(0);
	});

	test("the e-mailed link activates the account, then the user logs in by username", async ({
		page,
		mail,
		consoleGuard,
	}) => {
		consoleGuard.allow(httpError(403), "logging in before the e-mail is confirmed is refused");
		const draft = draftUser();
		await visit(page, "/register");
		await page.getByLabel("First name").fill(draft.firstName);
		await page.getByLabel("Last name").fill(draft.lastName);
		await page.getByLabel("Email").fill(draft.email);
		await page.getByLabel("Username").fill(draft.username);
		await page.getByLabel("Password", { exact: true }).fill(draft.password);
		await page.getByLabel("Confirm password").fill(draft.password);
		await page.getByLabel("Birth date").fill("1994-02-03");
		await page.getByRole("radio", { name: "Man", exact: true }).check();
		await page.getByRole("radio", { name: "Heterosexual" }).check();
		await page.getByRole("button", { name: "Create account" }).click();
		await expect(page.getByText(`We sent a confirmation link to ${draft.email}`)).toBeVisible();

		// Not verified yet: no way in.
		await visit(page, "/login");
		await page.getByLabel("Username or email").fill(draft.username);
		await page.getByLabel("Password").fill(draft.password);
		await page.getByRole("button", { name: "Log in" }).click();
		await expect(page.getByRole("alert")).toBeVisible();
		await expect(page).toHaveURL(/\/login/);

		const message = await mail.waitFor(draft.email, "Verify your Matcha account");
		await visit(page, Mailpit.link(message, "/auth/verifyEmail"));
		await expect(page.getByText("Your email address is confirmed")).toBeVisible();
		await page.getByRole("link", { name: "Log in" }).first().click();

		await page.getByLabel("Username or email").fill(draft.username);
		await page.getByLabel("Password").fill(draft.password);
		await page.getByRole("button", { name: "Log in" }).click();
		await expect(page).toHaveURL(/\/discover/);
		await expect(page.getByRole("heading", { name: "Discover" })).toBeVisible();
	});

	test("logs out in one click from any page", async ({ loggedInPage: page }) => {
		await visit(page, "/search");
		await expect(page.getByRole("heading", { name: "Search" })).toBeVisible();
		await page.getByRole("button", { name: "Log out" }).click();
		await expect(page).toHaveURL(/\/login/);
		await visit(page, "/discover");
		await expect(page).toHaveURL(/\/login/);
	});

	test("forgot password: the e-mailed link resets it once, the old password stops working", async ({
		page,
		api,
		mail,
		newUser,
		consoleGuard,
	}) => {
		consoleGuard.allow(httpError(400), "the second use of the reset link is refused");
		const user = await newUser();
		await visit(page, "/login");
		await page.getByRole("link", { name: "Forgot password?" }).click();
		// Wait for the new page: "Email" also matches the login form's "Username or email".
		await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
		await page.getByLabel("Email", { exact: true }).fill(user.email);
		await page.getByRole("button", { name: "Send reset link" }).click();
		// Scoped to the page: the footer keeps its own (empty) fortune status region.
		await expect(page.getByRole("main").getByRole("status")).toBeVisible();

		const message = await mail.waitFor(user.email, "Reset your Matcha password");
		const link = Mailpit.link(message, "/reset-password");
		const newPassword = `${user.password}Nv7`;
		await visit(page, link);
		await page.getByLabel("New password").fill(newPassword);
		await page.getByLabel("Confirm password").fill(newPassword);
		await page.getByRole("button", { name: "Change password" }).click();
		await expect(page.getByText("Your password has been changed.")).toBeVisible();

		const old = await api.raw.post("/auth/login", {
			data: { email_or_username: user.username, password: user.password },
		});
		expect(old.status()).toBe(401);
		await page.getByRole("link", { name: "Log in" }).last().click();
		await page.getByLabel("Username or email").fill(user.username);
		await page.getByLabel("Password").fill(newPassword);
		await page.getByRole("button", { name: "Log in" }).click();
		await expect(page).toHaveURL(/\/discover/);

		// The same link a second time does nothing.
		await page.getByRole("button", { name: "Log out" }).click();
		await visit(page, link);
		await page.getByLabel("New password").fill(`${newPassword}x`);
		await page.getByLabel("Confirm password").fill(`${newPassword}x`);
		await page.getByRole("button", { name: "Change password" }).click();
		await expect(page.getByRole("alert")).toBeVisible();
		await expect(page.getByText("Your password has been changed.")).toHaveCount(0);
	});
});
