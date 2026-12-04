import { HttpClient, HttpParams } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { forkJoin, map, type Observable } from "rxjs";
import { environment } from "../../environments/environment";

/** One user on the map. The position is blurred server-side to about a kilometre. */
export interface UserMapPoint {
	id: string;
	name: string;
	age: number | null;
	fame_rating: number;
	online_status: boolean;
	main_photo_url: string | null;
	latitude: number;
	longitude: number;
}

export interface UsersMapResponse {
	data: UserMapPoint[];
	truncated: boolean;
}

export interface LatLngLiteral {
	latitude: number;
	longitude: number;
}

export interface MapBox {
	north: number;
	south: number;
	east: number;
	west: number;
}

type ProfileBody = { location?: LatLngLiteral | null } & { user?: { location?: LatLngLiteral | null } };

@Injectable({ providedIn: "root" })
export class UsersMapApi {
	private readonly http = inject(HttpClient);
	private readonly baseUrl = environment.apiUrl;

	/**
	 * Users inside the given boxes. A view that crosses the antimeridian arrives as two boxes;
	 * their results are merged.
	 */
	usersInBoxes(boxes: readonly MapBox[], limit: number): Observable<UsersMapResponse> {
		const requests = boxes.map((box) =>
			this.http.get<UsersMapResponse>(`${this.baseUrl}/users/map`, {
				params: new HttpParams({
					fromObject: {
						north: box.north.toFixed(6),
						south: box.south.toFixed(6),
						east: box.east.toFixed(6),
						west: box.west.toFixed(6),
						limit: String(limit),
					},
				}),
			}),
		);
		return forkJoin(requests).pipe(
			map((responses) => ({
				data: responses.flatMap((r) => r.data),
				truncated: responses.some((r) => r.truncated),
			})),
		);
	}

	/** The caller's stored (exact) position, from GET /users/profile. */
	ownLocation(): Observable<LatLngLiteral | null> {
		return this.http.get<ProfileBody>(`${this.baseUrl}/users/profile`).pipe(
			map((body) => {
				const location = body.user ? body.user.location : body.location;
				return location &&
					Number.isFinite(location.latitude) &&
					Number.isFinite(location.longitude)
					? { latitude: location.latitude, longitude: location.longitude }
					: null;
			}),
		);
	}

	/** Store a precise browser position as the caller's location. */
	saveOwnLocation(location: LatLngLiteral): Observable<unknown> {
		return this.http.patch(`${this.baseUrl}/users/profile`, {
			location: { latitude: location.latitude, longitude: location.longitude },
		});
	}

	photoUrl(path: string | null): string | null {
		if (!path) return null;
		if (/^https?:\/\//i.test(path)) return path;
		return encodeURI(`${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`);
	}
}
