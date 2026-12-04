/**
 * Validation of PATCH /users/profile. Accepts only the fields a user may edit; anything else
 * (fame_rating, counters, ids, password...) is a 400. Returns the columns to write.
 */
import type { Gender, GeoJsonPoint, SexualOrientation, UserUpdate } from "@models/user.entity";
import { HttpError } from "./http";
import { ValidationSchemas } from "./validation";

const EDITABLE = [
	"first_name",
	"last_name",
	"email",
	"bio",
	"gender",
	"sexual_orientation",
	"birth_date",
	"location",
] as const;

const GENDERS: readonly Gender[] = ["male", "female", "other"];
const ORIENTATIONS: readonly (SexualOrientation | "other")[] = [
	"heterosexual",
	"homosexual",
	"bisexual",
	"other",
];

export interface ProfileInputError {
	field: string;
	message: string;
}

function text(
	errors: ProfileInputError[],
	field: string,
	value: unknown,
	opts: { min: number; max: number },
): string | undefined {
	if (typeof value !== "string") {
		errors.push({ field, message: `${field} must be a string` });
		return undefined;
	}
	const trimmed = value.trim();
	if (trimmed.length < opts.min || trimmed.length > opts.max) {
		errors.push({ field, message: `${field} must be ${opts.min}-${opts.max} characters` });
		return undefined;
	}
	return trimmed;
}

function adultBirthDate(errors: ProfileInputError[], value: unknown): Date | undefined {
	const date =
		typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? new Date(value) : null;
	if (!date || Number.isNaN(date.getTime())) {
		errors.push({ field: "birth_date", message: "birth_date must be a date (YYYY-MM-DD)" });
		return undefined;
	}
	const eighteenYearsAgo = new Date();
	eighteenYearsAgo.setFullYear(eighteenYearsAgo.getFullYear() - 18);
	if (date > eighteenYearsAgo) {
		errors.push({ field: "birth_date", message: "You must be at least 18 years old" });
		return undefined;
	}
	if (date.getFullYear() < 1900) {
		errors.push({ field: "birth_date", message: "birth_date is too far in the past" });
		return undefined;
	}
	return date;
}

function point(errors: ProfileInputError[], value: unknown): GeoJsonPoint | undefined {
	if (typeof value === "object" && value !== null && "latitude" in value && "longitude" in value) {
		const { latitude, longitude } = value;
		if (
			typeof latitude === "number" &&
			typeof longitude === "number" &&
			Math.abs(latitude) <= 90 &&
			Math.abs(longitude) <= 180
		) {
			return { type: "Point", coordinates: [longitude, latitude] };
		}
	}
	errors.push({
		field: "location",
		message: "location must be { latitude: -90..90, longitude: -180..180 }",
	});
	return undefined;
}

/** Fields a full replacement (PUT) must contain; location stays optional. */
const REQUIRED_FOR_REPLACE = EDITABLE.filter((field) => field !== "location");

/**
 * Parse a profile update; throws HttpError(400) listing every problem. `replace` (PUT) requires
 * every editable field except location.
 */
export function parseProfileUpdate(body: unknown, opts: { replace?: boolean } = {}): UserUpdate {
	if (typeof body !== "object" || body === null || Array.isArray(body)) {
		throw new HttpError(400, "VALIDATION_ERROR", "Request body must be a JSON object");
	}
	const input = new Map(Object.entries(body));
	const errors: ProfileInputError[] = [];
	for (const key of input.keys()) {
		if (!(EDITABLE as readonly string[]).includes(key)) {
			errors.push({ field: key, message: `${key} cannot be changed here` });
		}
	}

	if (opts.replace) {
		for (const field of REQUIRED_FOR_REPLACE) {
			if (!input.has(field)) errors.push({ field, message: `${field} is required` });
		}
	}

	const update: UserUpdate = {};
	if (input.has("first_name")) {
		update.first_name = text(errors, "first_name", input.get("first_name"), { min: 1, max: 50 });
	}
	if (input.has("last_name")) {
		update.last_name = text(errors, "last_name", input.get("last_name"), { min: 1, max: 50 });
	}
	if (input.has("bio")) {
		update.bio = text(errors, "bio", input.get("bio"), { min: 0, max: 500 });
	}
	if (input.has("email")) {
		const email = text(errors, "email", input.get("email"), { min: 3, max: 100 });
		if (email !== undefined && !ValidationSchemas.validateEmail(email)) {
			errors.push({ field: "email", message: "Invalid email format" });
		} else {
			update.email = email;
		}
	}
	if (input.has("gender")) {
		const gender = GENDERS.find((g) => g === input.get("gender"));
		if (!gender) errors.push({ field: "gender", message: `gender must be ${GENDERS.join(", ")}` });
		update.gender = gender;
	}
	if (input.has("sexual_orientation")) {
		const orientation = ORIENTATIONS.find((o) => o === input.get("sexual_orientation"));
		if (!orientation) {
			errors.push({
				field: "sexual_orientation",
				message: `sexual_orientation must be ${ORIENTATIONS.join(", ")}`,
			});
		}
		// No preference ('other') is stored as bisexual: open to everyone.
		update.sexual_orientation = orientation === "other" ? "bisexual" : orientation;
	}
	if (input.has("birth_date")) {
		update.birth_date = adultBirthDate(errors, input.get("birth_date"));
	}
	if (input.has("location")) {
		const location = point(errors, input.get("location"));
		if (location) {
			update.location = location;
			update.location_manual = true;
		}
	}

	if (errors.length > 0) {
		throw new HttpError(400, "VALIDATION_ERROR", errors.map((e) => e.message).join("; "), {
			errors,
		});
	}
	return update;
}
