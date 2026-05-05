// Date-window helper for scrapers.
// First run (last_run_at NULL) → 30 days back.
// Incremental runs → since last successful run.
// Hard cap: never go further back than `fallbackDays` (user requirement: no >1mo of data on first run).

import { eq } from "drizzle-orm";
import { db, schema } from "./db";

const DEFAULT_FALLBACK_DAYS = 30;

export async function getSince(
  sourceSlug: string,
  fallbackDays = DEFAULT_FALLBACK_DAYS,
): Promise<Date> {
  const fallback = new Date(Date.now() - fallbackDays * 24 * 60 * 60 * 1000);

  const rows = await db
    .select()
    .from(schema.marketingSources)
    .where(eq(schema.marketingSources.slug, sourceSlug as never))
    .limit(1);
  const row = rows[0];

  if (!row?.lastRunAt) return fallback;
  // If last run was older than fallback, still cap at fallback.
  return row.lastRunAt > fallback ? row.lastRunAt : fallback;
}

export const FALLBACK_DAYS = DEFAULT_FALLBACK_DAYS;
