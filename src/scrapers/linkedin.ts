// LinkedIn KOL scraper — Apify.
// Spec §3.2.H. Actor: apimaestro/linkedin-profile-posts (recommended).
// Reads KOLs from marketing_kols where linkedin_handle IS NOT NULL.
// Captures posts + top comments. Flags high-value commenters (other KOLs).

import { isNotNull } from "drizzle-orm";
import { ApifyBudgetExceeded, callApifyActor } from "../lib/apify";
import { db, schema } from "../lib/db";
import { contentHash } from "../lib/hash";
import { insertRawItems, type InsertCounts, type RawItemInput } from "../lib/insert-items";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSince } from "../lib/since";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

const ACTOR_ID = "apimaestro/linkedin-profile-posts";

// Verified shape per apimaestro/linkedin-profile-posts response (Apr 2026)
type LiPost = {
  url: string;
  full_urn: string; // e.g. "urn:li:activity:7389..."
  urn?: { share_urn?: string; ugcPost_urn?: string; activity_urn?: string };
  text: string;
  post_type?: string; // 'original' | 'repost' | etc.
  author?: {
    username?: string;
    first_name?: string;
    last_name?: string;
    headline?: string;
    profile_url?: string;
    profile_picture?: string;
  };
  posted_at?: {
    date?: string;
    relative?: string;
    timestamp?: number;
  };
  stats?: {
    like?: number;
    love?: number;
    funny?: number;
    insight?: number;
    celebrate?: number;
    reposts?: number;
    comments?: number;
    total_reactions?: number;
  };
  media?: {
    url?: string;
    type?: string;
    images?: Array<{ url?: string }>;
  };
  comments?: Array<{
    author?: { username?: string; first_name?: string; last_name?: string };
    text?: string;
    reaction_count?: number;
  }>;
};

export async function scrapeLinkedin(): Promise<InsertCounts> {
  const source = await getSourceBySlug("linkedin");
  if (!source) throw new Error("marketing_sources slug=linkedin missing");

  const { runId } = await openRun(source.id);
  try {
    const kols = await db
      .select()
      .from(schema.marketingKols)
      .where(isNotNull(schema.marketingKols.linkedinHandle));

    if (kols.length === 0) {
      await closeRunSuccess(runId, { fetched: 0, inserted: 0, skippedDedup: 0 });
      return { fetched: 0, inserted: 0, skippedDedup: 0 };
    }

    const profileUrls = kols
      .map((k) => k.linkedinHandle)
      .filter((h): h is string => !!h)
      .map((h) =>
        h.startsWith("http") ? h : `https://www.linkedin.com/in/${h}/`,
      );

    // Build a slug → kol_id map. linkedin_handle in DB may be a full URL
    // (e.g. https://nz.linkedin.com/in/liamottley) or just a slug.
    const handleToKolId = new Map<string, number>();
    for (const k of kols) {
      if (!k.linkedinHandle) continue;
      const slug = extractLinkedinSlug(k.linkedinHandle);
      if (slug) handleToKolId.set(slug.toLowerCase(), k.id);
    }

    const PER_PROFILE = 30;
    const maxItems = profileUrls.length * PER_PROFILE;
    const since = await getSince("linkedin");
    const { items } = await callApifyActor(
      ACTOR_ID,
      {
        profileUrls,
        maxPostsPerProfile: PER_PROFILE,
      },
      {
        maxItems,
        estimatedCostUsd: profileUrls.length * 0.12, // spec said ~$0.10/profile
        maxRuntimeSecs: 600,
      },
    );

    const posts = (items as unknown as LiPost[]).filter((p) => {
      const ts = p.posted_at?.timestamp ? new Date(p.posted_at.timestamp) : null;
      return !ts || ts >= since;
    });
    const allItems: RawItemInput[] = posts.map((p) => {
      const text = p.text?.trim() ?? "";
      const handle = p.author?.username ?? null;
      // KOL match against linkedin_handle (which we store as full URL or slug).
      // Build a slug from handle for lookup.
      const kolId = handle ? handleToKolId.get(handle.toLowerCase()) ?? null : null;
      const publishedAt = p.posted_at?.timestamp ? new Date(p.posted_at.timestamp) : null;
      const fullName = [p.author?.first_name, p.author?.last_name].filter(Boolean).join(" ");
      const externalId = p.full_urn || p.urn?.activity_urn || p.url;
      const imageUrls: string[] = [];
      if (p.media?.images?.length) {
        for (const img of p.media.images) if (img.url) imageUrls.push(img.url);
      } else if (p.media?.url) {
        imageUrls.push(p.media.url);
      }
      return {
        externalId,
        externalUrl: p.url,
        contentHash: contentHash(`${handle}\n${text}`),
        title: null,
        body: text,
        authorHandle: handle,
        publishedAt,
        metrics: {
          reactions: p.stats?.total_reactions ?? p.stats?.like ?? 0,
          likes: p.stats?.like ?? 0, // alias for dashboard's metric column
          comments: p.stats?.comments ?? 0,
          shares: p.stats?.reposts ?? 0,
          postType: p.post_type ?? null,
          authorName: fullName || null,
          authorHeadline: p.author?.headline ?? null,
          topComments: (p.comments ?? []).slice(0, 5).map((c) => ({
            handle: c.author?.username,
            name: [c.author?.first_name, c.author?.last_name].filter(Boolean).join(" "),
            text: c.text,
            reactions: c.reaction_count,
            isHighValue: c.author?.username
              ? handleToKolId.has(c.author.username)
              : false,
          })),
        },
        imageUrls: imageUrls.length > 0 ? imageUrls : null,
        payload: p as unknown as Record<string, unknown>,
        kolId,
      };
    });

    const counts = await insertRawItems(source.id, allItems);
    await closeRunSuccess(runId, counts);
    await markSourceRun(source.id);
    return counts;
  } catch (err) {
    if (err instanceof ApifyBudgetExceeded) {
      await closeRunFailure(runId, err);
      console.warn(`[linkedin] ${err.message} — skipping run`);
      return { fetched: 0, inserted: 0, skippedDedup: 0 };
    }
    await closeRunFailure(runId, err);
    throw err;
  }
}

// "https://nz.linkedin.com/in/liamottley" → "liamottley"
// "https://www.linkedin.com/in/foo-bar-1234/" → "foo-bar-1234"
// "liamottley" → "liamottley"
function extractLinkedinSlug(handle: string): string | null {
  const m = handle.match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (m && m[1]) return m[1];
  if (!handle.includes("/")) return handle;
  return null;
}

if (import.meta.main) {
  const result = await scrapeLinkedin();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
