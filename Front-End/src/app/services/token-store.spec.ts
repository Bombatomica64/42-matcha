import { PLATFORM_ID } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { makeJwt } from "../testing/http";
import { TokenStore } from "./token-store";

const future = () => Math.floor(Date.now() / 1000) + 3600;
const past = () => Math.floor(Date.now() / 1000) - 10;

function store(platform = "browser"): TokenStore {
	TestBed.resetTestingModule();
	TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: platform }] });
	return TestBed.inject(TokenStore);
}

describe("TokenStore", () => {
	beforeEach(() => localStorage.clear());
	afterEach(() => vi.restoreAllMocks());

	it("starts signed out", () => {
		const tokens = store();
		expect(tokens.accessToken()).toBeNull();
		expect(tokens.isLoggedIn()).toBe(false);
		expect(tokens.userId()).toBeNull();
		expect(tokens.isExpired()).toBe(true);
	});

	it("exposes the user from the token and persists it", () => {
		const tokens = store();
		const jwt = makeJwt({ userId: "u1", username: "ada", exp: future() });
		tokens.setToken(jwt);
		expect(tokens.accessToken()).toBe(jwt);
		expect(tokens.userId()).toBe("u1");
		expect(tokens.username()).toBe("ada");
		expect(tokens.isLoggedIn()).toBe(true);
		expect(tokens.isExpired()).toBe(false);
		expect(localStorage.getItem("access_token")).toBe(jwt);
	});

	it("restores the session after a reload", () => {
		localStorage.setItem(
			"access_token",
			makeJwt({ userId: "u2", username: "bob", exp: future() }),
		);
		expect(store().userId()).toBe("u2");
	});

	it("reports an expired token as expired but still returns it for the refresh interceptor", () => {
		const tokens = store();
		const jwt = makeJwt({ userId: "u1", username: "ada", exp: past() });
		tokens.setToken(jwt);
		expect(tokens.isExpired()).toBe(true);
		expect(tokens.accessToken()).toBe(jwt);
	});

	it("treats a malformed token as no user", () => {
		const tokens = store();
		tokens.setToken("not-a-jwt");
		expect(tokens.userId()).toBeNull();
		expect(tokens.isLoggedIn()).toBe(false);
		expect(tokens.isExpired()).toBe(true);
	});

	it("clears memory and storage", () => {
		const tokens = store();
		tokens.setToken(makeJwt({ userId: "u1", username: "ada", exp: future() }));
		tokens.clear();
		expect(tokens.accessToken()).toBeNull();
		expect(tokens.isLoggedIn()).toBe(false);
		expect(localStorage.getItem("access_token")).toBeNull();
	});

	it("keeps the session in memory when storage throws", () => {
		const deny = () => {
			throw new Error("denied");
		};
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(deny);
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(deny);
		vi.spyOn(Storage.prototype, "removeItem").mockImplementation(deny);
		const tokens = store();
		expect(tokens.accessToken()).toBeNull();
		const jwt = makeJwt({ userId: "u1", username: "ada", exp: future() });
		expect(() => tokens.setToken(jwt)).not.toThrow();
		expect(tokens.userId()).toBe("u1");
		expect(() => tokens.clear()).not.toThrow();
		expect(tokens.userId()).toBeNull();
	});

	it("never touches localStorage on the server", () => {
		localStorage.setItem("access_token", makeJwt({ userId: "u9", username: "x", exp: future() }));
		const tokens = store("server");
		expect(tokens.accessToken()).toBeNull();
		tokens.setToken(makeJwt({ userId: "u1", username: "ada", exp: future() }));
		expect(tokens.userId()).toBe("u1");
		tokens.clear();
		expect(localStorage.getItem("access_token")).not.toBeNull();
	});
});
