import { eq } from "drizzle-orm";
import { db, schema } from "./db";

export type SourceRow = typeof schema.marketingSources.$inferSelect;

export async function getSourceBySlug(slug: SourceRow["slug"]): Promise<SourceRow | undefined> {
  const rows = await db
    .select()
    .from(schema.marketingSources)
    .where(eq(schema.marketingSources.slug, slug))
    .limit(1);
  return rows[0];
}

export async function markSourceRun(sourceId: number): Promise<void> {
  await db
    .update(schema.marketingSources)
    .set({ lastRunAt: new Date() })
    .where(eq(schema.marketingSources.id, sourceId));
}
