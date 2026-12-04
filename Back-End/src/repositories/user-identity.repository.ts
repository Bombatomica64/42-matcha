import type { UserIdentity } from "@models/user-identity.entity";
import { BaseRepository } from "@orm/base-repository";
import type { Pool } from "pg";

export class UserIdentityRepository extends BaseRepository<UserIdentity> {
	constructor(pool: Pool) {
		super(pool, {
			tableName: "user_identities",
			primaryKey: "id",
			columns: ["user_id", "provider_id", "provider_user_id", "email", "profile", "created_at"],
			defaultTextFields: ["email", "provider_user_id"],
			defaultOrderBy: "created_at",
			defaultOrderDirection: "DESC",
		});
	}


	async listForUser(
		userId: string,
	): Promise<Array<UserIdentity & { provider_key: string; provider_name: string }>> {
		const query = `
      SELECT ui.*, ap.key as provider_key, ap.name as provider_name
      FROM user_identities ui
      JOIN auth_providers ap ON ap.id = ui.provider_id
      WHERE ui.user_id = $1
      ORDER BY ui.created_at DESC
    `;
		const result = await this.query(query, [userId]);
		return result.rows as Array<UserIdentity & { provider_key: string; provider_name: string }>;
	}
}
