import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { environment } from "../../environments/environment";
import { createdSockets, type FakeSocket, resetFakeSockets } from "../testing/fake-socket";
import { expectRequest, fail, makeJwt, respond } from "../testing/http";
import { AuthService } from "./auth";
import { SocketService } from "./socketio";
import { TokenStore } from "./token-store";

vi.mock("socket.io-client", async () => {
	const { fakeIo } = await import("../testing/fake-socket");
	return { io: fakeIo };
});

const api = (path: string) => `${environment.apiUrl}${path}`;
const jwt = makeJwt({ userId: "u1", username: "ada", exp: 9_999_999_999 });

describe("AuthService", () => {
	let auth: AuthService;
	let tokens: TokenStore;
	let http: HttpTestingController;
	let router: Router;

	beforeEach(() => {
		localStorage.clear();
		resetFakeSockets();
		TestBed.configureTestingModule({
			providers: [
				provideHttpClient(),
				provideHttpClientTesting(),
				provideRouter([{ path: "login", children: [] }]),
			],
		});
		auth = TestBed.inject(AuthService);
		tokens = TestBed.inject(TokenStore);
		http = TestBed.inject(HttpTestingController);
		router = TestBed.inject(Router);
	});

	afterEach(() => http.verify());

	it("logs in with email_or_username and stores the returned token", async () => {
		const done = auth.login("ada", "S3cret!pass");
		const req = await expectRequest(http, "POST", api("/auth/login"));
		expect(req.request.body).toEqual({ email_or_username: "ada", password: "S3cret!pass" });
		req.flush({ token: jwt });
		await done;
		expect(tokens.accessToken()).toBe(jwt);
		expect(tokens.userId()).toBe("u1");
	});

	it("keeps the user signed out when the login is refused", async () => {
		const done = auth.login("ada", "wrong");
		const assertion = expect(done).rejects.toMatchObject({ status: 401 });
		await fail(http, "POST", api("/auth/login"), 401);
		await assertion;
		expect(tokens.isLoggedIn()).toBe(false);
	});

	it("trades an OAuth code for a session", async () => {
		const done = auth.completeOAuth("one-time-code");
		const req = await respond(http, "POST", api("/auth/oauth/exchange"), { token: jwt });
		expect(req.request.body).toEqual({ code: "one-time-code" });
		await done;
		expect(tokens.userId()).toBe("u1");
	});

	it("does not store a token when the OAuth exchange fails", async () => {
		const done = auth.completeOAuth("bad");
		const assertion = expect(done).rejects.toBeDefined();
		await fail(http, "POST", api("/auth/oauth/exchange"), 400);
		await assertion;
		expect(tokens.accessToken()).toBeNull();
	});

	it("registers, resets and changes passwords against the right endpoints", async () => {
		const body = {
			username: "ada",
			email: "a@b.c",
			password: "x",
			first_name: "A",
			last_name: "L",
		} as unknown as Parameters<AuthService["register"]>[0];
		const registered = auth.register(body);
		expect((await respond(http, "POST", api("/auth/register"), { message: "ok" })).request.body).toEqual(
			body,
		);
		expect(await registered).toEqual({ message: "ok" });

		const reset = auth.requestPasswordReset("a@b.c");
		expect(
			(await respond(http, "POST", api("/auth/resetPassword"), { message: "sent" })).request.body,
		).toEqual({ email: "a@b.c" });
		await reset;

		const changed = auth.changePassword("tok", "NewPass1!");
		expect(
			(await respond(http, "POST", api("/auth/changePassword"), { message: "done" })).request.body,
		).toEqual({ token: "tok", newPassword: "NewPass1!" });
		await changed;
	});

	it("verifies an email with the token as a query parameter", async () => {
		const done = auth.verifyEmail("abc");
		const req = await respond(http, "GET", api("/auth/verifyEmail"), { message: "verified" });
		expect(req.request.params.get("token")).toBe("abc");
		expect(await done).toEqual({ message: "verified" });
	});

	describe("logout", () => {
		function signedInWithSockets(): FakeSocket[] {
			tokens.setToken(jwt);
			const sockets = TestBed.inject(SocketService);
			sockets.connect("/");
			sockets.connect("/chat");
			return [...createdSockets];
		}

		it("tells the server, then clears the token, closes sockets and goes to /login", async () => {
			const sockets = signedInWithSockets();
			const done = auth.logout();
			await respond(http, "POST", api("/auth/logout"));
			await done;
			expect(tokens.accessToken()).toBeNull();
			expect(localStorage.getItem("access_token")).toBeNull();
			expect(sockets.every((s) => s.disconnected)).toBe(true);
			expect(router.url).toBe("/login");
		});

		it("still ends the local session when the server fails", async () => {
			const sockets = signedInWithSockets();
			const done = auth.logout();
			await fail(http, "POST", api("/auth/logout"), 500);
			await done;
			expect(tokens.isLoggedIn()).toBe(false);
			expect(sockets.every((s) => s.disconnected)).toBe(true);
			expect(router.url).toBe("/login");
		});

		it("still ends the local session when the server is unreachable", async () => {
			signedInWithSockets();
			const done = auth.logout();
			const req = await expectRequest(http, "POST", api("/auth/logout"));
			req.error(new ProgressEvent("error"));
			await done;
			expect(tokens.isLoggedIn()).toBe(false);
			expect(router.url).toBe("/login");
		});
	});
});
