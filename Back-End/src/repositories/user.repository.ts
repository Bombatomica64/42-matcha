import type { PaginatedResponse } from "@generated/typescript/api";
import type {
	GeoJsonPoint,
	User,
	UserCredentials,
	UserRecord,
	UserUpdate,
} from "@models/user.entity";
import { BaseRepository } from "@orm/base-repository";
import { createPaginatedResponse } from "@utils/pagination";
import type { Pool } from "pg";

/**
 * Columns of `users u` that are safe to load: never the password or a token. `location` comes
 * back as `{latitude, longitude}` or null, `fame_rating` as a number.
 */
export const USER_SAFE_COLUMNS = `
	u.id, u.username, u.email, u.birth_date, u.bio, u.first_name, u.last_name,
	u.activated, u.profile_complete, u.gender, u.sexual_orientation,
	CASE WHEN u.location IS NULL THEN NULL
		ELSE json_build_object(
			'latitude', ST_Y(u.location::geometry),
			'longitude', ST_X(u.location::geometry)
		)
	END AS location,
	u.location_manual, u.fame_rating::float8 AS fame_rating, u.last_seen, u.online_status,
	u.email_verified_at, u.likes_received_count, u.likes_given_count, u.views_count,
	u.matches_count, u.created_at, u.updated_at, u.google_id, u.university_id, u.auth_provider`;

/** The ordered photos (API shape) of user `u`, as a JSON array. */
export const USER_PHOTOS_JSON = `
	COALESCE((
		SELECT json_agg(json_build_object(
			'id', p.id,
			'user_id', p.user_id,
			'filename', p.filename,
			'image_url', '/' || ltrim(p.file_path, '/'),
			'file_size', p.file_size,
			'mime_type', p.mime_type,
			'is_main', p.is_primary,
			'display_order', p.display_order,
			'uploaded_at', p.created_at
		) ORDER BY p.display_order, p.created_at)
		FROM user_photos p WHERE p.user_id = u.id
	), '[]'::json)`;

/** The hashtag names of user `u`, as a JSON array. */
export const USER_HASHTAGS_JSON = `
	COALESCE((
		SELECT json_agg(h.name ORDER BY h.name)
		FROM user_hashtags uh JOIN hashtags h ON h.id = uh.hashtag_id
		WHERE uh.user_id = u.id
	), '[]'::json)`;

export const USER_DETAILS_COLUMNS = `${USER_SAFE_COLUMNS},
	${USER_HASHTAGS_JSON} AS hashtags,
	${USER_PHOTOS_JSON} AS photos`;

const USER_COLUMNS = [
	"username",
	"email",
	"birth_date",
	"password",
	"bio",
	"first_name",
	"last_name",
	"activated",
	"profile_complete",
	"gender",
	"sexual_orientation",
	"location",
	"location_manual",
	"fame_rating",
	"last_seen",
	"online_status",
	"email_verification_token",
	"email_verified_at",
	"password_reset_token",
	"password_reset_expires_at",
	"likes_received_count",
	"likes_given_count",
	"views_count",
	"matches_count",
	"created_at",
	"updated_at",
	"google_id",
	"university_id",
	"auth_provider",
] as const;

export type NewUser = Pick<
	UserRecord,
	"username" | "email" | "password" | "first_name" | "last_name" | "gender" | "sexual_orientation"
> &
	Partial<
		Pick<
			UserRecord,
			| "birth_date"
			| "bio"
			| "location_manual"
			| "email_verification_token"
			| "google_id"
			| "university_id"
			| "auth_provider"
			| "activated"
			| "email_verified_at"
		>
	> & { location?: GeoJsonPoint | null };

export class UserRepository extends BaseRepository<UserRecord> {
	constructor(pool: Pool) {
		super(pool, {
			tableName: "users",
			primaryKey: "id",
			columns: USER_COLUMNS,
			autoManagedColumns: ["id", "created_at", "updated_at"],
			sortableColumns: ["created_at", "username", "fame_rating"],
			defaultTextFields: ["first_name", "last_name", "username", "bio"],
			defaultOrderBy: "created_at",
			defaultOrderDirection: "DESC",
		});
	}

	private async findUserWhere(condition: string, value: string): Promise<User | null> {
		const result = await this.pool.query<User>(
			`SELECT ${USER_DETAILS_COLUMNS} FROM users u WHERE ${condition} = $1`,
			[value],
		);
		return result.rows[0] ?? null;
	}

	/** A user with photos and hashtags, without secrets. */
	async findUserById(id: string): Promise<User | null> {
		return this.findUserWhere("u.id", id);
	}

	async findUserByEmail(email: string): Promise<User | null> {
		return this.findUserWhere("u.email", email);
	}

	async findUserByUsername(username: string): Promise<User | null> {
		return this.findUserWhere("u.username", username);
	}

	/** Which of `email` / `username` already belong to someone (other than `exceptId`). */
	async findTaken(
		email: string | undefined,
		username: string | undefined,
		exceptId?: string,
	): Promise<{ email: boolean; username: boolean }> {
		const result = await this.pool.query<{ email: boolean; username: boolean }>(
			`SELECT
				EXISTS (SELECT 1 FROM users WHERE lower(email) = lower($1) AND id IS DISTINCT FROM $3::uuid) AS email,
				EXISTS (SELECT 1 FROM users WHERE username = $2 AND id IS DISTINCT FROM $3::uuid) AS username`,
			[email ?? null, username ?? null, exceptId ?? null],
		);
		return result.rows[0];
	}

	/** What the login flow needs, by email or username. */
	async findCredentials(emailOrUsername: string): Promise<UserCredentials | null> {
		const result = await this.pool.query<UserCredentials>(
			`SELECT id, username, password, activated, (location IS NOT NULL) AS has_location
			 FROM users WHERE email = $1 OR username = $1 LIMIT 1`,
			[emailOrUsername],
		);
		return result.rows[0] ?? null;
	}

	async findPasswordHash(id: string): Promise<string | null> {
		const result = await this.pool.query<{ password: string }>(
			"SELECT password FROM users WHERE id = $1",
			[id],
		);
		return result.rows[0]?.password ?? null;
	}

	/** Activate the account owning `token` and clear the token. Returns false for unknown tokens. */
	async consumeVerificationToken(token: string): Promise<boolean> {
		const result = await this.pool.query(
			`UPDATE users
			 SET activated = true, email_verified_at = NOW(), email_verification_token = NULL, updated_at = NOW()
			 WHERE email_verification_token = $1`,
			[token],
		);
		return (result.rowCount ?? 0) > 0;
	}

	async setPasswordResetToken(id: string, tokenHash: string, expiresAt: Date): Promise<void> {
		await this.pool.query(
			`UPDATE users SET password_reset_token = $2, password_reset_expires_at = $3, updated_at = NOW()
			 WHERE id = $1`,
			[id, tokenHash, expiresAt],
		);
	}

	/**
	 * Atomically consume a password-reset token: clear it and return the owner's id and username.
	 * Expired or unknown tokens return null. A second call with the same token returns null.
	 */
	async consumePasswordResetToken(
		tokenHash: string,
	): Promise<{ id: string; username: string } | null> {
		const result = await this.pool.query<{ id: string; username: string }>(
			`UPDATE users SET password_reset_token = NULL, password_reset_expires_at = NULL, updated_at = NOW()
			 WHERE password_reset_token = $1 AND password_reset_expires_at > NOW()
			 RETURNING id, username`,
			[tokenHash],
		);
		return result.rows[0] ?? null;
	}

	async setPassword(id: string, passwordHash: string): Promise<void> {
		await this.pool.query("UPDATE users SET password = $2, updated_at = NOW() WHERE id = $1", [
			id,
			passwordHash,
		]);
	}

	async createUser(data: NewUser): Promise<User> {
		const { location, ...rest } = data;
		const created = await this.create({
			...rest,
			location: location
				? `SRID=4326;POINT(${Number(location.coordinates[0])} ${Number(location.coordinates[1])})`
				: null,
			fame_rating: 0,
			online_status: false,
		});
		const user = await this.findUserById(created.id);
		if (!user) throw new Error("User vanished after insert");
		return user;
	}

	/** Update columns, then return the fresh user. `location` is a GeoJSON Point or null. */
	async updateUser(id: string, data: UserUpdate): Promise<User | null> {
		const { location, ...rest } = data;
		const updated = await this.update(id, {
			...rest,
			...(location !== undefined && {
				location: location === null ? null : JSON.stringify(location),
			}),
		});
		return updated ? this.findUserById(id) : null;
	}

	async setOnlineStatus(id: string, isOnline: boolean): Promise<void> {
		await this.pool.query("UPDATE users SET online_status = $2, last_seen = NOW() WHERE id = $1", [
			id,
			isOnline,
		]);
	}

	/** Text/age/gender/tag/radius search, excluding the caller and blocks in either direction. */
	async searchUsers(
		currentUserId: string,
		criteria: UserSearchCriteria,
	): Promise<PaginatedResponse<User>> {
		const page = Math.max(1, criteria.page ?? 1);
		const perPage = Math.min(Math.max(1, criteria.perPage ?? 10), 50);
		const params: unknown[] = [currentUserId];
		const conditions = [
			"u.activated = true",
			"u.id <> $1",
			`NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
				OR (b.blocker_id = u.id AND b.blocked_id = $1))`,
		];
		const add = (sql: (n: number) => string, value: unknown) => {
			params.push(value);
			conditions.push(sql(params.length));
		};
		if (criteria.query) {
			add(
				(n) =>
					`(u.first_name ILIKE $${n} OR u.last_name ILIKE $${n} OR u.username ILIKE $${n} OR u.bio ILIKE $${n})`,
				`%${criteria.query}%`,
			);
		}
		if (criteria.ageMin !== undefined) {
			add((n) => `EXTRACT(YEAR FROM AGE(u.birth_date)) >= $${n}`, criteria.ageMin);
		}
		if (criteria.ageMax !== undefined) {
			add((n) => `EXTRACT(YEAR FROM AGE(u.birth_date)) <= $${n}`, criteria.ageMax);
		}
		if (criteria.gender) add((n) => `u.gender = $${n}`, criteria.gender);
		if (criteria.interests && criteria.interests.length > 0) {
			add(
				(n) => `EXISTS (SELECT 1 FROM user_hashtags uh2 JOIN hashtags h2 ON uh2.hashtag_id = h2.id
					WHERE uh2.user_id = u.id AND h2.name = ANY($${n}))`,
				criteria.interests,
			);
		}
		if (criteria.location) {
			const { lat, lng, radius = 50 } = criteria.location;
			params.push(lng, lat, radius);
			const n = params.length;
			conditions.push(
				`ST_DWithin(u.location, ST_SetSRID(ST_MakePoint($${n - 2}, $${n - 1}), 4326)::geography, $${n} * 1000)`,
			);
		}
		const where = conditions.join(" AND ");

		const countResult = await this.pool.query<{ total: number }>(
			`SELECT COUNT(*)::int AS total FROM users u WHERE ${where}`,
			params,
		);
		const result = await this.pool.query<User>(
			`SELECT ${USER_DETAILS_COLUMNS} FROM users u WHERE ${where}
			 ORDER BY u.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
			[...params, perPage, (page - 1) * perPage],
		);
		return createPaginatedResponse(
			result.rows,
			countResult.rows[0].total,
			page,
			perPage,
			"/users/search",
		);
	}
}

export interface UserSearchCriteria {
	query?: string;
	ageMin?: number;
	ageMax?: number;
	gender?: string;
	location?: { lat: number; lng: number; radius?: number };
	interests?: string[];
	page?: number;
	perPage?: number;
}
