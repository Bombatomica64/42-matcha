import { env } from "node:process";
import { Pool } from "pg";
import { onShutdown } from "./utils/shutdown";

export const pool = new Pool({
	connectionString: env.DATABASE_URL,
});

onShutdown("pg pool", () => pool.end());
