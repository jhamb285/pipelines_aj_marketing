// Hacker News scraper — Algolia HN APIs (free, no auth).
// Pulls stories AND full comment trees:
//   - /api/v1/search?tags=story&numericFilters=points>50,created_at_i>{since}
//   - /api/v1/items/{id} returns the full recursive comment tree in one call
//
// Each story → 1 raw_item. Each comment in the tree (any depth) → 1 raw_item.
// Comment lead-signal classification happens downstream in the processor (Gemini).

import { HN_MIN_POINTS } from "../lib/config";
import { contentHash } from "../lib/hash";
import {
  insertRawItems,
  type InsertCounts,
  type RawItemInput,
} from "../lib/insert-items";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSince } from "../lib/since";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

// Maximum number of top stories to fetch per run. Each story gets a /items/{id}
// call to fetch the comment tree. 200 stories × ~50 avg comments = ~10K items.
const MAX_STORIES_PER_RUN = 200;

// Throttle between /items/{id} calls to be polite to Algolia.
const ITEM_FETCH_DELAY_MS = 200;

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

// Recursive comment tree node returned by /api/v1/items/{id}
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

export async function scrapeHn(): Promise<InsertCounts> {
  const source = await getSourceBySlug("hn");
  if (!source) throw new Error("marketing_sources slug=hn missing");

  const { runId } = await openRun(source.id);
  try {
    const since = await getSince("hn");
    const sinceUnix = Math.floor(since.getTime() / 1000);

    // Step 1: list top stories via search endpoint, paginate
    const storyIds = await listTopStoryIds(sinceUnix);

    // Step 2: for each story, fetch full tree via /items/{id} and flatten
    const allItems: RawItemInput[] = [];
    let storyCount = 0;
    let commentCount = 0;

    for (const storyId of storyIds) {
      try {
        const tree = await fetchItemTree(storyId);
        const flattened = flattenTree(tree);
        allItems.push(...flattened);
        storyCount += flattened.filter((i) => i.metrics?.["type"] === "story").length;
        commentCount += flattened.filter((i) => i.metrics?.["type"] === "comment").length;
      } catch (err) {
        console.warn(
          `[hn] story ${storyId} failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      await sleep(ITEM_FETCH_DELAY_MS);
    }

    console.log(
      `[hn] fetched ${storyCount} stories + ${commentCount} comments from ${storyIds.length} story IDs`,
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

async function listTopStoryIds(sinceUnix: number): Promise<number[]> {
  const seen = new Set<number>();
  // Algolia maxes out at ~1000 hits per query (50 hits × 20 pages). For our use
  // case, 200 stories from the last 30 days is plenty.
  const HITS_PER_PAGE = 50;
  const MAX_PAGES = Math.ceil(MAX_STORIES_PER_RUN / HITS_PER_PAGE);

  for (let page = 0; page < MAX_PAGES && seen.size < MAX_STORIES_PER_RUN; page++) {
    const url = new URL("https://hn.algolia.com/api/v1/search");
    url.searchParams.set("tags", "story");
    url.searchParams.set(
      "numericFilters",
      `points>${HN_MIN_POINTS},created_at_i>${sinceUnix}`,
    );
    url.searchParams.set("hitsPerPage", String(HITS_PER_PAGE));
    url.searchParams.set("page", String(page));

    const resp = await fetch(url, {
      headers: { "User-Agent": "eaglytics-trend-ideation/0.1" },
    });
    if (!resp.ok) {
      throw new Error(`HN search failed: ${resp.status} ${resp.statusText}`);
    }
    const data = (await resp.json()) as HnSearchResponse;
    if (data.hits.length === 0) break;
    for (const hit of data.hits) {
      const id = Number(hit.objectID);
      if (Number.isFinite(id)) seen.add(id);
      if (seen.size >= MAX_STORIES_PER_RUN) break;
    }
    if (page + 1 >= data.nbPages) break;
  }

  return [...seen];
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

function flattenTree(root: HnTreeNode): RawItemInput[] {
  const out: RawItemInput[] = [];
  const storyId = root.id;
  const storyTitle = root.title ?? "";

  // Story node first
  out.push(buildStoryItem(root));

  // BFS through children at all depths
  const queue: Array<{ node: HnTreeNode; depth: number }> = root.children.map(
    (c) => ({ node: c, depth: 1 }),
  );
  while (queue.length > 0) {
    const next = queue.shift();
    if (!next) break;
    const { node, depth } = next;
    if (node.type === "comment" && node.text) {
      out.push(buildCommentItem(node, storyId, storyTitle, depth));
    }
    for (const child of node.children) {
      queue.push({ node: child, depth: depth + 1 });
    }
  }
  return out;
}

function buildStoryItem(s: HnTreeNode): RawItemInput {
  const title = s.title ?? "";
  const body = stripHtml(s.text ?? "");
  return {
    externalId: `hn-story-${s.id}`,
    externalUrl:
      s.url ?? `https://news.ycombinator.com/item?id=${s.id}`,
    contentHash: contentHash(`${title}\n${body}`),
    title,
    body,
    authorHandle: s.author,
    publishedAt: new Date(s.created_at_i * 1000),
    metrics: {
      type: "story",
      points: s.points ?? 0,
      story_id: s.id,
    },
    payload: { story: s as unknown as Record<string, unknown> },
  };
}

function buildCommentItem(
  c: HnTreeNode,
  storyId: number,
  storyTitle: string,
  depth: number,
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
    },
    payload: c as unknown as Record<string, unknown>,
  };
}

function stripHtml(s: string): string {
  // HN stores rich text with limited HTML (<p>, <a>, <i>, <pre>, <code>).
  // Convert minimally: <p> → \n\n, strip the rest.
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
