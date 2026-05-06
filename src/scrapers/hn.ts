// Hacker News scraper — Algolia HN APIs (free, no auth).
// Three tracks share the comment-tree fetch step:
//
//   firehose        — points>HN_MIN_POINTS over the last_run window (default 30d).
//                     Source of HN comment lead-signal mining.
//   ai_news         — last 24h, fan-out across HN_AI_KEYWORDS via the Algolia
//                     `query=` full-text search. Brand-aligned AI velocity.
//   show_hn_github  — last 7d, tags=show_hn, only stories whose `url` matches
//                     github.com/<owner>/<repo>. Ranked by points+comments,
//                     capped at HN_SHOW_HN_TOP_N.
//
// Per-story: 1 raw_item for the story + 1 raw_item per comment in its tree.
// Comments inherit `metrics.hn_track` from their parent story so downstream
// filters and the dashboard can scope by track.
//
// Endpoints:
//   /api/v1/search?...                      list stories
//   /api/v1/search_by_date?...              list stories with strict ordering
//   /api/v1/items/{id}                      full recursive comment tree

import {
  HN_AI_KEYWORDS,
  HN_AI_NEWS_MIN_POINTS,
  HN_AI_NEWS_WINDOW_HOURS,
  HN_MIN_POINTS,
  HN_SHOW_HN_MIN_POINTS,
  HN_SHOW_HN_TOP_N,
  HN_SHOW_HN_WINDOW_DAYS,
} from "../lib/config";
import { contentHash } from "../lib/hash";
import {
  insertRawItems,
  type InsertCounts,
  type RawItemInput,
} from "../lib/insert-items";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSince } from "../lib/since";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

// Cap stories pulled from the firehose track. Each story → 1 /items/{id} call.
const FIREHOSE_MAX_STORIES = 200;

// Throttle between /items/{id} calls to be polite to Algolia.
const ITEM_FETCH_DELAY_MS = 200;

export type HnTrack = "firehose" | "ai_news" | "show_hn_github";

type HnSearchHit = {
  objectID: string;
  title: string | null;
  url: string | null;
  story_text: string | null;
  author: string;
  points: number | null;
  num_comments: number | null;
  created_at: string;
  created_at_i: number;
  _tags: string[];
};

type HnSearchResponse = { hits: HnSearchHit[]; nbPages: number };

type HnTreeNode = {
  id: number;
  type: "story" | "comment" | string;
  author: string | null;
  text: string | null;
  title: string | null;
  url: string | null;
  points: number | null;
  story_id: number | null;
  parent_id: number | null;
  created_at: string;
  created_at_i: number;
  children: HnTreeNode[];
};

// Per-story metadata captured from the search step. Used to tag the resulting
// raw_item rows with track + engagement + github_repo info that the tree
// itself doesn't carry.
type StoryMeta = {
  storyId: number;
  track: HnTrack;
  hitPoints: number;
  hitNumComments: number;
  hitUrl: string | null;
  githubRepo: string | null;
};

export async function scrapeHn(): Promise<InsertCounts> {
  const source = await getSourceBySlug("hn");
  if (!source) throw new Error("marketing_sources slug=hn missing");

  const { runId } = await openRun(source.id);
  try {
    const trackMetas = await collectStoryMetasAcrossTracks();
    console.log(
      `[hn] tracks: firehose=${countByTrack(trackMetas, "firehose")} · ` +
        `ai_news=${countByTrack(trackMetas, "ai_news")} · ` +
        `show_hn_github=${countByTrack(trackMetas, "show_hn_github")} · ` +
        `total_unique_stories=${trackMetas.size}`,
    );

    const allItems: RawItemInput[] = [];
    let storyCount = 0;
    let commentCount = 0;

    for (const meta of trackMetas.values()) {
      try {
        const tree = await fetchItemTree(meta.storyId);
        const flattened = flattenTree(tree, meta);
        allItems.push(...flattened);
        for (const item of flattened) {
          const t = item.metrics?.["type"];
          if (t === "story") storyCount++;
          else if (t === "comment") commentCount++;
        }
      } catch (err) {
        console.warn(
          `[hn] story ${meta.storyId} failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      await sleep(ITEM_FETCH_DELAY_MS);
    }

    console.log(
      `[hn] flattened ${storyCount} stories + ${commentCount} comments`,
    );

    const counts = await insertRawItems(source.id, allItems);
    await closeRunSuccess(runId, counts);
    await markSourceRun(source.id);
    return counts;
  } catch (err) {
    await closeRunFailure(runId, err);
    throw err;
  }
}

function countByTrack(map: Map<number, StoryMeta>, track: HnTrack): number {
  let n = 0;
  for (const m of map.values()) if (m.track === track) n++;
  return n;
}

// Cross-track dedup: first track to surface a story wins its `track` value.
// Track order chosen by signal richness: ai_news > show_hn_github > firehose.
async function collectStoryMetasAcrossTracks(): Promise<Map<number, StoryMeta>> {
  const out = new Map<number, StoryMeta>();

  // Track A — AI News (last 24h, keyword fan-out)
  for (const meta of await fetchAiNewsMetas()) {
    if (!out.has(meta.storyId)) out.set(meta.storyId, meta);
  }
  // Track B — Show HN + GitHub repos (last 7d)
  for (const meta of await fetchShowHnGithubMetas()) {
    if (!out.has(meta.storyId)) out.set(meta.storyId, meta);
  }
  // Track C — Firehose (existing behavior)
  for (const meta of await fetchFirehoseMetas()) {
    if (!out.has(meta.storyId)) out.set(meta.storyId, meta);
  }
  return out;
}

// ─── Track A: AI News ──────────────────────────────────────────────────────
async function fetchAiNewsMetas(): Promise<StoryMeta[]> {
  const sinceUnix =
    Math.floor(Date.now() / 1000) - HN_AI_NEWS_WINDOW_HOURS * 60 * 60;
  const seen = new Map<number, StoryMeta>();

  for (const keyword of HN_AI_KEYWORDS) {
    let page = 0;
    while (page < 5 /* algolia caps queries; 5 pages × 50 = 250 */) {
      const url = new URL("https://hn.algolia.com/api/v1/search");
      url.searchParams.set("query", keyword);
      url.searchParams.set("tags", "story");
      url.searchParams.set(
        "numericFilters",
        `points>${HN_AI_NEWS_MIN_POINTS},created_at_i>${sinceUnix}`,
      );
      url.searchParams.set("hitsPerPage", "50");
      url.searchParams.set("page", String(page));

      const data = await fetchAlgolia(url, `ai_news ${keyword} p${page}`);
      if (!data || data.hits.length === 0) break;

      for (const hit of data.hits) {
        const id = Number(hit.objectID);
        if (!Number.isFinite(id) || seen.has(id)) continue;
        seen.set(id, {
          storyId: id,
          track: "ai_news",
          hitPoints: hit.points ?? 0,
          hitNumComments: hit.num_comments ?? 0,
          hitUrl: hit.url,
          githubRepo: extractGithubRepo(hit.url),
        });
      }
      if (page + 1 >= data.nbPages) break;
      page++;
    }
  }
  return [...seen.values()];
}

// ─── Track B: Show HN + GitHub repos ───────────────────────────────────────
async function fetchShowHnGithubMetas(): Promise<StoryMeta[]> {
  const sinceUnix =
    Math.floor(Date.now() / 1000) - HN_SHOW_HN_WINDOW_DAYS * 24 * 60 * 60;
  const candidates: StoryMeta[] = [];
  let page = 0;
  while (page < 20 /* hard cap */) {
    const url = new URL("https://hn.algolia.com/api/v1/search");
    url.searchParams.set("tags", "show_hn");
    url.searchParams.set(
      "numericFilters",
      `points>${HN_SHOW_HN_MIN_POINTS},created_at_i>${sinceUnix}`,
    );
    url.searchParams.set("hitsPerPage", "50");
    url.searchParams.set("page", String(page));

    const data = await fetchAlgolia(url, `show_hn p${page}`);
    if (!data || data.hits.length === 0) break;

    for (const hit of data.hits) {
      const repo = extractGithubRepo(hit.url);
      if (!repo) continue;
      const id = Number(hit.objectID);
      if (!Number.isFinite(id)) continue;
      candidates.push({
        storyId: id,
        track: "show_hn_github",
        hitPoints: hit.points ?? 0,
        hitNumComments: hit.num_comments ?? 0,
        hitUrl: hit.url,
        githubRepo: repo,
      });
    }
    if (page + 1 >= data.nbPages) break;
    page++;
  }

  // Rank by points + comments, take top N.
  candidates.sort(
    (a, b) =>
      b.hitPoints + b.hitNumComments - (a.hitPoints + a.hitNumComments),
  );
  return candidates.slice(0, HN_SHOW_HN_TOP_N);
}

// ─── Track C: Firehose (existing behavior, refactored) ─────────────────────
async function fetchFirehoseMetas(): Promise<StoryMeta[]> {
  const since = await getSince("hn");
  const sinceUnix = Math.floor(since.getTime() / 1000);
  const seen = new Map<number, StoryMeta>();

  const HITS_PER_PAGE = 50;
  const MAX_PAGES = Math.ceil(FIREHOSE_MAX_STORIES / HITS_PER_PAGE);

  for (let page = 0; page < MAX_PAGES && seen.size < FIREHOSE_MAX_STORIES; page++) {
    const url = new URL("https://hn.algolia.com/api/v1/search");
    url.searchParams.set("tags", "story");
    url.searchParams.set(
      "numericFilters",
      `points>${HN_MIN_POINTS},created_at_i>${sinceUnix}`,
    );
    url.searchParams.set("hitsPerPage", String(HITS_PER_PAGE));
    url.searchParams.set("page", String(page));

    const data = await fetchAlgolia(url, `firehose p${page}`);
    if (!data || data.hits.length === 0) break;

    for (const hit of data.hits) {
      const id = Number(hit.objectID);
      if (!Number.isFinite(id) || seen.has(id)) continue;
      seen.set(id, {
        storyId: id,
        track: "firehose",
        hitPoints: hit.points ?? 0,
        hitNumComments: hit.num_comments ?? 0,
        hitUrl: hit.url,
        githubRepo: extractGithubRepo(hit.url),
      });
      if (seen.size >= FIREHOSE_MAX_STORIES) break;
    }
    if (page + 1 >= data.nbPages) break;
  }
  return [...seen.values()];
}

async function fetchAlgolia(
  url: URL,
  ctx: string,
): Promise<HnSearchResponse | null> {
  const resp = await fetch(url, {
    headers: { "User-Agent": "eaglytics-trend-ideation/0.1" },
  });
  if (!resp.ok) {
    console.warn(`[hn] ${ctx} HTTP ${resp.status} ${resp.statusText}`);
    return null;
  }
  return (await resp.json()) as HnSearchResponse;
}

// Extract `owner/repo` from a github.com URL.
// Accepts variants:
//   https://github.com/owner/repo
//   https://github.com/owner/repo/
//   https://www.github.com/owner/repo/issues/...   ← still treats owner/repo
// Rejects:
//   https://gist.github.com/...
//   https://github.com/owner   (user/org page, no repo)
//   any non-github URL
export function extractGithubRepo(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") return null;
  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length < 2) return null;
  const owner = segments[0]!;
  const repo = segments[1]!;
  // Skip GitHub reserved paths that aren't real owners.
  const reservedOwners = new Set([
    "settings", "marketplace", "topics", "trending", "search", "pulls",
    "issues", "explore", "notifications", "new", "login", "join", "about",
  ]);
  if (reservedOwners.has(owner.toLowerCase())) return null;
  // Strip trailing .git or query/hash artifacts in the repo name.
  const cleanRepo = repo.replace(/\.git$/, "");
  if (!owner || !cleanRepo) return null;
  return `${owner}/${cleanRepo}`;
}

async function fetchItemTree(id: number): Promise<HnTreeNode> {
  const resp = await fetch(`https://hn.algolia.com/api/v1/items/${id}`, {
    headers: { "User-Agent": "eaglytics-trend-ideation/0.1" },
  });
  if (!resp.ok) {
    throw new Error(`HN item ${id} failed: ${resp.status} ${resp.statusText}`);
  }
  return (await resp.json()) as HnTreeNode;
}

function flattenTree(root: HnTreeNode, meta: StoryMeta): RawItemInput[] {
  const out: RawItemInput[] = [];
  const storyId = root.id;
  const storyTitle = root.title ?? "";

  out.push(buildStoryItem(root, meta));

  const queue: Array<{ node: HnTreeNode; depth: number }> = root.children.map(
    (c) => ({ node: c, depth: 1 }),
  );
  while (queue.length > 0) {
    const next = queue.shift();
    if (!next) break;
    const { node, depth } = next;
    if (node.type === "comment" && node.text) {
      out.push(buildCommentItem(node, storyId, storyTitle, depth, meta));
    }
    for (const child of node.children) {
      queue.push({ node: child, depth: depth + 1 });
    }
  }
  return out;
}

function buildStoryItem(s: HnTreeNode, meta: StoryMeta): RawItemInput {
  const title = s.title ?? "";
  const body = stripHtml(s.text ?? "");
  const points = s.points ?? meta.hitPoints ?? 0;
  const numComments = meta.hitNumComments;
  return {
    externalId: `hn-story-${s.id}`,
    externalUrl: s.url ?? `https://news.ycombinator.com/item?id=${s.id}`,
    contentHash: contentHash(`${title}\n${body}`),
    title,
    body,
    authorHandle: s.author,
    publishedAt: new Date(s.created_at_i * 1000),
    metrics: {
      type: "story",
      points,
      story_id: s.id,
      num_comments: numComments,
      engagement_score: points + numComments,
      hn_track: meta.track,
      ...(meta.githubRepo ? { github_repo: meta.githubRepo } : {}),
    },
    payload: { story: s as unknown as Record<string, unknown> },
  };
}

function buildCommentItem(
  c: HnTreeNode,
  storyId: number,
  storyTitle: string,
  depth: number,
  meta: StoryMeta,
): RawItemInput {
  const body = stripHtml(c.text ?? "");
  return {
    externalId: `hn-comment-${c.id}`,
    externalUrl: `https://news.ycombinator.com/item?id=${c.id}`,
    contentHash: contentHash(`${c.author ?? ""}\n${body}`),
    title: null,
    body,
    authorHandle: c.author,
    publishedAt: new Date(c.created_at_i * 1000),
    metrics: {
      type: "comment",
      story_id: storyId,
      story_title: storyTitle,
      parent_id: c.parent_id,
      depth,
      hn_track: meta.track,
    },
    payload: c as unknown as Record<string, unknown>,
  };
}

function stripHtml(s: string): string {
  return s
    .replace(/<p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

if (import.meta.main) {
  const result = await scrapeHn();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
