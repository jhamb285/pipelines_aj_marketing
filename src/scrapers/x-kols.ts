// X (Twitter) KOL scraper — Apify.
// Spec §3.2.I. Actor: apidojo/twitter-scraper-lite.
// Includes replies + quote tweets.

import { isNotNull } from "drizzle-orm";
import { ApifyBudgetExceeded, callApifyActor } from "../lib/apify";
import { db, schema } from "../lib/db";
import { contentHash } from "../lib/hash";
import { insertRawItems, type InsertCounts, type RawItemInput } from "../lib/insert-items";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSince } from "../lib/since";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

const ACTOR_ID = "apidojo/twitter-scraper-lite";

// Shape per apidojo/twitter-scraper-lite (verified against payload in DB)
type Tweet = {
  id: string;
  url: string;
  twitterUrl?: string;
  text: string;
  fullText?: string;
  lang?: string;
  type?: string;
  author?: { userName?: string; name?: string; id?: string };
  createdAt?: string;
  likeCount?: number;
  retweetCount?: number;
  replyCount?: number;
  quoteCount?: number;
  bookmarkCount?: number;
  viewCount?: number;
  isReply?: boolean;
  isQuote?: boolean;
  isRetweet?: boolean;
  isPinned?: boolean;
  retweet?: { author?: { userName?: string } };
  media?: Array<{ url?: string; media_url_https?: string }>;
};

export async function scrapeXKols(): Promise<InsertCounts> {
  const source = await getSourceBySlug("x_kols");
  if (!source) throw new Error("marketing_sources slug=x_kols missing");

  const { runId } = await openRun(source.id);
  try {
    const kols = await db
      .select()
      .from(schema.marketingKols)
      .where(isNotNull(schema.marketingKols.xHandle));

    if (kols.length === 0) {
      await closeRunSuccess(runId, { fetched: 0, inserted: 0, skippedDedup: 0 });
      return { fetched: 0, inserted: 0, skippedDedup: 0 };
    }

    const handles = kols
      .map((k) => k.xHandle?.replace(/^@/, ""))
      .filter((h): h is string => !!h);

    const handleToKolId = new Map<string, number>();
    for (const k of kols) {
      const h = k.xHandle?.replace(/^@/, "").toLowerCase();
      if (h) handleToKolId.set(h, k.id);
    }

    // 30 latest original tweets per handle. NO `includeReplies` — with it on,
    // the actor pulls reply chains that paginate deep into history (we saw
    // "page: 9" debug hits) and almost all fall outside our 30-day window
    // post-filter, leaving 0 ingested.
    const PER_HANDLE = 30;
    const since = await getSince("x_kols");
    const { items } = await callApifyActor(
      ACTOR_ID,
      {
        twitterHandles: handles,
        maxTweets: PER_HANDLE,
      },
      {
        // Expected: 30/handle × ~12 handles × ~$0.001/tweet = ~$0.36
        maxItems: handles.length * PER_HANDLE * 2,
        estimatedCostUsd: handles.length * 0.04,
        maxRuntimeSecs: 600,
      },
    );

    const tweets = items as unknown as Tweet[];
    // Filter retweets (the original tweet author isn't a tracked KOL) and
    // post-filter by date window since the actor's `start` param was unreliable.
    const filtered = tweets.filter((t) => {
      if (t.isRetweet) return false;
      if (t.createdAt) {
        const ts = new Date(t.createdAt);
        if (ts < since) return false;
      }
      return true;
    });

    const allItems: RawItemInput[] = filtered.map((t) => {
      const handle = t.author?.userName?.toLowerCase() ?? null;
      const text = (t.fullText ?? t.text ?? "").trim();
      return {
        externalId: t.id,
        externalUrl: t.url ?? t.twitterUrl ?? null,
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
          bookmarks: t.bookmarkCount ?? 0,
          views: t.viewCount ?? null,
          isReply: t.isReply ?? false,
          isQuote: t.isQuote ?? false,
        },
        imageUrls:
          t.media?.map((m) => m.url ?? m.media_url_https).filter((u): u is string => !!u) ??
          null,
        payload: t as unknown as Record<string, unknown>,
        kolId: handle ? handleToKolId.get(handle) ?? null : null,
      };
    });

    const counts = await insertRawItems(source.id, allItems);
    await closeRunSuccess(runId, counts);
    await markSourceRun(source.id);
    return counts;
  } catch (err) {
    if (err instanceof ApifyBudgetExceeded) {
      await closeRunFailure(runId, err);
      console.warn(`[x-kols] ${err.message} — skipping run`);
      return { fetched: 0, inserted: 0, skippedDedup: 0 };
    }
    await closeRunFailure(runId, err);
    throw err;
  }
}

if (import.meta.main) {
  const result = await scrapeXKols();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
