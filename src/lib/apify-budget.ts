import { gte, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { env } from "./env";

type BudgetCheck =
  | { allow: true; spentToday: number; cap: number }
  | { allow: false; reason: "daily-cap"; spentToday: number; cap: number };

export async function checkApifyBudget(): Promise<BudgetCheck> {
  const cap = env().APIFY_DAILY_USD_CAP;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const rows = await db
    .select({
      total: sql<string>`coalesce(sum(${schema.marketingApifyRuns.totalCostUsd}), 0)`,
    })
    .from(schema.marketingApifyRuns)
    .where(gte(schema.marketingApifyRuns.startedAt, since));

  const spentToday = Number(rows[0]?.total ?? 0);

  if (spentToday >= cap) {
    return { allow: false, reason: "daily-cap", spentToday, cap };
  }
  return { allow: true, spentToday, cap };
}
