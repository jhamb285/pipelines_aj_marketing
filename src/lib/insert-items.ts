// Shared INSERT ON CONFLICT helper used by every scraper.
// Writes raw items, dedupes on (source_id, external_id), enqueues process jobs
// for the newly inserted rows.

import { db, schema } from "./db";
import { processQueue } from "./queues";

export type RawItemInput = {
  externalId: string;
  externalUrl: string | null;
  contentHash: string;
  title: string | null;
  body: string | null;
  authorHandle: string | null;
  publishedAt: Date | null;
  metrics: Record<string, unknown> | null;
  payload: Record<string, unknown> | null;
  imageUrls?: string[] | null;
  kolId?: number | null;
  // Phase A.6 — curated provenance. Set by the reels-curated scraper to mark
  // hand-vetted items that should dominate the topic pipeline.
  curated?: boolean;
  curationSource?: string | null;
};

export type InsertCounts = {
  fetched: number;
  inserted: number;
  skippedDedup: number;
};

export async function insertRawItems(
  sourceId: number,
  items: RawItemInput[],
): Promise<InsertCounts> {
  let inserted = 0;
  const newIds: number[] = [];

  for (const item of items) {
    const result = await db
      .insert(schema.marketingRawItems)
      .values({
        sourceId,
        kolId: item.kolId ?? null,
        externalId: item.externalId,
        externalUrl: item.externalUrl,
        contentHash: item.contentHash,
        title: item.title,
        body: item.body,
        authorHandle: item.authorHandle,
        publishedAt: item.publishedAt,
        metrics: item.metrics,
        payload: item.payload,
        imageUrls: item.imageUrls ?? null,
        curated: item.curated ?? false,
        curationSource: item.curationSource ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: schema.marketingRawItems.id });

    if (result.length > 0 && result[0]) {
      inserted++;
      newIds.push(result[0].id);
    }
  }

  if (newIds.length > 0) {
    const queue = processQueue();
    await queue.addBulk(
      newIds.map((rawItemId) => ({
        name: "process:item",
        data: { rawItemId },
      })),
    );
  }

  return {
    fetched: items.length,
    inserted,
    skippedDedup: items.length - inserted,
  };
}
