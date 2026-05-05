// X trends scraper — Apify.
// Spec §3.2.I. Actor: kaitoeasyapi/twitter-x-data-tweet-scraper.
// Searches by curated query set; lower-frequency than KOLs.

import { ApifyBudgetExceeded, callApifyActor } from "../lib/apify";
import { contentHash } from "../lib/hash";
import { insertRawItems, type InsertCounts, type RawItemInput } from "../lib/insert-items";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

// apidojo/twitter-scraper-lite supports searchTerms input — same actor we use
// for x_kols, so we know it auths/runs. Saves us from finding a separate trends actor.
const ACTOR_ID = "apidojo/twitter-scraper-lite";

const TREND_QUERIES = [
  "AI agency",
  "AI automation",
  "AI receptionist",
  "service business AI",
  "Digital employee",
  "n8n",
  "LangChain",
  "MCP server",
];

type Tweet = {
  id: string;
  url: string;
  text: string;
  fullText?: string;
  user?: { username?: string; name?: string };
  createdAt?: string;
  likeCount?: number;
  retweetCount?: number;
  replyCount?: number;
  quoteCount?: number;
  media?: Array<{ url: string }>;
};

export async function scrapeXTrends(): Promise<InsertCounts> {
  const source = await getSourceBySlug("x_trends");
  if (!source) throw new Error("marketing_sources slug=x_trends missing");

  const { runId } = await openRun(source.id);
  try {
    const MAX_ITEMS = 100;
    // DO NOT put maxItems in actor input — see x-kols.ts comment.
    const { items } = await callApifyActor(
      ACTOR_ID,
      {
        searchTerms: TREND_QUERIES,
      },
      {
        maxItems: MAX_ITEMS,
        estimatedCostUsd: 0.5,
        maxRuntimeSecs: 300,
      },
    );

    const tweets = items as unknown as Tweet[];
    const allItems: RawItemInput[] = tweets.map((t) => {
      const handle = t.user?.username?.toLowerCase() ?? null;
      const text = (t.fullText ?? t.text ?? "").trim();
      return {
        externalId: t.id,
        externalUrl: t.url,
        contentHash: contentHash(`${handle}\n${text}`),
        title: null,
        body: text,
        authorHandle: handle,
        publishedAt: t.createdAt ? new Date(t.createdAt) : null,
        metrics: {
          likes: t.likeCount ?? 0,
          retweets: t.retweetCount ?? 0,
          replies: t.replyCount ?? 0,
          quotes: t.quoteCount ?? 0,
          source: "x-trends-search",
        },
        imageUrls: t.media?.map((m) => m.url) ?? null,
        payload: t as unknown as Record<string, unknown>,
      };
    });

    const counts = await insertRawItems(source.id, allItems);
    await closeRunSuccess(runId, counts);
    await markSourceRun(source.id);
    return counts;
  } catch (err) {
    if (err instanceof ApifyBudgetExceeded) {
      await closeRunFailure(runId, err);
      console.warn(`[x-trends] ${err.message} — skipping run`);
      return { fetched: 0, inserted: 0, skippedDedup: 0 };
    }
    await closeRunFailure(runId, err);
    throw err;
  }
}

if (import.meta.main) {
  const result = await scrapeXTrends();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
