import { eq } from "drizzle-orm";
import { db, schema } from "./db";

export type ScrapeRunOpener = { runId: number };

export async function openRun(sourceId: number): Promise<ScrapeRunOpener> {
  const inserted = await db
    .insert(schema.marketingScrapeRuns)
    .values({ sourceId, status: "running" })
    .returning({ id: schema.marketingScrapeRuns.id });
  const id = inserted[0]?.id;
  if (id == null) throw new Error("failed to open scrape run");
  return { runId: id };
}

export async function closeRunSuccess(
  runId: number,
  counts: { fetched: number; inserted: number; skippedDedup: number },
): Promise<void> {
  await db
    .update(schema.marketingScrapeRuns)
    .set({
      status: "success",
      completedAt: new Date(),
      itemsFetched: counts.fetched,
      itemsInserted: counts.inserted,
      itemsSkippedDedup: counts.skippedDedup,
    })
    .where(eq(schema.marketingScrapeRuns.id, runId));
}

export async function closeRunFailure(
  runId: number,
  error: unknown,
): Promise<void> {
  await db
    .update(schema.marketingScrapeRuns)
    .set({
      status: "failed",
      completedAt: new Date(),
      errorMessage: error instanceof Error ? error.message : String(error),
    })
    .where(eq(schema.marketingScrapeRuns.id, runId));
}
