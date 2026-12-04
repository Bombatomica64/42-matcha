import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { environment } from "../../environments/environment";
import { respond } from "../testing/http";
import { ProfileService } from "./profile";
import { UsersMapApi, type UserMapPoint } from "./users-map-api";

const url = (path: string) => `${environment.apiUrl}${path}`;
const point = (id: string): UserMapPoint => ({
	id,
	name: id,
	age: 30,
	fame_rating: 1,
	online_status: false,
	main_photo_url: null,
	latitude: 0,
	longitude: 0,
});

describe("UsersMapApi", () => {
	let map: UsersMapApi;
	let http: HttpTestingController;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [provideHttpClient(), provideHttpClientTesting()],
		});
		map = TestBed.inject(UsersMapApi);
		http = TestBed.inject(HttpTestingController);
	});

	afterEach(() => http.verify());

	it("queries one box with six-decimal coordinates and the limit", async () => {
		const done = map.usersInBoxes([{ north: 46.5, south: 45, east: 10.123456789, west: 9 }], 200);
		const req = await respond(http, "GET", url("/users/map"), { data: [point("a")], truncated: false });
		expect(req.request.params.get("north")).toBe("46.500000");
		expect(req.request.params.get("south")).toBe("45.000000");
		expect(req.request.params.get("east")).toBe("10.123457");
		expect(req.request.params.get("west")).toBe("9.000000");
		expect(req.request.params.get("limit")).toBe("200");
		expect(await done).toEqual({ data: [point("a")], truncated: false });
	});

	it("merges the two boxes of a view that crosses the antimeridian", async () => {
		const done = map.usersInBoxes(
			[
				{ north: 10, south: -10, east: 180, west: 170 },
				{ north: 10, south: -10, east: -170, west: -180 },
			],
			50,
		);
		const [first, second] = await vi.waitFor(
			() => {
				const found = http.match((r) => r.url === url("/users/map"));
				if (found.length !== 2) throw new Error("waiting for both requests");
				return found;
			},
			{ interval: 1 },
		);
		first.flush({ data: [point("a")], truncated: false });
		second.flush({ data: [point("b")], truncated: true });
		expect([first, second].map((r) => r.request.params.get("west"))).toEqual([
			"170.000000",
			"-180.000000",
		]);
		const merged = await done;
		expect(merged.data.map((p) => p.id)).toEqual(["a", "b"]);
		expect(merged.truncated).toBe(true);
	});

	it("returns the stored position from the profile", async () => {
		const done = map.ownLocation();
		await respond(http, "GET", url("/users/profile"), {
			user: { id: "me", location: { latitude: 1.5, longitude: 2.5 }, hashtags: [], photos: [] },
		});
		expect(await done).toEqual({ latitude: 1.5, longitude: 2.5 });
	});

	it("returns null when there is no usable stored position", async () => {
		const missing = map.ownLocation();
		await respond(http, "GET", url("/users/profile"), { user: { id: "me", location: null } });
		expect(await missing).toBeNull();

		const broken = map.ownLocation();
		await respond(http, "GET", url("/users/profile"), {
			user: { id: "me", location: { latitude: Number.NaN, longitude: 2 } },
		});
		expect(await broken).toBeNull();
	});

	it("saves a position by patching the profile's location only", async () => {
		const profile = TestBed.inject(ProfileService);
		const done = map.saveOwnLocation({ latitude: 3, longitude: 4 });
		const patch = await respond(http, "PATCH", url("/users/profile"));
		expect(patch.request.body).toEqual({ location: { latitude: 3, longitude: 4 } });
		await respond(http, "GET", url("/users/profile"), {
			user: { id: "me", location: { latitude: 3, longitude: 4 }, hashtags: [], photos: [] },
		});
		await done;
		expect(profile.profile()?.location).toEqual({ latitude: 3, longitude: 4 });
	});
});
