/** III General instructions: injected HTML stays text, SQL-ish input is harmless, uploads are safe. */
import { expect, test, visit } from "../support/fixtures.ts";

const XSS = `<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script><b>bold</b>`;

test.describe("security", () => {
	test("HTML in a biography and in a chat message is shown as text", async ({
		api,
		user,
		newUser,
		session,
	}) => {
		const other = await newUser({ photo: true, bio: XSS });
		const roomId = await api.match(user, other);
		await api.sendMessage(other, roomId, XSS);
		const page = await session(user);

		await visit(page, `/users/${other.id}`);
		await expect(page.getByText(XSS)).toBeVisible();
		await visit(page, `/chat/${roomId}`);
		await expect(page.getByRole("log", { name: "Messages" }).getByText(XSS)).toBeVisible();

		expect(await page.evaluate(() => "__pwned" in window)).toBe(false);
		// Rendered as HTML, <b>bold</b> would be an element whose whole text is "bold".
		await expect(page.getByText("bold", { exact: true })).toHaveCount(0);
	});

	test("SQL-looking input gets a 200 or a 400, never a 500", async ({ api, user }) => {
		const before = await api.search(user, {});
		const injections = [
			"' OR '1'='1",
			"1; DROP TABLE users; --",
			"age; DELETE FROM users",
			"\\x00'--",
		];
		for (const value of injections) {
			for (const endpoint of ["/users/search", "/users/discover"]) {
				for (const param of ["sort", "order", "ageMin", "tags", "lat", "minFame"]) {
					const res = await api.raw.get(endpoint, {
						headers: api.auth(user),
						params: { [param]: value },
					});
					expect([200, 400], `${endpoint}?${param}=${value}`).toContain(res.status());
				}
			}
			const login = await api.raw.post("/auth/login", {
				data: { email_or_username: value, password: value },
			});
			expect([400, 401], `login with ${value}`).toContain(login.status());
			const tags = await api.raw.get("/hashtags/search", {
				headers: api.auth(user),
				params: { q: value },
			});
			expect([200, 400], `tag search ${value}`).toContain(tags.status());
		}
		// Nobody was deleted (other tests may only have added users meanwhile).
		const after = await api.search(user, {});
		expect(after.meta.total_items).toBeGreaterThanOrEqual(before.meta.total_items);
	});

	test("uploads are checked by content and served as images with nosniff", async ({
		api,
		user,
	}) => {
		const fake = await api.uploadPhotoRaw(user, {
			name: "evil.png",
			mimeType: "image/png",
			buffer: Buffer.from("<script>alert(1)</script>"),
		});
		expect(fake.status()).toBe(400);
		const html = await api.uploadPhotoRaw(user, {
			name: "page.html",
			mimeType: "text/html",
			buffer: Buffer.from("<html><body>hi</body></html>"),
		});
		expect(html.status()).toBe(400);

		const photos = await api.raw.get("/photos", { headers: api.auth(user) });
		const body = (await photos.json()) as
			| { photos?: { image_url: string }[] }
			| { image_url: string }[];
		const list = Array.isArray(body) ? body : (body.photos ?? []);
		expect(list.length).toBe(1);
		const served = await api.raw.get(list[0].image_url);
		expect(served.status()).toBe(200);
		expect(served.headers()["x-content-type-options"]).toBe("nosniff");
		expect(served.headers()["content-type"]).toMatch(/^image\//);
	});
});
