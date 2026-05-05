#!/usr/bin/env bun
// One-shot: classify items where is_relevant IS NULL with Gemini.
// Updates is_relevant + is_lead_signal + relevance_reasoning in place.
// Does NOT re-embed, does NOT re-extract entities (those already exist for
// items already marked processed).
//
// Usage: bun run scripts/backfill-flags.ts [source_slug]
//   source_slug optional — defaults to all NULL-flag items.

import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "../src/lib/db";
import { extractEntities } from "../src/lib/gemini";

const sourceFilter = process.argv[2];
const CONCURRENCY = 8;

async function main() {
  const sources = await db.select().from(schema.marketingSources);
  const sourceById = new Map(sources.map((s) => [s.id, s.slug]));

  const where = sourceFilter
    ? and(
        isNull(schema.marketingRawItems.isRelevant),
        eq(schema.marketingRawItems.processingStatus, "processed"),
        eq(schema.marketingRawItems.sourceId,
           sources.find((s) => s.slug === sourceFilter)?.id ?? -1),
      )
    : and(
        isNull(schema.marketingRawItems.isRelevant),
        eq(schema.marketingRawItems.processingStatus, "processed"),
      );

  const countR = (await db.execute(sql`
    SELECT count(*)::int AS c FROM marketing.marketing_raw_items
    WHERE is_relevant IS NULL AND processing_status='processed'
    ${sourceFilter ? sql`AND source_id = (SELECT id FROM marketing.marketing_sources WHERE slug=${sourceFilter})` : sql``}
  `)) as unknown as { rows: { c: number }[] };
  const c = countR.rows[0]?.c ?? 0;
  console.log(`[backfill-flags] ${c} items to classify${sourceFilter ? ` (source=${sourceFilter})` : ""}`);
  if (c === 0) {
    console.log("nothing to do");
    process.exit(0);
  }

  const rows = await db.select().from(schema.marketingRawItems).where(where);
  console.log(`[backfill-flags] loaded ${rows.length} rows`);

  let processed = 0;
  let cost = 0;
  const start = Date.now();

  // Concurrency control via worker pool
  const queue = [...rows];
  async function worker(): Promise<void> {
    while (queue.length > 0) {
      const item = queue.shift();
      if (!item) break;
      const text = canonical(item.title, item.body);
      if (!text) {
        await db.update(schema.marketingRawItems)
          .set({ isRelevant: false, isLeadSignal: false, relevanceReasoning: "(empty body — skipped)" })
          .where(eq(schema.marketingRawItems.id, item.id));
        processed++;
        continue;
      }
      try {
        const { entities, usdCost } = await extractEntities(text);
        cost += usdCost;
        await db.update(schema.marketingRawItems)
          .set({
            isRelevant: entities.isRelevant,
            isLeadSignal: entities.isLeadSignal,
            relevanceReasoning: entities.reasoning,
          })
          .where(eq(schema.marketingRawItems.id, item.id));
      } catch (err) {
        console.warn(`[backfill-flags] item=${item.id} ${sourceById.get(item.sourceId)} failed: ${err instanceof Error ? err.message : String(err)}`);
        await db.update(schema.marketingRawItems)
          .set({ isRelevant: false, isLeadSignal: false, relevanceReasoning: "(classify failed)" })
          .where(eq(schema.marketingRawItems.id, item.id));
      }
      processed++;
      if (processed % 100 === 0) {
        const rate = processed / ((Date.now() - start) / 1000);
        const eta = Math.round((rows.length - processed) / Math.max(rate, 0.1));
        console.log(`[backfill-flags] ${processed}/${rows.length} (${rate.toFixed(1)}/s, ETA ${eta}s, cost $${cost.toFixed(4)})`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log(`\n[backfill-flags] DONE — ${processed} classified in ${elapsed}s, total cost $${cost.toFixed(4)}`);
  process.exit(0);
}

function canonical(title: string | null, body: string | null): string {
  return [title?.trim(), body?.trim()].filter(Boolean).join("\n\n");
}

await main();
