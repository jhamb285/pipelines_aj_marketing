// Curated reels sync — pulls AJ's hand-vetted reels from the reels-kg project
// (jhamb285/instagram_reels_analysis) into the marketing pipeline.
//
// Source: SQLite at $REELS_DB_PATH (default /opt/reels-kg/brain.sqlite on
// mediaos). Read-only — we never write back.
//
// Each reel becomes a marketing_raw_items row with:
//   - source_id     = the seeded `instagram_reels_curated` source
//   - curated       = true
//   - is_relevant   = true   (skip the processor — reels-kg already analyzed)
//   - metrics       = rich content-DNA from reels-kg (hook_text, post_type,
//                     categorization, content_category, etc.)
//
// Each reel's entities (from reel_entities + reel_edges) become
// marketing_extracted_entities rows with the rich type taxonomy
// (hook_pattern, aesthetic, narrative_arc, …) — extending the original
// 4-type set via migration 0006.
//
// Idempotent: re-runs upsert on (source_id, external_id) and skip-existing
// on (raw_item_id, entity_type, entity_value) for entities.

import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { REELS_DB_PATH } from "../lib/config";
import { db, schema } from "../lib/db";
import { emitEvent } from "../lib/events";
import {
  mapReelEntity,
  mapReelToRawItem,
  type ReelEntityRow,
  type ReelRow,
} from "../lib/reels-kg-mapper";
import {
  closeRunFailure,
  closeRunSuccess,
  openRun,
} from "../lib/scrape-runs";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

export async function scrapeReelsCurated(): Promise<{
  fetched: number;
  inserted: number;
  skippedDedup: number;
}> {
  const source = await getSourceBySlug("instagram_reels_curated");
  if (!source) throw new Error("marketing_sources slug=instagram_reels_curated missing");

  const { runId } = await openRun(source.id);
  try {
    const sqlite = openReelsDb();
    try {
      const reels = sqlite
        .prepare(
          `SELECT id, url, shortcode, display_name, local_path, duration_seconds,
                  categorization, analysis_json, content_hash, status, post_type,
                  image_count, hook_text, created_at, analyzed_at, indexed_at
             FROM reels
            WHERE status IN ('analyzed', 'extracted')`,
        )
        .all() as ReelRow[];

      console.log(`[reels] reels-kg DB has ${reels.length} reels (status=analyzed|extracted)`);

      let inserted = 0;
      let updated = 0;
      let entitiesInserted = 0;

      for (const reel of reels) {
        const mapped = mapReelToRawItem(reel);

        // Upsert raw item (set is_relevant=true since reels-kg already vetted).
        const existing = await db
          .select({ id: schema.marketingRawItems.id })
          .from(schema.marketingRawItems)
          .where(eq(schema.marketingRawItems.externalId, mapped.externalId))
          .limit(1);

        let rawItemId: number;
        if (existing[0]) {
          rawItemId = existing[0].id;
          await db
            .update(schema.marketingRawItems)
            .set({
              title: mapped.title,
              body: mapped.body,
              metrics: mapped.metrics,
              payload: mapped.payload,
              isRelevant: true,
              curated: true,
              curationSource: "reels_kg",
              processingStatus: "processed",
              processedAt: new Date(),
            })
            .where(eq(schema.marketingRawItems.id, rawItemId));
          updated++;
        } else {
          const ins = await db
            .insert(schema.marketingRawItems)
            .values({
              sourceId: source.id,
              externalId: mapped.externalId,
              externalUrl: mapped.externalUrl,
              contentHash: mapped.contentHash,
              title: mapped.title,
              body: mapped.body,
              authorHandle: mapped.authorHandle,
              publishedAt: mapped.publishedAt,
              metrics: mapped.metrics,
              payload: mapped.payload,
              imageUrls: mapped.imageUrls,
              isRelevant: true,
              isLeadSignal: false,
              relevanceReasoning: "Curated by reels-kg pipeline",
              curated: true,
              curationSource: "reels_kg",
              processingStatus: "processed",
              processedAt: new Date(),
            })
            .returning({ id: schema.marketingRawItems.id })
            .onConflictDoNothing();
          if (ins[0]) {
            rawItemId = ins[0].id;
            inserted++;
          } else {
            // Race — someone inserted between our select and insert. Re-fetch.
            const refetch = await db
              .select({ id: schema.marketingRawItems.id })
              .from(schema.marketingRawItems)
              .where(eq(schema.marketingRawItems.externalId, mapped.externalId))
              .limit(1);
            if (!refetch[0]) {
              console.warn(`[reels] reel ${mapped.externalId} insert returned 0 rows`);
              continue;
            }
            rawItemId = refetch[0].id;
            updated++;
          }
        }

        // Pull entities for this reel via reel_edges JOIN.
        const entities = sqlite
          .prepare(
            `SELECT e.id, e.name, e.entity_type, e.properties, e.mention_count,
                    edge.weight AS edge_weight, edge.context AS edge_context
               FROM reel_edges edge
               JOIN reel_entities e ON e.id = edge.target_id
              WHERE edge.source_type = 'reel'
                AND edge.target_type = 'entity'
                AND edge.source_id  = ?`,
          )
          .all(reel.id) as ReelEntityRow[];

        // Wipe & rewrite entity rows for this reel — keeps reels-kg as the
        // source of truth (re-running picks up edits/deletions cleanly).
        await db
          .delete(schema.marketingExtractedEntities)
          .where(eq(schema.marketingExtractedEntities.rawItemId, rawItemId));

        for (const er of entities) {
          const mappedE = mapReelEntity(er);
          if (!mappedE) continue;
          await db.insert(schema.marketingExtractedEntities).values({
            rawItemId,
            entityType: mappedE.entityType as never,
            entityValue: mappedE.entityValue,
            confidence: String(mappedE.confidence),
          });
          entitiesInserted++;
        }
      }

      console.log(
        `[reels] inserted=${inserted} updated=${updated} entities=${entitiesInserted}`,
      );

      await emitEvent({
        eventType: "reels.sync.success",
        actor: "scrapeReelsCurated",
        payload: {
          reelsTotal: reels.length,
          inserted,
          updated,
          entitiesInserted,
        },
      });

      const counts = {
        fetched: reels.length,
        inserted: inserted + updated,
        skippedDedup: 0,
      };
      await closeRunSuccess(runId, counts);
      await markSourceRun(source.id);
      return counts;
    } finally {
      sqlite.close();
    }
  } catch (err) {
    await closeRunFailure(runId, err);
    await emitEvent({
      eventType: "reels.sync.failure",
      actor: "scrapeReelsCurated",
      payload: { error: err instanceof Error ? err.message : String(err) },
    });
    throw err;
  }
}

function openReelsDb(): Database {
  if (!existsSync(REELS_DB_PATH)) {
    throw new Error(`reels-kg DB not found at ${REELS_DB_PATH} (override via REELS_DB_PATH env)`);
  }
  return new Database(REELS_DB_PATH, { readonly: true });
}

if (import.meta.main) {
  const result = await scrapeReelsCurated();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
