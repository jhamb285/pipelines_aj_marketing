// RSS scraper — feeds curated in src/lib/config.ts.
// Spec §3.1.D. Uses rss-parser. Applies per-feed category filter + 30-day window.

import Parser from "rss-parser";
import { RSS_FEEDS } from "../lib/config";
import { contentHash } from "../lib/hash";
import { insertRawItems, type InsertCounts, type RawItemInput } from "../lib/insert-items";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSince } from "../lib/since";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

// Some feeds (aifeed.dev, Neptune, Futurism) reject default-headered requests.
// Browser-like User-Agent + a permissive RSS Accept header fixes 403/406 cases
// while still being honest about who we are.
const parser: Parser = new Parser({
  timeout: 15000,
  headers: {
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/537.36 (KHTML, like Gecko) eaglytics-trend-ideation/0.1 Safari/537.36",
    Accept:
      "application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.1",
  },
});

export async function scrapeRss(): Promise<InsertCounts> {
  const source = await getSourceBySlug("rss");
  if (!source) throw new Error("marketing_sources slug=rss missing");

  const { runId } = await openRun(source.id);
  try {
    const since = await getSince("rss");
    const allItems: RawItemInput[] = [];

    for (const feed of RSS_FEEDS) {
      try {
        const parsed = await parser.parseURL(feed.url);
        for (const entry of parsed.items) {
          const link = entry.link?.trim();
          if (!link) continue;

          // Date cutoff
          const pubAt = entry.isoDate ? new Date(entry.isoDate) : null;
          if (pubAt && pubAt < since) continue;

          // Category filter (if configured)
          if (feed.categoryFilter && feed.categoryFilter.length > 0) {
            const cats = (entry.categories ?? [])
              .map((c) =>
                typeof c === "string" ? c.toLowerCase() : String(c).toLowerCase(),
              );
            const matches = feed.categoryFilter.some((f) =>
              cats.some((c) => c.includes(f.toLowerCase())),
            );
            if (!matches) continue;
          }

          const id = entry.guid?.trim() || link;
          const title = entry.title?.trim() ?? "";
          const body = (entry.contentSnippet || entry.content || "").trim();
          const author = entry.creator || entry.author || parsed.title || feed.name;

          allItems.push({
            externalId: id,
            externalUrl: link,
            contentHash: contentHash(`${title}\n${body}`),
            title,
            body,
            authorHandle: author,
            publishedAt: pubAt,
            metrics: {
              feedName: feed.name,
              feedUrl: feed.url,
              rss_track: feed.track,
              categories: entry.categories ?? [],
            },
            payload: entry as unknown as Record<string, unknown>,
          });
        }
      } catch (err) {
        console.warn(
          `[rss] feed failed: ${feed.name} (${feed.url}) — ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    const counts = await insertRawItems(source.id, allItems);
    await closeRunSuccess(runId, counts);
    await markSourceRun(source.id);
    return counts;
  } catch (err) {
    await closeRunFailure(runId, err);
    throw err;
  }
}

if (import.meta.main) {
  const result = await scrapeRss();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
