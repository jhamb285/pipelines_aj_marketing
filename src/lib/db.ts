import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as marketingSchema from "../db/schema";
import { env } from "./env";

let pool: Pool | undefined;

export function getPool(): Pool {
  if (!pool) {
    pool = new Pool({ connectionString: env().DATABASE_URL, max: 10 });
  }
  return pool;
}

export const db = drizzle(getPool(), { schema: marketingSchema });
export const schema = marketingSchema;
