import { HttpClient, HttpParams } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { map, type Observable } from "rxjs";
import { environment } from "../../environments/environment";

export type DateStatus = "pending" | "accepted" | "declined" | "cancelled";
export type DateScope = "upcoming" | "pending" | "past";
export type DateAction = "accept" | "decline" | "cancel";

export interface DateParticipant {
	id: string;
	name: string;
	main_photo_url: string | null;
}

export interface DateProposal {
	id: string;
	status: DateStatus;
	starts_at: string;
	place: string;
	note: string | null;
	created_at: string;
	responded_at: string | null;
	direction: "outgoing" | "incoming";
	proposer: DateParticipant;
	recipient: DateParticipant;
}

/** Exactly one of userId / chatRoomId identifies the other person. */
export type NewDateProposal = ({ userId: string } | { chatRoomId: string }) & {
	startsAt: string;
	place: string;
	note?: string;
};

export interface ApiError {
	error: string;
	message: string;
}

@Injectable({ providedIn: "root" })
export class DatesApi {
	private readonly http = inject(HttpClient);
	private readonly baseUrl = `${environment.apiUrl}/dates`;

	list(scope: DateScope): Observable<DateProposal[]> {
		return this.http
			.get<{ data: DateProposal[] }>(this.baseUrl, { params: new HttpParams().set("scope", scope) })
			.pipe(map((body) => body.data));
	}

	propose(input: NewDateProposal): Observable<DateProposal> {
		return this.http.post<DateProposal>(this.baseUrl, input);
	}

	act(id: string, action: DateAction): Observable<DateProposal> {
		return this.http.post<DateProposal>(
			`${this.baseUrl}/${encodeURIComponent(id)}/${action}`,
			{},
		);
	}

	photoUrl(path: string | null): string | null {
		if (!path) return null;
		if (/^https?:\/\//i.test(path)) return path;
		return encodeURI(`${environment.apiUrl}${path.startsWith("/") ? path : `/${path}`}`);
	}
}

/** The server's `{error, message}` body from an HttpErrorResponse, when there is one. */
export function apiErrorMessage(error: unknown, fallback: string): string {
	if (typeof error === "object" && error !== null && "error" in error) {
		const body = (error as { error: unknown }).error;
		if (typeof body === "object" && body !== null && "message" in body) {
			const message = (body as { message: unknown }).message;
			if (typeof message === "string" && message) return message;
		}
	}
	return fallback;
}
