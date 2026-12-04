import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { environment } from "../../environments/environment";
import { respond } from "../testing/http";
import { DatesApi } from "./dates-api";

const url = (path: string) => `${environment.apiUrl}${path}`;

describe("DatesApi", () => {
	let dates: DatesApi;
	let http: HttpTestingController;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [provideHttpClient(), provideHttpClientTesting()],
		});
		dates = TestBed.inject(DatesApi);
		http = TestBed.inject(HttpTestingController);
	});

	afterEach(() => http.verify());

	it("lists by scope and unwraps the data envelope", async () => {
		const done = dates.list("upcoming");
		const req = await respond(http, "GET", url("/dates"), { data: [{ id: "d1" }] });
		expect(req.request.params.get("scope")).toBe("upcoming");
		expect(await done).toEqual([{ id: "d1" }]);
	});

	it("proposes a date with the given body", async () => {
		const input = { userId: "u1", startsAt: "2026-06-01T18:00:00Z", place: "Cafe", note: "hi" };
		const done = dates.propose(input);
		const req = await respond(http, "POST", url("/dates"), { id: "d1" });
		expect(req.request.body).toEqual(input);
		expect(await done).toEqual({ id: "d1" });
	});

	it("answers a proposal with accept, decline or cancel, encoding the id", async () => {
		for (const action of ["accept", "decline", "cancel"] as const) {
			const done = dates.act("d/1", action);
			await respond(http, "POST", url(`/dates/d%2F1/${action}`), { id: "d/1" });
			await done;
		}
	});
});
