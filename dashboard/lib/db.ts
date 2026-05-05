import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../../src/db/schema";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set. Copy .env.local.example to .env.local.");
}

const pool = new Pool({ connectionString: databaseUrl, max: 5 });
export const db = drizzle(pool, { schema });
export { schema };
