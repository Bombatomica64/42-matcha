import { isPlatformServer } from "@angular/common";
import { HttpClient, HttpErrorResponse, HttpParams } from "@angular/common/http";
import { Injectable, inject, PLATFORM_ID } from "@angular/core";
import { firstValueFrom } from "rxjs";
import { environment } from "../../environments/environment";
import type { ApiErrorBody } from "../../types/matcha";

export type QueryValue = string | number | boolean | null | undefined;
export type Query = Record<string, QueryValue | readonly string[]>;

/** Builds HttpParams, dropping empty values and joining arrays with commas. */
export function toHttpParams(query: Query): HttpParams {
	let params = new HttpParams();
	for (const [key, value] of Object.entries(query)) {
		if (value === undefined || value === null || value === "") continue;
		if (Array.isArray(value)) {
			if (value.length) params = params.set(key, value.join(","));
			continue;
		}
		params = params.set(key, String(value));
	}
	return params;
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
	return (
		typeof value === "object" &&
		value !== null &&
		"error" in value &&
		typeof value.error === "string" &&
		"message" in value &&
		typeof value.message === "string"
	);
}

/** The server's error code (e.g. NO_PROFILE_PICTURE), if any. */
export function apiErrorCode(err: unknown): string | null {
	if (err instanceof HttpErrorResponse && isApiErrorBody(err.error)) {
		return err.error.code ?? err.error.error ?? null;
	}
	return null;
}

/** A message that can be shown to the user. */
export function apiErrorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
	if (err instanceof HttpErrorResponse) {
		if (err.status === 0) return "The server cannot be reached. Check your connection.";
		if (isApiErrorBody(err.error) && err.error.message) return err.error.message;
	}
	return fallback;
}

export function apiStatus(err: unknown): number | null {
	return err instanceof HttpErrorResponse ? err.status : null;
}

/** Thin promise-based wrapper around HttpClient that knows the API base URL. */
@Injectable({ providedIn: "root" })
export class Api {
	private readonly http = inject(HttpClient);
	private readonly platformId = inject(PLATFORM_ID);

	get baseUrl(): string {
		return isPlatformServer(this.platformId) ? environment.serverApiUrl : environment.apiUrl;
	}

	url(path: string): string {
		return `${this.baseUrl}${path}`;
	}

	/** Absolute URL for a file served by the API under /uploads. */
	mediaUrl(path: string | null | undefined): string | null {
		if (!path) return null;
		if (/^https?:\/\//.test(path)) return path;
		return `${environment.apiUrl}${path.startsWith("/") ? "" : "/"}${path}`;
	}

	get<T>(path: string, query: Query = {}): Promise<T> {
		return firstValueFrom(
			this.http.get<T>(this.url(path), { params: toHttpParams(query), withCredentials: true }),
		);
	}

	post<T>(path: string, body: unknown = {}): Promise<T> {
		return firstValueFrom(this.http.post<T>(this.url(path), body, { withCredentials: true }));
	}

	put<T>(path: string, body: unknown = {}): Promise<T> {
		return firstValueFrom(this.http.put<T>(this.url(path), body, { withCredentials: true }));
	}

	patch<T>(path: string, body: unknown = {}): Promise<T> {
		return firstValueFrom(this.http.patch<T>(this.url(path), body, { withCredentials: true }));
	}

	delete<T>(path: string): Promise<T> {
		return firstValueFrom(this.http.delete<T>(this.url(path), { withCredentials: true }));
	}
}
