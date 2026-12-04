import {
	HttpClient,
	HttpErrorResponse,
	type HttpInterceptorFn,
	type HttpRequest,
} from "@angular/common/http";
import { inject } from "@angular/core";
import { Router } from "@angular/router";
import { catchError, finalize, map, type Observable, shareReplay, switchMap, throwError } from "rxjs";
import { environment } from "../../environments/environment";
import { TokenStore } from "../services/token-store";

/** Endpoints that never carry the access token and never trigger a refresh. */
const PUBLIC_AUTH = ["/auth/login", "/auth/register", "/auth/refresh", "/auth/resetPassword", "/auth/changePassword", "/auth/verifyEmail"];

function isApiRequest(req: HttpRequest<unknown>): boolean {
	return req.url.startsWith(environment.apiUrl) || req.url.startsWith(environment.serverApiUrl);
}

function isPublicAuth(req: HttpRequest<unknown>): boolean {
	return PUBLIC_AUTH.some((path) => req.url.includes(path));
}

function withToken(req: HttpRequest<unknown>, token: string | null): HttpRequest<unknown> {
	return token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
}

interface RefreshResponse {
	access_token: string;
}

/** One refresh at a time, shared by every request that got a 401 meanwhile. */
let refreshing: Observable<string> | null = null;

function refreshToken(http: HttpClient, store: TokenStore): Observable<string> {
	refreshing ??= http
		.post<RefreshResponse>(`${environment.apiUrl}/auth/refresh`, {}, { withCredentials: true })
		.pipe(
			map((res) => {
				store.setToken(res.access_token);
				return res.access_token;
			}),
			finalize(() => {
				refreshing = null;
			}),
			shareReplay(1),
		);
	return refreshing;
}

/**
 * Attaches the access token to API calls. On a 401 it refreshes the token once, using the
 * httpOnly refresh cookie, and retries; if that fails the session is over.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
	if (!isApiRequest(req) || isPublicAuth(req)) return next(req);

	const store = inject(TokenStore);
	const http = inject(HttpClient);
	const router = inject(Router);

	return next(withToken(req, store.accessToken())).pipe(
		catchError((err: unknown) => {
			if (!(err instanceof HttpErrorResponse) || err.status !== 401 || !store.isLoggedIn()) {
				return throwError(() => err);
			}
			return refreshToken(http, store).pipe(
				catchError(() => {
					store.clear();
					void router.navigateByUrl("/login");
					return throwError(() => err);
				}),
				switchMap((token) => next(withToken(req, token))),
			);
		}),
	);
};
