// Instagram scraper — Apify.
// Spec §3.2.J. Actor: apify/instagram-scraper.
// Captures carousels (image URLs only — no OCR yet) + reel metadata
// (caption + view count + audio + first comment — DO NOT transcribe).

import { isNotNull } from "drizzle-orm";
import { ApifyBudgetExceeded, callApifyActor } from "../lib/apify";
import { db, schema } from "../lib/db";
import { contentHash } from "../lib/hash";
import { insertRawItems, type InsertCounts, type RawItemInput } from "../lib/insert-items";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSince } from "../lib/since";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

const ACTOR_ID = "apify/instagram-scraper";

type IgPost = {
  id: string;
  shortCode: string;
  url: string;
  type: "Image" | "Video" | "Sidecar"; // Sidecar = carousel
  productType?: "clips" | "feed" | "igtv" | string; // "clips" = reel
  caption: string | null;
  ownerUsername: string;
  ownerFullName?: string;
  timestamp: string;
  likesCount?: number;
  commentsCount?: number;
  videoViewCount?: number;
  videoPlayCount?: number;
  displayUrl?: string;
  childPosts?: Array<{ displayUrl?: string }>;
  musicInfo?: { artistName?: string; songName?: string };
  firstComment?: string;
};

export async function scrapeInstagram(): Promise<InsertCounts> {
  const source = await getSourceBySlug("instagram");
  if (!source) throw new Error("marketing_sources slug=instagram missing");

  const { runId } = await openRun(source.id);
  try {
    const kols = await db
      .select()
      .from(schema.marketingKols)
      .where(isNotNull(schema.marketingKols.instagramHandle));

    if (kols.length === 0) {
      await closeRunSuccess(runId, { fetched: 0, inserted: 0, skippedDedup: 0 });
      return { fetched: 0, inserted: 0, skippedDedup: 0 };
    }

    const usernames = kols
      .map((k) => k.instagramHandle?.replace(/^@/, ""))
      .filter((h): h is string => !!h);

    const handleToKolId = new Map<string, number>();
    for (const k of kols) {
      const h = k.instagramHandle?.replace(/^@/, "").toLowerCase();
      if (h) handleToKolId.set(h, k.id);
    }

    const PER_PROFILE = 20;
    const maxItems = usernames.length * PER_PROFILE;
    const since = await getSince("instagram");
    const { items } = await callApifyActor(
      ACTOR_ID,
      {
        directUrls: usernames.map((u) => `https://www.instagram.com/${u}/`),
        resultsType: "posts",
        resultsLimit: PER_PROFILE,
        addParentData: false,
      },
      {
        maxItems,
        estimatedCostUsd: usernames.length * 0.35,
        maxRuntimeSecs: 600,
      },
    );

    const posts = (items as unknown as IgPost[]).filter((p) => {
      // Skip junk items (some Apify rows are status/info objects without ownerUsername)
      if (!p.ownerUsername || !p.id) return false;
      // Post-filter on timestamp; drop pre-30-day items
      const ts = p.timestamp ? new Date(p.timestamp) : null;
      return !ts || ts >= since;
    });
    const allItems: RawItemInput[] = posts.map((p) => {
      const handle = p.ownerUsername.toLowerCase();
      const caption = p.caption?.trim() ?? "";
      const isReel = p.productType === "clips" || p.type === "Video";
      const isCarousel = p.type === "Sidecar";

      const imageUrls = isCarousel
        ? (p.childPosts ?? [])
            .map((c) => c.displayUrl)
            .filter((u): u is string => !!u)
        : p.displayUrl
          ? [p.displayUrl]
          : [];

      return {
        externalId: p.id,
        externalUrl: p.url,
        contentHash: contentHash(`${handle}\n${caption}`),
        title: null,
        body: caption,
        authorHandle: handle,
        publishedAt: new Date(p.timestamp),
        metrics: {
          type: p.type,
          productType: p.productType,
          isReel,
          isCarousel,
          slideCount: imageUrls.length,
          likes: p.likesCount ?? 0,
          comments: p.commentsCount ?? 0,
          videoViews: p.videoViewCount ?? null,
          videoPlays: p.videoPlayCount ?? null,
          audio: p.musicInfo
            ? `${p.musicInfo.artistName ?? ""} — ${p.musicInfo.songName ?? ""}`.trim()
            : null,
          firstComment: p.firstComment ?? null,
        },
        imageUrls: imageUrls.length > 0 ? imageUrls : null,
        payload: p as unknown as Record<string, unknown>,
        kolId: handleToKolId.get(handle) ?? null,
      };
    });

    const counts = await insertRawItems(source.id, allItems);
    await closeRunSuccess(runId, counts);
    await markSourceRun(source.id);
    return counts;
  } catch (err) {
    if (err instanceof ApifyBudgetExceeded) {
      await closeRunFailure(runId, err);
      console.warn(`[instagram] ${err.message} — skipping run`);
      return { fetched: 0, inserted: 0, skippedDedup: 0 };
    }
    await closeRunFailure(runId, err);
    throw err;
  }
}

if (import.meta.main) {
  const result = await scrapeInstagram();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
