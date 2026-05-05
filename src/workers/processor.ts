// Per-item processor — Phase 3.
// Listens on marketing-process queue. For each raw_item:
//   1. Idempotency: skip if processing_status != 'pending'
//   2. Build canonical text (title + body)
//   3. Gemini 2.5 Flash entity extraction → marketing_extracted_entities
//   4. Gemini embedding-001 (3072 dim) → marketing_embeddings
//   5. Mark processing_status='processed', processed_at=now()
//   6. Emit marketing_events row with cost_usd
//
// Errors → BullMQ retries 5×; final failure marks processing_status='failed'.

import { eq } from "drizzle-orm";
import { db, schema } from "../lib/db";
import { embed } from "../lib/gemini-embed";
import { extractEntities } from "../lib/gemini";
import { emitEvent } from "../lib/events";
import { makeProcessWorker, type ProcessJobData } from "../lib/queues";

async function process(data: ProcessJobData): Promise<void> {
  const { rawItemId } = data;
  const start = Date.now();

  const rows = await db
    .select()
    .from(schema.marketingRawItems)
    .where(eq(schema.marketingRawItems.id, rawItemId))
    .limit(1);

  const item = rows[0];
  if (!item) {
    await emitEvent({
      eventType: "process.skip.not-found",
      actor: "processor",
      payload: { rawItemId },
    });
    return;
  }

  if (item.processingStatus !== "pending") {
    return; // idempotent: another worker already processed it
  }

  const text = canonicalText(item.title, item.body);
  if (!text) {
    await db
      .update(schema.marketingRawItems)
      .set({ processingStatus: "skipped", processedAt: new Date() })
      .where(eq(schema.marketingRawItems.id, rawItemId));
    return;
  }

  let totalCost = 0;
  try {
    const { entities, usdCost: extractCost } = await extractEntities(text);
    totalCost += extractCost;

    const entityRows = [
      ...entities.people.map((v) => ({ entityType: "person" as const, entityValue: v })),
      ...entities.companies.map((v) => ({ entityType: "company" as const, entityValue: v })),
      ...entities.products.map((v) => ({ entityType: "product" as const, entityValue: v })),
      ...entities.concepts.map((v) => ({ entityType: "concept" as const, entityValue: v })),
    ];

    if (entityRows.length > 0) {
      await db.insert(schema.marketingExtractedEntities).values(
        entityRows.map((r) => ({
          rawItemId,
          entityType: r.entityType,
          entityValue: r.entityValue,
        })),
      );
    }

    const { embedding, model, usdCost: embedCost } = await embed(text);
    totalCost += embedCost;

    await db
      .insert(schema.marketingEmbeddings)
      .values({ rawItemId, embedding, model })
      .onConflictDoNothing();

    await db
      .update(schema.marketingRawItems)
      .set({
        processingStatus: "processed",
        processedAt: new Date(),
        isRelevant: entities.isRelevant,
        isLeadSignal: entities.isLeadSignal,
        relevanceReasoning: entities.reasoning,
      })
      .where(eq(schema.marketingRawItems.id, rawItemId));

    await emitEvent({
      eventType: "process.success",
      actor: "processor",
      payload: {
        rawItemId,
        sourceId: item.sourceId,
        durationMs: Date.now() - start,
        entityCount: entityRows.length,
        isRelevant: entities.isRelevant,
        isLeadSignal: entities.isLeadSignal,
      },
      costUsd: totalCost,
    });
  } catch (err) {
    await db
      .update(schema.marketingRawItems)
      .set({ processingStatus: "failed" })
      .where(eq(schema.marketingRawItems.id, rawItemId));

    await emitEvent({
      eventType: "process.failure",
      actor: "processor",
      payload: {
        rawItemId,
        sourceId: item.sourceId,
        error: err instanceof Error ? err.message : String(err),
      },
      costUsd: totalCost,
    });
    throw err; // re-raise so BullMQ counts the attempt
  }
}

function canonicalText(title: string | null, body: string | null): string {
  const parts = [title?.trim(), body?.trim()].filter(Boolean);
  return parts.join("\n\n");
}

if (import.meta.main) {
  console.log(`[processor] starting worker on ${process.name} queue`);
  const worker = makeProcessWorker<ProcessJobData>(process);
  worker.on("completed", (job) =>
    console.log(`[processor] ✓ rawItem=${job.data.rawItemId}`),
  );
  worker.on("failed", (job, err) =>
    console.error(
      `[processor] ✗ rawItem=${job?.data?.rawItemId} err=${err.message}`,
    ),
  );
}
