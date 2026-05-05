#!/usr/bin/env bun
// One-shot backfill orchestrator.
// Runs all enabled scrapers in priority order. Catches ApifyBudgetExceeded
// per-scraper so a single Apify cap-hit doesn't abort downstream free scrapers.
// Even mid-run, partial data already inserted via INSERT ON CONFLICT is preserved.

import { ApifyBudgetExceeded } from "../src/lib/apify";
import { scrapeGithub } from "../src/scrapers/github";
import { scrapeGoogleTrends } from "../src/scrapers/google-trends";
import { scrapeHn } from "../src/scrapers/hn";
import { scrapeInstagram } from "../src/scrapers/instagram";
import { scrapeLinkedin } from "../src/scrapers/linkedin";
import { scrapeProductHunt } from "../src/scrapers/product-hunt";
import { scrapeReddit } from "../src/scrapers/reddit";
import { scrapeRss } from "../src/scrapers/rss";
import { scrapeXKols } from "../src/scrapers/x-kols";
import { scrapeXTrends } from "../src/scrapers/x-trends";
import { scrapeYoutube } from "../src/scrapers/youtube";

type ScrapeStep = {
  name: string;
  fn: () => Promise<{ fetched: number; inserted: number; skippedDedup: number }>;
  apify: boolean;
  // If false, skip — used for sources with no API keys.
  enabled: boolean;
};

// Priority order: free first (always run), then Apify in signal-priority.
const STEPS: ScrapeStep[] = [
  // ── Free APIs ────────────────────────────────────────────────────────────────
  { name: "hn",            fn: scrapeHn,           apify: false, enabled: true },
  { name: "rss",           fn: scrapeRss,          apify: false, enabled: true },
  { name: "google_trends", fn: scrapeGoogleTrends, apify: false, enabled: true },
  { name: "youtube",       fn: scrapeYoutube,      apify: false, enabled: true },  // no-op if no channels
  { name: "github",        fn: scrapeGithub,       apify: false, enabled: false }, // needs GITHUB_PAT
  { name: "reddit",        fn: scrapeReddit,       apify: false, enabled: false }, // needs REDDIT_CLIENT_*
  { name: "product_hunt",  fn: scrapeProductHunt,  apify: false, enabled: false }, // needs PRODUCT_HUNT_TOKEN
  // ── Apify (priority order — highest signal first) ────────────────────────────
  { name: "x_kols",        fn: scrapeXKols,        apify: true,  enabled: true },
  { name: "linkedin",      fn: scrapeLinkedin,     apify: true,  enabled: true },
  { name: "instagram",     fn: scrapeInstagram,    apify: true,  enabled: true },
  { name: "x_trends",      fn: scrapeXTrends,      apify: true,  enabled: true },
];

type Summary = {
  name: string;
  status: "ok" | "skipped-disabled" | "skipped-budget" | "failed";
  fetched?: number;
  inserted?: number;
  skippedDedup?: number;
  error?: string;
  durationMs?: number;
};

const summary: Summary[] = [];

console.log("\n=== marketing ingestion backfill ===\n");

for (const step of STEPS) {
  if (!step.enabled) {
    console.log(`[skip-disabled] ${step.name}`);
    summary.push({ name: step.name, status: "skipped-disabled" });
    continue;
  }

  const start = Date.now();
  console.log(`\n[run] ${step.name}${step.apify ? " (apify)" : ""}…`);

  try {
    const counts = await step.fn();
    const durationMs = Date.now() - start;
    console.log(
      `[ok] ${step.name}: fetched=${counts.fetched} inserted=${counts.inserted} dedupSkipped=${counts.skippedDedup} ${(durationMs / 1000).toFixed(1)}s`,
    );
    summary.push({ name: step.name, status: "ok", ...counts, durationMs });
  } catch (err) {
    const durationMs = Date.now() - start;
    if (err instanceof ApifyBudgetExceeded && step.apify) {
      console.warn(
        `[skip-budget] ${step.name}: ${err.message} — continuing with other scrapers`,
      );
      summary.push({
        name: step.name,
        status: "skipped-budget",
        error: err.message,
        durationMs,
      });
      continue;
    }
    console.error(
      `[fail] ${step.name}: ${err instanceof Error ? err.message : String(err)}`,
    );
    summary.push({
      name: step.name,
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
      durationMs,
    });
    // Don't abort — one bad scraper shouldn't kill the rest
  }
}

console.log("\n=== BACKFILL SUMMARY ===");
console.table(
  summary.map((s) => ({
    source: s.name,
    status: s.status,
    fetched: s.fetched ?? "—",
    inserted: s.inserted ?? "—",
    dedupSkipped: s.skippedDedup ?? "—",
    seconds: s.durationMs ? (s.durationMs / 1000).toFixed(1) : "—",
    note: s.error ? s.error.slice(0, 60) : "",
  })),
);

const totalInserted = summary.reduce((a, s) => a + (s.inserted ?? 0), 0);
console.log(`\nTotal items inserted: ${totalInserted}`);
console.log("Process queue jobs are enqueued; run worker:process to drain.\n");
process.exit(0);
