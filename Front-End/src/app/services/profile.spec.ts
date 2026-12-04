import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { environment } from "../../environments/environment";
import type { Photo, SelfUser } from "../../types/matcha";
import { expectRequest, respond } from "../testing/http";
import { MAX_PHOTOS, PROFILE_STEPS_TOTAL, ProfileService } from "./profile";

const url = (path: string) => `${environment.apiUrl}${path}`;

function selfUser(over: Record<string, unknown> = {}): SelfUser {
	return {
		id: "me",
		first_name: "Ada",
		gender: "female",
		sexual_orientation: "bisexual",
		bio: "Hello",
		hashtags: ["tea"],
		photos: [],
		location: { latitude: 1, longitude: 2 },
		has_profile_picture: true,
		...over,
	} as unknown as SelfUser;
}

const photo = (id: string, display_order: number, is_main = false): Photo =>
	({ id, display_order, is_main, url: `/uploads/${id}.jpg` }) as unknown as Photo;

describe("ProfileService", () => {
	let profile: ProfileService;
	let http: HttpTestingController;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [provideHttpClient(), provideHttpClientTesting()],
		});
		profile = TestBed.inject(ProfileService);
		http = TestBed.inject(HttpTestingController);
	});

	afterEach(() => http.verify());

	async function load(user: SelfUser): Promise<void> {
		const done = profile.load();
		await respond(http, "GET", url("/users/profile"), { user });
		await done;
	}

	it("allows five photos", () => {
		expect(MAX_PHOTOS).toBe(5);
	});

	describe("load", () => {
		it("stores the profile", async () => {
			expect(profile.profile()).toBeNull();
			await load(selfUser());
			expect(profile.profile()?.first_name).toBe("Ada");
		});

		it("fills missing hashtags and photos with empty lists", async () => {
			await load(selfUser({ hashtags: undefined, photos: undefined }));
			expect(profile.profile()?.hashtags).toEqual([]);
			expect(profile.profile()?.photos).toEqual([]);
		});

		it("returns the loaded user", async () => {
			const done = profile.load();
			await respond(http, "GET", url("/users/profile"), { user: selfUser() });
			expect((await done).id).toBe("me");
		});
	});

	describe("missing", () => {
		it("is empty before the profile loads", () => {
			expect(profile.missing()).toEqual([]);
			expect(profile.missingSteps()).toEqual([]);
			expect(profile.completedSteps()).toBe(0);
		});

		it("is empty for a complete profile", async () => {
			await load(selfUser());
			expect(profile.missing()).toEqual([]);
			expect(profile.missingSteps()).toEqual([]);
			expect(profile.completedSteps()).toBe(PROFILE_STEPS_TOTAL);
		});

		it("lists everything that is absent", async () => {
			await load(
				selfUser({
					has_profile_picture: false,
					gender: null,
					sexual_orientation: null,
					bio: "   ",
					hashtags: [],
					location: null,
				}),
			);
			expect(profile.missing()).toHaveLength(6);
			expect(profile.missing()[0]).toMatch(/profile picture/);
			expect(profile.missingSteps().map((s) => s.fragment)).toEqual([
				"photos-title",
				"details-title",
				"details-title",
				"details-title",
				"tags-title",
				"location-title",
			]);
			expect(profile.completedSteps()).toBe(0);
		});

		it("falls back to the photo list for the profile picture when the flag is absent", async () => {
			await load(selfUser({ has_profile_picture: undefined }));
			expect(profile.hasProfilePicture()).toBe(false);
			const done = profile.loadPhotos();
			await respond(http, "GET", url("/photos"), { photos: [photo("p1", 0, true)] });
			await done;
			expect(profile.hasProfilePicture()).toBe(true);
		});
	});

	it("patches the profile then reloads it", async () => {
		const done = profile.update({ bio: "New bio" });
		const patch = await respond(http, "PATCH", url("/users/profile"));
		expect(patch.request.body).toEqual({ bio: "New bio" });
		await respond(http, "GET", url("/users/profile"), { user: selfUser({ bio: "New bio" }) });
		await done;
		expect(profile.profile()?.bio).toBe("New bio");
	});

	it("forgets everything on clear", async () => {
		await load(selfUser());
		const done = profile.loadPhotos();
		await respond(http, "GET", url("/photos"), { photos: [photo("p1", 0)] });
		await done;
		profile.clear();
		expect(profile.profile()).toBeNull();
		expect(profile.photos()).toEqual([]);
	});

	describe("photos", () => {
		async function answerRefresh(): Promise<void> {
			await respond(http, "GET", url("/photos"), { photos: [photo("a", 0)] });
			await respond(http, "GET", url("/users/profile"), { user: selfUser() });
		}

		it("sorts photos by display order", async () => {
			const done = profile.loadPhotos();
			await respond(http, "GET", url("/photos"), {
				photos: [photo("c", 2), photo("a", 0), photo("b", 1)],
			});
			await done;
			expect(profile.photos().map((p) => p.id)).toEqual(["a", "b", "c"]);
		});

		it("uploads a file as multipart under the field name 'photo', then refreshes", async () => {
			const file = new File(["x"], "me.jpg", { type: "image/jpeg" });
			const done = profile.uploadPhoto(file);
			const req = await respond(http, "POST", url("/photos"), { photo: photo("a", 0) });
			expect(req.request.body).toBeInstanceOf(FormData);
			expect((req.request.body as FormData).get("photo")).toBeInstanceOf(File);
			await answerRefresh();
			await done;
			expect(profile.photos().map((p) => p.id)).toEqual(["a"]);
		});

		it("deletes a photo then refreshes both lists", async () => {
			const done = profile.deletePhoto("p9");
			await respond(http, "DELETE", url("/photos/p9"));
			await answerRefresh();
			await done;
		});

		it("sets the main photo then refreshes both lists", async () => {
			const done = profile.setMainPhoto("p9");
			await respond(http, "POST", url("/photos/p9/main"));
			await answerRefresh();
			await done;
		});

		it("shows a new order at once and sends the ids to the server", async () => {
			const ordered = [photo("b", 0), photo("a", 1)];
			const done = profile.reorderPhotos(ordered);
			expect(profile.photos().map((p) => p.id)).toEqual(["b", "a"]);
			const req = await respond(http, "PUT", url("/photos/order"));
			expect(req.request.body).toEqual({ photoIds: ["b", "a"] });
			await done;
		});
	});

	describe("tags", () => {
		it("searches by prefix", async () => {
			const done = profile.searchTags("te");
			const req = await respond(http, "GET", url("/hashtags/search"), [{ id: "t1", name: "tea" }]);
			expect(req.request.params.get("q")).toBe("te");
			expect(await done).toEqual([{ id: "t1", name: "tea" }]);
		});

		it("treats a null search result as no tags", async () => {
			const done = profile.searchTags("zz");
			await respond(http, "GET", url("/hashtags/search"), null);
			expect(await done).toEqual([]);
		});

		it("adds a tag then reloads the profile", async () => {
			const done = profile.addTag("matcha");
			const req = await respond(http, "POST", url("/hashtags"), { id: "t2", name: "matcha" });
			expect(req.request.body).toEqual({ name: "matcha" });
			await respond(http, "GET", url("/users/profile"), { user: selfUser({ hashtags: ["matcha"] }) });
			await done;
			expect(profile.profile()?.hashtags).toEqual(["matcha"]);
		});

		it("removes a tag by looking up its id from the exact name, not a prefix match", async () => {
			const done = profile.removeTag("tea");
			await respond(http, "GET", url("/hashtags/search"), [
				{ id: "t-long", name: "teapot" },
				{ id: "t-exact", name: "tea" },
			]);
			await respond(http, "DELETE", url("/hashtags/t-exact"));
			await respond(http, "GET", url("/users/profile"), { user: selfUser({ hashtags: [] }) });
			await done;
			expect(profile.profile()?.hashtags).toEqual([]);
		});

		it("deletes nothing when no tag has that exact name", async () => {
			const done = profile.removeTag("tea");
			await respond(http, "GET", url("/hashtags/search"), [{ id: "t-long", name: "teapot" }]);
			await respond(http, "GET", url("/users/profile"), { user: selfUser() });
			await done;
			http.expectNone((r) => r.method === "DELETE");
		});
	});

	it("reload failures leave the previous profile in place", async () => {
		await load(selfUser());
		const done = profile.load();
		const assertion = expect(done).rejects.toBeDefined();
		const req = await expectRequest(http, "GET", url("/users/profile"));
		req.flush({ error: "E", message: "x" }, { status: 500, statusText: "err" });
		await assertion;
		expect(profile.profile()?.first_name).toBe("Ada");
	});
});
