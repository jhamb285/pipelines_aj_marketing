// Ingest worker — listens on marketing-ingest queue and dispatches
// by job name to the matching scraper.

import { emitEvent } from "../lib/events";
import { makeIngestWorker, type IngestJobData } from "../lib/queues";
import { scrapeGithub } from "../scrapers/github";
import { scrapeGoogleTrends } from "../scrapers/google-trends";
import { scrapeHn } from "../scrapers/hn";
import { scrapeInstagram } from "../scrapers/instagram";
import { scrapeLinkedin } from "../scrapers/linkedin";
import { scrapeProductHunt } from "../scrapers/product-hunt";
import { scrapeReddit } from "../scrapers/reddit";
import { scrapeReelsCurated } from "../scrapers/reels-curated";
import { scrapeRss } from "../scrapers/rss";
import { scrapeXKols } from "../scrapers/x-kols";
import { scrapeXTrends } from "../scrapers/x-trends";
import { scrapeYoutube } from "../scrapers/youtube";

type Scraper = () => Promise<{
  fetched: number;
  inserted: number;
  skippedDedup: number;
}>;

const scrapers: Record<string, Scraper> = {
  "ingest:github": scrapeGithub,
  "ingest:hn": scrapeHn,
  "ingest:reddit": scrapeReddit,
  "ingest:rss": scrapeRss,
  "ingest:product_hunt": scrapeProductHunt,
  "ingest:youtube": scrapeYoutube,
  "ingest:google_trends": scrapeGoogleTrends,
  "ingest:linkedin": scrapeLinkedin,
  "ingest:x_kols": scrapeXKols,
  "ingest:x_trends": scrapeXTrends,
  "ingest:instagram": scrapeInstagram,
  "ingest:instagram_reels_curated": scrapeReelsCurated,
};

async function dispatch(data: IngestJobData, jobName: string): Promise<void> {
  const scraper = scrapers[jobName];
  if (!scraper) {
    await emitEvent({
      eventType: "ingest.skip.unknown-job",
      actor: "ingest-runner",
      payload: { jobName, sourceId: data.sourceId },
    });
    return;
  }

  const start = Date.now();
  try {
    const result = await scraper();
    await emitEvent({
      eventType: "ingest.success",
      actor: jobName,
      payload: {
        sourceSlug: data.sourceSlug,
        sourceId: data.sourceId,
        durationMs: Date.now() - start,
        ...result,
      },
    });
  } catch (err) {
    await emitEvent({
      eventType: "ingest.failure",
      actor: jobName,
      payload: {
        sourceSlug: data.sourceSlug,
        sourceId: data.sourceId,
        error: err instanceof Error ? err.message : String(err),
      },
    });
    throw err;
  }
}

if (import.meta.main) {
  console.log("[ingest-runner] starting worker on marketing-ingest queue");
  const worker = makeIngestWorker<IngestJobData>(dispatch);
  worker.on("completed", (job) =>
    console.log(`[ingest-runner] ✓ ${job.name} source=${job.data.sourceSlug}`),
  );
  worker.on("failed", (job, err) =>
    console.error(
      `[ingest-runner] ✗ ${job?.name} source=${job?.data?.sourceSlug} err=${err.message}`,
    ),
  );
}
