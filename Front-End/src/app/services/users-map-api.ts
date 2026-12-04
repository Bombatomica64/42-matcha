import { Injectable, inject } from "@angular/core";
import { Api } from "./api";
import { ProfileService } from "./profile";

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

/** Data for the users map (bonus). */
@Injectable({ providedIn: "root" })
export class UsersMapApi {
	private readonly api = inject(Api);
	private readonly profile = inject(ProfileService);

	/**
	 * Users inside the given boxes. A view that crosses the antimeridian arrives as two boxes;
	 * their results are merged.
	 */
	async usersInBoxes(boxes: readonly MapBox[], limit: number): Promise<UsersMapResponse> {
		const responses = await Promise.all(
			boxes.map((box) =>
				this.api.get<UsersMapResponse>("/users/map", {
					north: box.north.toFixed(6),
					south: box.south.toFixed(6),
					east: box.east.toFixed(6),
					west: box.west.toFixed(6),
					limit,
				}),
			),
		);
		return {
			data: responses.flatMap((r) => r.data),
			truncated: responses.some((r) => r.truncated),
		};
	}

	/** The caller's stored (exact) position, from GET /users/profile. */
	async ownLocation(): Promise<LatLngLiteral | null> {
		const { location } = await this.profile.load();
		return location && Number.isFinite(location.latitude) && Number.isFinite(location.longitude)
			? { latitude: location.latitude, longitude: location.longitude }
			: null;
	}

	/** Store a precise browser position as the caller's location. */
	saveOwnLocation(location: LatLngLiteral): Promise<void> {
		return this.profile.update({
			location: { latitude: location.latitude, longitude: location.longitude },
		});
	}
}
