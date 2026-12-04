import { isPlatformBrowser } from "@angular/common";
import { computed, Injectable, inject, PLATFORM_ID, signal } from "@angular/core";
import { jwtDecode } from "jwt-decode";

interface TokenPayload {
	userId: string;
	username: string;
	exp: number;
}

const TOKEN_KEY = "access_token";

function decode(token: string): TokenPayload | null {
	try {
		return jwtDecode<TokenPayload>(token);
	} catch {
		return null;
	}
}

/**
 * Holds the access token. It lives in localStorage so a reload keeps the session; the
 * long-lived refresh token is an httpOnly cookie that only the API can read.
 */
@Injectable({ providedIn: "root" })
export class TokenStore {
	private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
	private readonly token = signal<string | null>(this.readStored());

	private readonly payload = computed(() => {
		const token = this.token();
		return token ? decode(token) : null;
	});

	/** The signed-in user's id, or null. Signals the shell when the session starts or ends. */
	readonly userId = computed(() => this.payload()?.userId ?? null);
	readonly username = computed(() => this.payload()?.username ?? null);
	readonly isLoggedIn = computed(() => this.userId() !== null);

	private readStored(): string | null {
		if (!this.browser) return null;
		try {
			return localStorage.getItem(TOKEN_KEY);
		} catch {
			return null;
		}
	}

	/** The access token, or null if there is none. It may be expired: the interceptor refreshes it. */
	accessToken(): string | null {
		return this.token();
	}

	isExpired(): boolean {
		const exp = this.payload()?.exp;
		return exp === undefined || exp * 1000 <= Date.now();
	}

	setToken(token: string): void {
		this.token.set(token);
		if (!this.browser) return;
		try {
			localStorage.setItem(TOKEN_KEY, token);
		} catch {
			// Storage can be unavailable (private mode); the session then lasts for this tab.
		}
	}

	clear(): void {
		this.token.set(null);
		if (!this.browser) return;
		try {
			localStorage.removeItem(TOKEN_KEY);
		} catch {
			// Nothing stored.
		}
	}
}
