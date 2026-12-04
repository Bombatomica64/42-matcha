/**
 * Our own small query helper ("ORM"): CRUD and paginated lookups over one table.
 *
 * Safety rules:
 * - Values always travel as parameters ($1, $2, ...).
 * - Identifiers (column names, ORDER BY) never come from the caller as free text: every column a
 *   method touches must be listed in `columns`, and `ORDER BY` only accepts `sortableColumns`.
 *   Anything else throws (for writes/filters) or falls back to the default sort (for ORDER BY).
 */
import type { components, PaginatedResponse } from "@generated/typescript/api";
import { calculatePagination, createPaginatedResponse } from "@utils/pagination";
import type { Pool, QueryResult, QueryResultRow } from "pg";

type PaginationRequest = components["schemas"]["PaginationQuery"];
export type SortDirection = "ASC" | "DESC";
type Row<T> = T & QueryResultRow;

export interface BaseRepositoryConfig {
	/** Primary table name for this repository */
	tableName: string;
	/** Primary key column name (default: 'id') */
	primaryKey?: string;
	/** Real, caller-addressable columns of the table. Filters and writes are limited to these. */
	columns: readonly string[];
	/** Columns that are automatically managed (silently dropped from create/update) */
	autoManagedColumns?: readonly string[];
	/** Columns callers may sort by. Defaults to none besides `defaultOrderBy`. */
	sortableColumns?: readonly string[];
	/** Text columns matched with ILIKE in searchPaginated */
	defaultTextFields?: readonly string[];
	/** Default ordering column (must be one of `columns`) */
	defaultOrderBy?: string;
	/** Default ordering direction */
	defaultOrderDirection?: SortDirection;
}

export class InvalidColumnError extends Error {
	constructor(table: string, column: string) {
		super(`Unknown column "${column}" for table ${table}`);
		this.name = "InvalidColumnError";
	}
}

export abstract class BaseRepository<T> {
	protected pool: Pool;
	protected tableName: string;
	protected primaryKey: string;
	protected columns: ReadonlySet<string>;
	protected autoManagedColumns: ReadonlySet<string>;
	protected sortableColumns: ReadonlySet<string>;
	protected defaultTextFields: readonly string[];
	protected defaultOrderBy?: string;
	protected defaultOrderDirection: SortDirection;

	constructor(pool: Pool, config: BaseRepositoryConfig) {
		this.pool = pool;
		this.tableName = config.tableName;
		this.primaryKey = config.primaryKey ?? "id";
		this.columns = new Set([this.primaryKey, ...config.columns]);
		this.autoManagedColumns = new Set(
			config.autoManagedColumns ?? ["id", "created_at", "updated_at"],
		);
		this.sortableColumns = new Set([
			...(config.sortableColumns ?? []),
			...(config.defaultOrderBy ? [config.defaultOrderBy] : []),
		]);
		this.defaultTextFields = config.defaultTextFields ?? [];
		this.defaultOrderBy = config.defaultOrderBy;
		this.defaultOrderDirection = config.defaultOrderDirection ?? "DESC";

		for (const column of [...this.sortableColumns, ...this.defaultTextFields]) {
			this.assertColumn(column);
		}
	}

	/** Throw unless `column` is a declared column of this table. */
	protected assertColumn(column: string): string {
		if (!this.columns.has(column)) {
			throw new InvalidColumnError(this.tableName, column);
		}
		return column;
	}

	/** Build an `ORDER BY` clause from untrusted input, falling back to the default sort. */
	protected orderByClause(sort?: string, order?: string): string {
		const column = sort && this.sortableColumns.has(sort) ? sort : this.defaultOrderBy;
		if (!column) return "";
		const direction: SortDirection =
			order?.toLowerCase() === "asc"
				? "ASC"
				: order?.toLowerCase() === "desc"
					? "DESC"
					: this.defaultOrderDirection;
		return ` ORDER BY ${column} ${direction}`;
	}

	/** Entries of `data` whose value is defined, restricted to declared, non-managed columns. */
	private writableEntries(data: Partial<T>): Array<[string, unknown]> {
		return Object.entries(data as Record<string, unknown>).filter(([key, value]) => {
			if (value === undefined || this.autoManagedColumns.has(key)) return false;
			this.assertColumn(key);
			return true;
		});
	}

	/** WHERE conditions for equality criteria, parameters numbered from `startAt`. */
	private whereEquals(criteria: Partial<T>, startAt = 1): { clause: string; values: unknown[] } {
		const entries = Object.entries(criteria as Record<string, unknown>).filter(
			([, value]) => value !== undefined,
		);
		const clause = entries
			.map(([key], index) => `${this.assertColumn(key)} = $${index + startAt}`)
			.join(" AND ");
		return { clause, values: entries.map(([, value]) => value) };
	}

	async findById(id: string): Promise<T | null> {
		const result = await this.pool.query<Row<T>>(
			`SELECT * FROM ${this.tableName} WHERE ${this.primaryKey} = $1`,
			[id],
		);
		return result.rows[0] ?? null;
	}

	async findAll(limit?: number, offset?: number): Promise<T[]> {
		return this.findBy({}, limit, offset);
	}

	async findBy(criteria: Partial<T>, limit?: number, offset?: number): Promise<T[]> {
		const { clause, values } = this.whereEquals(criteria);
		let sql = `SELECT * FROM ${this.tableName}`;
		if (clause) sql += ` WHERE ${clause}`;
		if (limit !== undefined) {
			values.push(limit);
			sql += ` LIMIT $${values.length}`;
		}
		if (offset !== undefined) {
			values.push(offset);
			sql += ` OFFSET $${values.length}`;
		}
		const result = await this.pool.query<Row<T>>(sql, values);
		return result.rows;
	}

	async findOneBy(criteria: Partial<T>): Promise<T | null> {
		const [row] = await this.findBy(criteria, 1);
		return row ?? null;
	}

	async create(entity: Partial<T>): Promise<T> {
		const entries = this.writableEntries(entity);
		const columns = entries.map(([key]) => key).join(", ");
		const placeholders = entries.map((_, index) => `$${index + 1}`).join(", ");
		const result = await this.pool.query<Row<T>>(
			`INSERT INTO ${this.tableName} (${columns}) VALUES (${placeholders}) RETURNING *`,
			entries.map(([, value]) => value),
		);
		return result.rows[0];
	}

	/**
	 * Update a row by primary key. `null` clears a column; `undefined` leaves it alone.
	 * A `location` value is a GeoJSON Point object (or its JSON string).
	 */
	async update(id: string, updates: Partial<T>): Promise<T | null> {
		const entries = this.writableEntries(updates);
		if (entries.length === 0) return this.findById(id);

		const values: unknown[] = [id];
		const setClause = entries
			.map(([key, value]) => {
				if (key === "location" && value !== null) {
					values.push(typeof value === "string" ? value : JSON.stringify(value));
					return `location = ST_SetSRID(ST_GeomFromGeoJSON($${values.length}::text), 4326)::geography`;
				}
				values.push(value);
				return `${key} = $${values.length}`;
			})
			.join(", ");
		const touch = this.columns.has("updated_at") ? ", updated_at = NOW()" : "";

		const result = await this.pool.query<Row<T>>(
			`UPDATE ${this.tableName} SET ${setClause}${touch} WHERE ${this.primaryKey} = $1 RETURNING *`,
			values,
		);
		return result.rows[0] ?? null;
	}

	async delete(id: string): Promise<boolean> {
		const result = await this.pool.query(
			`DELETE FROM ${this.tableName} WHERE ${this.primaryKey} = $1`,
			[id],
		);
		return (result.rowCount ?? 0) > 0;
	}

	/** Run a hand-written, parameterised query. */
	async query<R extends QueryResultRow = QueryResultRow>(
		sql: string,
		params?: unknown[],
	): Promise<QueryResult<R>> {
		return this.pool.query<R>(sql, params);
	}

	async exists(criteria: Partial<T>): Promise<boolean> {
		return (await this.findOneBy(criteria)) !== null;
	}

	async count(criteria: Partial<T> = {}): Promise<number> {
		const { clause, values } = this.whereEquals(criteria);
		const result = await this.pool.query<{ count: string }>(
			`SELECT COUNT(*) AS count FROM ${this.tableName}${clause ? ` WHERE ${clause}` : ""}`,
			values,
		);
		return Number.parseInt(result.rows[0].count, 10);
	}

	async findAllPaginated(
		pagination: PaginationRequest,
		baseUrl: string,
	): Promise<PaginatedResponse<T>> {
		return this.searchPaginated({}, pagination, baseUrl);
	}

	/**
	 * Paginated search: text columns listed in `textFields` match with ILIKE %value%, the rest by
	 * equality. Sorting honours `pagination.sort` only when it is a sortable column.
	 */
	async searchPaginated(
		searchCriteria: Partial<T>,
		pagination: PaginationRequest,
		baseUrl: string,
		options: { textFields?: readonly string[] } = {},
	): Promise<PaginatedResponse<T>> {
		const { offset, limit, page } = calculatePagination(pagination);
		const textFields = options.textFields ?? this.defaultTextFields;

		const entries = Object.entries(searchCriteria as Record<string, unknown>).filter(
			([, value]) => value !== undefined,
		);
		const params: unknown[] = [];
		const conditions = entries.map(([key, value]) => {
			this.assertColumn(key);
			if (textFields.includes(key) && typeof value === "string") {
				params.push(`%${value}%`);
				return `${key} ILIKE $${params.length}`;
			}
			params.push(value);
			return `${key} = $${params.length}`;
		});
		const where = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";

		const countResult = await this.pool.query<{ total: string }>(
			`SELECT COUNT(*) AS total FROM ${this.tableName}${where}`,
			params,
		);
		const totalItems = Number.parseInt(countResult.rows[0].total, 10);

		const orderBy = this.orderByClause(pagination.sort, pagination.order);
		const dataParams = [...params, limit, offset];
		const result = await this.pool.query<Row<T>>(
			`SELECT * FROM ${this.tableName}${where}${orderBy} LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
			dataParams,
		);

		const queryParams: Record<string, string | number> = {};
		if (pagination.limit) queryParams.limit = pagination.limit;
		if (pagination.sort && this.sortableColumns.has(pagination.sort)) {
			queryParams.sort = pagination.sort;
		}
		if (pagination.order) queryParams.order = pagination.order;
		for (const [key, value] of entries) {
			if (typeof value === "string" || typeof value === "number") queryParams[key] = value;
		}

		return createPaginatedResponse(result.rows, totalItems, page, limit, baseUrl, queryParams);
	}
}
