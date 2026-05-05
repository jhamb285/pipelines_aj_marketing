// YouTube scraper — Data API v3 (free 10K units/day quota).
// Spec §3.1.F. Pulls latest uploads from KOL channels.
//
// Source `youtube` is DISABLED in marketing_sources until the KOL list locks.
// Channels resolved from marketing.marketing_kols.youtube_channel_id (non-null rows).

import { isNotNull } from "drizzle-orm";
import { db, schema } from "../lib/db";
import { env } from "../lib/env";
import { contentHash } from "../lib/hash";
import { insertRawItems, type InsertCounts, type RawItemInput } from "../lib/insert-items";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSince } from "../lib/since";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

type YtSearchItem = {
  id: { kind: string; videoId?: string };
  snippet: {
    publishedAt: string;
    channelId: string;
    title: string;
    description: string;
    channelTitle: string;
    thumbnails?: { high?: { url: string } };
  };
};

type YtSearchResponse = { items: YtSearchItem[] };

type YtVideoStats = {
  id: string;
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
  };
};

type YtVideosResponse = { items: YtVideoStats[] };

export async function scrapeYoutube(): Promise<InsertCounts> {
  const source = await getSourceBySlug("youtube");
  if (!source) throw new Error("marketing_sources slug=youtube missing");

  const { runId } = await openRun(source.id);
  try {
    const apiKey = env().YOUTUBE_API_KEY;
    if (!apiKey) throw new Error("YOUTUBE_API_KEY is not set");

    const kols = await db
      .select()
      .from(schema.marketingKols)
      .where(isNotNull(schema.marketingKols.youtubeChannelId));

    if (kols.length === 0) {
      // No channels yet — exit cleanly. Source is also disabled in seed.
      await closeRunSuccess(runId, { fetched: 0, inserted: 0, skippedDedup: 0 });
      return { fetched: 0, inserted: 0, skippedDedup: 0 };
    }

    const since = await getSince("youtube");
    const sinceIso = since.toISOString();

    const allItems: RawItemInput[] = [];
    for (const kol of kols) {
      const channelId = kol.youtubeChannelId;
      if (!channelId) continue;

      const url = new URL("https://www.googleapis.com/youtube/v3/search");
      url.searchParams.set("part", "snippet");
      url.searchParams.set("channelId", channelId);
      url.searchParams.set("type", "video");
      url.searchParams.set("order", "date");
      url.searchParams.set("publishedAfter", sinceIso);
      url.searchParams.set("maxResults", "10");
      url.searchParams.set("key", apiKey);

      const resp = await fetch(url);
      if (!resp.ok) {
        console.warn(`[youtube] channel=${channelId} failed: ${resp.status}`);
        continue;
      }
      const data = (await resp.json()) as YtSearchResponse;
      const videoIds = data.items
        .map((i) => i.id.videoId)
        .filter((v): v is string => !!v);

      // Fetch stats in one batch call
      const statsByVideoId = videoIds.length > 0
        ? await fetchVideoStats(videoIds, apiKey)
        : new Map<string, YtVideoStats["statistics"]>();

      for (const item of data.items) {
        const vid = item.id.videoId;
        if (!vid) continue;
        const stats = statsByVideoId.get(vid);
        const title = item.snippet.title.trim();
        const desc = item.snippet.description.trim();
        allItems.push({
          externalId: vid,
          externalUrl: `https://www.youtube.com/watch?v=${vid}`,
          contentHash: contentHash(`${title}\n${desc}`),
          title,
          body: desc,
          authorHandle: item.snippet.channelTitle,
          publishedAt: new Date(item.snippet.publishedAt),
          metrics: {
            channelId: item.snippet.channelId,
            channelTitle: item.snippet.channelTitle,
            views: stats?.viewCount ? Number(stats.viewCount) : null,
            likes: stats?.likeCount ? Number(stats.likeCount) : null,
            comments: stats?.commentCount ? Number(stats.commentCount) : null,
          },
          imageUrls: item.snippet.thumbnails?.high?.url
            ? [item.snippet.thumbnails.high.url]
            : null,
          payload: item as unknown as Record<string, unknown>,
          kolId: kol.id,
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

async function fetchVideoStats(
  videoIds: string[],
  apiKey: string,
): Promise<Map<string, YtVideoStats["statistics"]>> {
  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.searchParams.set("part", "statistics");
  url.searchParams.set("id", videoIds.join(","));
  url.searchParams.set("key", apiKey);

  const resp = await fetch(url);
  if (!resp.ok) {
    return new Map();
  }
  const data = (await resp.json()) as YtVideosResponse;
  const map = new Map<string, YtVideoStats["statistics"]>();
  for (const v of data.items) {
    map.set(v.id, v.statistics);
  }
  return map;
}

if (import.meta.main) {
  const result = await scrapeYoutube();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
