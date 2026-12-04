import type { HttpTestingController, TestRequest } from "@angular/common/http/testing";
import { vi } from "vitest";

/** Waits for a request that the code under test issues asynchronously, and returns it unflushed. */
export function expectRequest(
	http: HttpTestingController,
	method: string,
	url: string,
): Promise<TestRequest> {
	return vi.waitFor(() => http.expectOne((r) => r.method === method && r.url === url), {
		interval: 1,
	});
}

/** Waits for a request and answers it. */
export async function respond(
	http: HttpTestingController,
	method: string,
	url: string,
	body: object | string | null = {},
): Promise<TestRequest> {
	const req = await expectRequest(http, method, url);
	req.flush(body);
	return req;
}

/** Waits for a request and fails it with an HTTP error. */
export async function fail(
	http: HttpTestingController,
	method: string,
	url: string,
	status: number,
	body: object | string | null = { error: "ERR", message: "failed" },
): Promise<TestRequest> {
	const req = await expectRequest(http, method, url);
	req.flush(body, { status, statusText: "error" });
	return req;
}

/** A JWT-shaped string (the app only decodes it, never verifies it). */
export function makeJwt(payload: Record<string, unknown>): string {
	const b64 = (o: unknown) =>
		btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
	return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
}
