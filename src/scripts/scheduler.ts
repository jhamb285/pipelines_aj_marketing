// Scheduler — registers BullMQ repeatable jobs from marketing.marketing_sources.
// Run on startup; idempotent (BullMQ replaces matching repeatable keys by jobId).

import { eq } from "drizzle-orm";
import { db, schema } from "../lib/db";
import { ingestQueue, type IngestJobName } from "../lib/queues";

async function registerAll(): Promise<void> {
  const sources = await db
    .select()
    .from(schema.marketingSources)
    .where(eq(schema.marketingSources.enabled, true));

  if (sources.length === 0) {
    console.log("[scheduler] no enabled sources");
    return;
  }

  const queue = ingestQueue();
  for (const s of sources) {
    const jobName = `ingest:${s.slug}` as IngestJobName;
    await queue.add(
      jobName,
      { sourceId: s.id, sourceSlug: s.slug },
      {
        repeat: { every: s.cadenceMinutes * 60 * 1000 },
        jobId: `repeat:${s.slug}`,
      },
    );
    console.log(
      `[scheduler] registered ${jobName} every ${s.cadenceMinutes}min`,
    );
  }
}

if (import.meta.main) {
  await registerAll();
  console.log("[scheduler] done");
  process.exit(0);
}
