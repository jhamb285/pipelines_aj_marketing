// Reddit scraper — pulls hot posts from each curated subreddit.
// Spec §3.1.C. Read-only via installed_client OAuth (no user creds).

import { REDDIT_MIN_SCORE, REDDIT_SUBREDDITS } from "../lib/config";
import { env } from "../lib/env";
import { contentHash } from "../lib/hash";
import { insertRawItems, type InsertCounts, type RawItemInput } from "../lib/insert-items";
import { getRedditToken } from "../lib/reddit-auth";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

type RedditPost = {
  id: string;
  name: string;
  permalink: string;
  url: string;
  title: string;
  selftext: string;
  author: string;
  subreddit: string;
  score: number;
  num_comments: number;
  upvote_ratio: number;
  created_utc: number;
  over_18: boolean;
  stickied: boolean;
};

type RedditListing = {
  data: { children: Array<{ data: RedditPost }> };
};

export async function scrapeReddit(): Promise<InsertCounts> {
  const source = await getSourceBySlug("reddit");
  if (!source) throw new Error("marketing_sources slug=reddit missing");

  const { runId } = await openRun(source.id);
  try {
    const token = await getRedditToken();
    const ua = env().REDDIT_USER_AGENT ?? "eaglytics-trend-ideation/0.1 by aj";
    const allItems: RawItemInput[] = [];

    for (const sub of REDDIT_SUBREDDITS) {
      const url = new URL(`https://oauth.reddit.com/r/${sub}/hot`);
      url.searchParams.set("limit", "25");
      const resp = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          "User-Agent": ua,
        },
      });
      if (!resp.ok) {
        // log + continue — one bad subreddit shouldn't kill the whole run
        console.warn(`[reddit] r/${sub} failed: ${resp.status}`);
        continue;
      }
      const data = (await resp.json()) as RedditListing;

      for (const child of data.data.children) {
        const p = child.data;
        if (p.over_18 || p.stickied) continue;
        if (p.score < REDDIT_MIN_SCORE) continue;

        const title = p.title.trim();
        const body = p.selftext.trim();
        allItems.push({
          externalId: p.name, // e.g. "t3_xxxxx"
          externalUrl: `https://reddit.com${p.permalink}`,
          contentHash: contentHash(`${title}\n${body}`),
          title,
          body,
          authorHandle: p.author,
          publishedAt: new Date(p.created_utc * 1000),
          metrics: {
            score: p.score,
            numComments: p.num_comments,
            upvoteRatio: p.upvote_ratio,
            subreddit: p.subreddit,
            externalLink: p.url,
          },
          payload: p as unknown as Record<string, unknown>,
        });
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
  const result = await scrapeReddit();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
