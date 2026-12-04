import { HttpErrorResponse, provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { PLATFORM_ID } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { environment } from "../../environments/environment";
import { expectRequest } from "../testing/http";
import { Api, apiErrorCode, apiErrorMessage, apiStatus, toHttpParams } from "./api";

function httpError(status: number, error: unknown): HttpErrorResponse {
	return new HttpErrorResponse({ status, error });
}

describe("toHttpParams", () => {
	it("drops undefined, null and empty strings but keeps 0 and false", () => {
		const params = toHttpParams({ a: undefined, b: null, c: "", d: 0, e: false, f: "x" });
		expect(params.keys().sort()).toEqual(["d", "e", "f"]);
		expect(params.get("d")).toBe("0");
		expect(params.get("e")).toBe("false");
	});

	it("joins arrays with commas and skips empty arrays", () => {
		const params = toHttpParams({ tags: ["a", "b"], none: [] });
		expect(params.get("tags")).toBe("a,b");
		expect(params.has("none")).toBe(false);
	});
});

describe("error helpers", () => {
	it("reads the server code, falling back to the error name", () => {
		expect(
			apiErrorCode(httpError(400, { error: "BAD", message: "m", code: "NO_PROFILE_PICTURE" })),
		).toBe("NO_PROFILE_PICTURE");
		expect(apiErrorCode(httpError(400, { error: "BAD", message: "m" }))).toBe("BAD");
	});

	it("has no code for bodies that are not API errors, or for other errors", () => {
		expect(apiErrorCode(httpError(500, "<html>"))).toBeNull();
		expect(apiErrorCode(httpError(500, { error: 1, message: "m" }))).toBeNull();
		expect(apiErrorCode(httpError(500, { error: "x" }))).toBeNull();
		expect(apiErrorCode(httpError(500, null))).toBeNull();
		expect(apiErrorCode(new Error("x"))).toBeNull();
	});

	it("shows the server message when there is one", () => {
		expect(apiErrorMessage(httpError(422, { error: "E", message: "Email taken" }))).toBe(
			"Email taken",
		);
	});

	it("says the server is unreachable on status 0", () => {
		expect(apiErrorMessage(httpError(0, null))).toMatch(/cannot be reached/);
	});

	it("uses the fallback for anything else", () => {
		expect(apiErrorMessage(httpError(500, "boom"))).toBe("Something went wrong. Please try again.");
		expect(apiErrorMessage(httpError(500, { error: "E", message: "" }), "custom")).toBe("custom");
		expect(apiErrorMessage(new Error("x"), "custom")).toBe("custom");
	});

	it("reports the HTTP status only for HTTP errors", () => {
		expect(apiStatus(httpError(404, null))).toBe(404);
		expect(apiStatus(new Error("x"))).toBeNull();
	});
});

describe("Api", () => {
	let api: Api;
	let http: HttpTestingController;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [provideHttpClient(), provideHttpClientTesting()],
		});
		api = TestBed.inject(Api);
		http = TestBed.inject(HttpTestingController);
	});

	afterEach(() => http.verify());

	it("sends GET with query params and credentials", async () => {
		const result = api.get<{ ok: boolean }>("/things", { page: 2, q: "", tags: ["a", "b"] });
		const req = await expectRequest(http, "GET", `${environment.apiUrl}/things`);
		expect(req.request.params.toString()).toBe("page=2&tags=a,b");
		expect(req.request.withCredentials).toBe(true);
		req.flush({ ok: true });
		expect(await result).toEqual({ ok: true });
	});

	it("sends bodies with POST, PUT and PATCH", async () => {
		for (const [method, call] of [
			["POST", () => api.post("/x", { a: 1 })],
			["PUT", () => api.put("/x", { a: 1 })],
			["PATCH", () => api.patch("/x", { a: 1 })],
		] as const) {
			const result = call();
			const req = await expectRequest(http, method, `${environment.apiUrl}/x`);
			expect(req.request.body).toEqual({ a: 1 });
			expect(req.request.withCredentials).toBe(true);
			req.flush({});
			await result;
		}
	});

	it("defaults the body to an empty object", async () => {
		const result = api.post("/x");
		const req = await expectRequest(http, "POST", `${environment.apiUrl}/x`);
		expect(req.request.body).toEqual({});
		req.flush({});
		await result;
	});

	it("sends DELETE with credentials", async () => {
		const result = api.delete("/x/1");
		const req = await expectRequest(http, "DELETE", `${environment.apiUrl}/x/1`);
		expect(req.request.withCredentials).toBe(true);
		req.flush({});
		await result;
	});

	it("rejects with the HttpErrorResponse on failure", async () => {
		const result = api.get("/x");
		const req = await expectRequest(http, "GET", `${environment.apiUrl}/x`);
		req.flush({ error: "E", message: "nope" }, { status: 403, statusText: "Forbidden" });
		await expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
	});

	describe("mediaUrl", () => {
		it("returns null for empty values", () => {
			expect(api.mediaUrl(null)).toBeNull();
			expect(api.mediaUrl(undefined)).toBeNull();
			expect(api.mediaUrl("")).toBeNull();
		});

		it("leaves absolute URLs alone", () => {
			expect(api.mediaUrl("https://cdn.example/a.jpg")).toBe("https://cdn.example/a.jpg");
			expect(api.mediaUrl("http://cdn.example/a.jpg")).toBe("http://cdn.example/a.jpg");
		});

		it("prefixes paths with the public API URL, with or without a leading slash", () => {
			expect(api.mediaUrl("/uploads/a.jpg")).toBe(`${environment.apiUrl}/uploads/a.jpg`);
			expect(api.mediaUrl("uploads/a.jpg")).toBe(`${environment.apiUrl}/uploads/a.jpg`);
		});
	});
});

describe("Api on the server", () => {
	it("calls the internal API URL during SSR but keeps media URLs public", () => {
		TestBed.configureTestingModule({
			providers: [
				provideHttpClient(),
				provideHttpClientTesting(),
				{ provide: PLATFORM_ID, useValue: "server" },
			],
		});
		const api = TestBed.inject(Api);
		expect(api.baseUrl).toBe(environment.serverApiUrl);
		expect(api.url("/a")).toBe(`${environment.serverApiUrl}/a`);
		expect(api.mediaUrl("/uploads/a.jpg")).toBe(`${environment.apiUrl}/uploads/a.jpg`);
	});
});
