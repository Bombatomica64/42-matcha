import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { environment } from "../../environments/environment";
import type { UserWithRelation } from "../../types/matcha";
import { respond } from "../testing/http";
import { UsersService } from "./users";

const url = (path: string) => `${environment.apiUrl}${path}`;

describe("UsersService", () => {
	let users: UsersService;
	let http: HttpTestingController;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [provideHttpClient(), provideHttpClientTesting()],
		});
		users = TestBed.inject(UsersService);
		http = TestBed.inject(HttpTestingController);
	});

	afterEach(() => http.verify());

	it("discovers with the filters as query parameters, leaving empty ones out", async () => {
		const page = { data: [], meta: {} };
		const done = users.discover({ min_age: 20, tags: ["a", "b"], sort: "", location: undefined });
		const req = await respond(http, "GET", url("/users/discover"), page);
		expect(req.request.params.toString()).toBe("min_age=20&tags=a,b");
		expect(await done).toEqual(page);
	});

	it("searches on its own endpoint", async () => {
		const done = users.search({ q: "ada" });
		const req = await respond(http, "GET", url("/users/search"), { data: [], meta: {} });
		expect(req.request.params.get("q")).toBe("ada");
		await done;
	});

	it("unwraps a single user and URL-encodes the id", async () => {
		const user = { id: "a/b c", name: "Ann" } as unknown as UserWithRelation;
		const done = users.get("a/b c");
		await respond(http, "GET", url("/users/a%2Fb%20c"), { user });
		expect(await done).toEqual(user);
	});

	it("likes and unlikes", async () => {
		const liked = users.like("u1");
		await respond(http, "POST", url("/users/u1/like"), { liked: true, connected: false });
		expect(await liked).toEqual({ liked: true, connected: false });

		const unliked = users.unlike("u1");
		await respond(http, "DELETE", url("/users/u1/like"), { liked: false, connected: false });
		expect(await unliked).toEqual({ liked: false, connected: false });
	});

	it("passes and unpasses", async () => {
		const passed = users.pass("u1");
		await respond(http, "POST", url("/users/u1/pass"), { passed: true });
		expect(await passed).toEqual({ passed: true });

		const unpassed = users.unpass("u1");
		await respond(http, "DELETE", url("/users/u1/pass"), { passed: false });
		expect(await unpassed).toEqual({ passed: false });
	});

	it("blocks and unblocks", async () => {
		const blocked = users.block("u1");
		await respond(http, "POST", url("/users/u1/block"));
		await blocked;
		const unblocked = users.unblock("u1");
		await respond(http, "DELETE", url("/users/u1/block"));
		await unblocked;
	});

	it("reports with a reason, or with an empty body when there is none", async () => {
		const withReason = users.report("u1", "fake profile");
		const a = await respond(http, "POST", url("/users/u1/report"), { reported: true });
		expect(a.request.body).toEqual({ reason: "fake profile" });
		await withReason;

		const without = users.report("u1", "");
		const b = await respond(http, "POST", url("/users/u1/report"), { reported: true });
		expect(b.request.body).toEqual({});
		await without;
	});

	it("pages through visitors, likers and matches, 20 per page by default", async () => {
		for (const [call, path] of [
			[() => users.visitors(2), "/users/me/visitors"],
			[() => users.likers(2), "/users/me/likers"],
			[() => users.matches(2), "/users/me/matches"],
		] as const) {
			const done = call();
			const req = await respond(http, "GET", url(path), { data: [], meta: {} });
			expect(req.request.params.get("page")).toBe("2");
			expect(req.request.params.get("limit")).toBe("20");
			await done;
		}
	});

	it("honours an explicit page size", async () => {
		const done = users.matches(1, 5);
		const req = await respond(http, "GET", url("/users/me/matches"), { data: [], meta: {} });
		expect(req.request.params.get("limit")).toBe("5");
		await done;
	});
});
