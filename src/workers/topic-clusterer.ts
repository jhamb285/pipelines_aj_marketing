// Topic clusterer — LLM-driven (v1).
//
// Pulls relevant items from a rolling window, asks Gemini 2.5 Flash to cluster
// them into 30-80 named topics, then computes per-topic stats (velocity,
// source spread, top KOLs, stage) and writes everything to:
//   - marketing.marketing_topic_runs   one row per execution
//   - marketing.marketing_topics       one row per topic
//   - marketing.marketing_topic_items  topic ↔ raw_item links
//
// Only one run is "active" at a time (`is_active = true`). The dashboard reads
// from `v_topics_active` so prior runs are kept for revert capability.
//
// Run: `bun src/workers/topic-clusterer.ts [--days 7] [--limit 1500]`

import { GoogleGenAI, Type } from "@google/genai";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "../lib/db";
import { emitEvent } from "../lib/events";
import { env } from "../lib/env";

const MODEL = "gemini-2.5-flash";
const PRICE_INPUT_PER_1M = 0.075;
const PRICE_OUTPUT_PER_1M = 0.3;

const SYSTEM_PROMPT = `You cluster items for a marketing trend dashboard.

Audience: AJ — solo creator. He covers AI agents, automation, and "digital employee" content for agency owners, service-business operators, and AI builders. His content franchises:
- AI tools/papers with a dry take
- Operation leaks (real workflows people actually run)
- Contrarian takes on gurus
- Small-automation stories with concrete metrics
- "What I got wrong" mind-changes
- Underhyped vs overhyped running calls

Given a list of items (id|text), cluster them into 30-80 SPECIFIC topics. A topic is a coherent narrative thread that multiple items contribute to.

Rules:
- Each item belongs to exactly one topic.
- Topic names: 3-7 words, SPECIFIC. Not "AI" or "automation" — instead "RAG over PDFs in agencies", "agency owners hiring AI employees", "Claude Code agentic workflows".
- Each blurb: 2 sentences explaining why this topic matters TODAY for AJ's audience. Concrete, no hype.
- Throwaway items (greetings, off-topic comments) → "Misc — low signal" topic.
- Aggressively merge: 40 medium clusters > 100 tiny ones. Don't be afraid to call something out as a thesis (e.g. "Open-source agents catching closed models").

Output JSON: {clusters: [{name, blurb, item_ids: [int]}]}`;

const CLUSTER_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    clusters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          blurb: { type: Type.STRING },
          item_ids: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        },
        required: ["name", "blurb", "item_ids"],
      },
    },
  },
  required: ["clusters"],
};

type ItemRow = {
  id: number;
  title: string;
  body_excerpt: string;
  source_slug: string;
  kol_id: number | null;
  published_at: Date | null;
  engagement: number;
  curated: boolean;
};

// How many times to repeat curated items in the LLM input. Higher = stronger
// pull on cluster centers. 5x is enough to dominate without overflowing the
// 32K output token budget.
const CURATED_BOOST = 5;

type ClusterResult = { name: string; blurb: string; item_ids: number[] };

let client: GoogleGenAI | undefined;
function getClient(): GoogleGenAI {
  if (!client) client = new GoogleGenAI({ apiKey: env().GEMINI_API_KEY });
  return client;
}

function parseArgs(): { days: number; limit: number } {
  const args = process.argv.slice(2);
  let days = 7;
  let limit = 500;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--days") days = parseInt(args[++i] ?? "7", 10);
    else if (args[i] === "--limit") limit = parseInt(args[++i] ?? "1500", 10);
  }
  return { days, limit };
}

async function fetchRelevantItems(daysBack: number, limit: number): Promise<ItemRow[]> {
  const since = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
  // Curated items aren't subject to the time window — once vetted, they stay
  // in the working set indefinitely (they're capped by the count of curated
  // items in DB, ~40-100 max).
  const r = await db.execute(sql`
    SELECT
      ri.id,
      coalesce(ri.title, '') AS title,
      coalesce(left(ri.body, 220), '') AS body_excerpt,
      s.slug AS source_slug,
      ri.kol_id,
      ri.published_at,
      coalesce(
        (ri.metrics->>'likes')::int,
        (ri.metrics->>'points')::int,
        0
      ) AS engagement,
      ri.curated
    FROM marketing.marketing_raw_items ri
    JOIN marketing.marketing_sources s ON s.id = ri.source_id
    WHERE ri.is_relevant = true
      AND (ri.curated = true OR ri.created_at >= ${since})
    ORDER BY ri.curated DESC, engagement DESC NULLS LAST, ri.created_at DESC
    LIMIT ${limit}
  `);
  return (r as unknown as { rows: ItemRow[] }).rows;
}

async function callGemini(items: ItemRow[]): Promise<{
  clusters: ClusterResult[];
  cost: number;
  inputTokens: number;
  outputTokens: number;
}> {
  // Build the per-item compact line; curated items get repeated CURATED_BOOST
  // times to pull cluster centers toward AJ's hand-vetted content.
  const lines: string[] = [];
  let curatedCount = 0;
  for (const i of items) {
    const text = (i.title || i.body_excerpt).replace(/\s+/g, " ").slice(0, 220);
    // Force id to a numeric form so Gemini's INTEGER schema returns matching values.
    const line = `${Number(i.id)}|${text}`;
    const repeat = i.curated ? CURATED_BOOST : 1;
    if (i.curated) curatedCount++;
    for (let r = 0; r < repeat; r++) lines.push(line);
  }
  const compact = lines.join("\n");

  const prompt = `Items to cluster (id|text):\n${compact}\n\nNote: ${curatedCount} of the input items are CURATED (hand-vetted by the user) and may appear repeated above — they should anchor cluster identity.\n\nReturn 30-80 clusters. Every UNIQUE item id above must appear in exactly one cluster's item_ids (do not list duplicates).`;

  const resp = await getClient().models.generateContent({
    model: MODEL,
    contents: prompt,
    config: {
      systemInstruction: SYSTEM_PROMPT,
      responseMimeType: "application/json",
      responseSchema: CLUSTER_SCHEMA,
      temperature: 0.3,
      // Default ceiling is too low — output is JSON listing every item id by topic,
      // which can easily run 8K+ tokens. Cap higher.
      maxOutputTokens: 32768,
      // Flash 2.5 spends thinking tokens that count against the output budget but
      // don't appear in `text`. We need every output token for the JSON.
      thinkingConfig: { thinkingBudget: 0 },
    },
  });

  const inputTokens = resp.usageMetadata?.promptTokenCount ?? 0;
  const outputTokens = resp.usageMetadata?.candidatesTokenCount ?? 0;
  const cost =
    (inputTokens / 1_000_000) * PRICE_INPUT_PER_1M +
    (outputTokens / 1_000_000) * PRICE_OUTPUT_PER_1M;

  const rawText = resp.text ?? "";
  let parsed: { clusters: ClusterResult[] };
  try {
    parsed = JSON.parse(rawText || '{"clusters":[]}');
  } catch {
    parsed = { clusters: [] };
  }
  const clusters = Array.isArray(parsed.clusters) ? parsed.clusters : [];
  if (clusters.length === 0) {
    // Surface what Gemini actually said so we can diagnose.
    console.warn(`[topics] EMPTY CLUSTERS — raw response (${rawText.length} chars):`);
    console.warn(rawText.slice(0, 2000));
    console.warn(`[topics] finishReason: ${resp.candidates?.[0]?.finishReason ?? "?"}`);
  }
  return { clusters, cost, inputTokens, outputTokens };
}

function slugify(name: string, suffix?: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
  return suffix ? `${base}-${suffix}` : base;
}

function classifyStage(sourceSpread: number, velocity24h: number, velocity7d: number): string {
  if (velocity24h === 0 && velocity7d > 0) return "fading";
  if (sourceSpread >= 4) return "peaked";
  if (sourceSpread >= 2) return "building";
  return "emerging";
}

async function persistRun(
  itemCount: number,
  topicCount: number,
  cost: number,
): Promise<number> {
  const inserted = await db
    .insert(schema.marketingTopicRuns)
    .values({
      status: "running",
      itemCount,
      topicCount,
      costUsd: String(cost),
      isActive: false,
    })
    .returning({ id: schema.marketingTopicRuns.id });
  return inserted[0]!.id;
}

async function persistTopics(
  runId: number,
  clusters: ClusterResult[],
  itemsById: Map<number, ItemRow>,
): Promise<number> {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const usedSlugs = new Set<string>();
  let topicsWritten = 0;

  for (const [idx, c] of clusters.entries()) {
    const validItemIds = c.item_ids.filter((id) => itemsById.has(id));
    if (validItemIds.length === 0) {
      const sample = c.item_ids.slice(0, 5);
      console.warn(
        `[topics] cluster ${idx} "${c.name}" — 0 valid items. Got ${c.item_ids.length} ids (sample: ${JSON.stringify(sample)}, types: ${sample.map((x) => typeof x).join(",")}).`,
      );
      continue;
    }

    const itemsInCluster = validItemIds
      .map((id) => itemsById.get(id))
      .filter((i): i is ItemRow => Boolean(i));

    const sources = new Set(itemsInCluster.map((i) => i.source_slug));
    const sourceSpread = sources.size;
    const sourceSlugs = [...sources].sort();

    const velocity24h = itemsInCluster.filter((i) => {
      if (!i.published_at) return false;
      return now - new Date(i.published_at).getTime() < day;
    }).length;
    const velocity7d = itemsInCluster.filter((i) => {
      if (!i.published_at) return false;
      return now - new Date(i.published_at).getTime() < 7 * day;
    }).length;

    const stage = classifyStage(sourceSpread, velocity24h, velocity7d);

    const kolCounts = new Map<number, number>();
    for (const i of itemsInCluster) {
      if (i.kol_id == null) continue;
      kolCounts.set(i.kol_id, (kolCounts.get(i.kol_id) ?? 0) + 1);
    }
    const topKolIds = [...kolCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id]) => id);

    const publishedTimes = itemsInCluster
      .map((i) => i.published_at)
      .filter((d): d is Date => Boolean(d))
      .map((d) => new Date(d).getTime());
    const firstSeen = publishedTimes.length
      ? new Date(Math.min(...publishedTimes))
      : new Date();
    const lastSeen = publishedTimes.length
      ? new Date(Math.max(...publishedTimes))
      : new Date();

    let slug = slugify(c.name);
    if (!slug || usedSlugs.has(slug)) {
      slug = slugify(c.name, String(topicsWritten));
    }
    usedSlugs.add(slug);

    const inserted = await db
      .insert(schema.marketingTopics)
      .values({
        runId,
        name: c.name.slice(0, 200),
        slug,
        blurb: c.blurb.slice(0, 1000),
        velocity24h,
        velocity7d,
        sourceSpread,
        sourceSlugs,
        stage,
        itemCount: validItemIds.length,
        kolCount: kolCounts.size,
        topKolIds,
        firstSeenAt: firstSeen,
        lastSeenAt: lastSeen,
      })
      .returning({ id: schema.marketingTopics.id });

    const topicId = inserted[0]!.id;

    const linkValues = validItemIds.map((rawItemId) => ({
      topicId,
      rawItemId,
      score: "1.000",
    }));
    if (linkValues.length > 0) {
      // Insert in chunks to avoid massive single inserts.
      const chunkSize = 500;
      for (let i = 0; i < linkValues.length; i += chunkSize) {
        await db
          .insert(schema.marketingTopicItems)
          .values(linkValues.slice(i, i + chunkSize))
          .onConflictDoNothing();
      }
    }
    topicsWritten++;
  }
  return topicsWritten;
}

// Phase A.1 — derive subtopics for every topic in a run from extracted entities.
// Reuses marketing.marketing_extracted_entities; adds zero LLM cost.
//
// For each topic in the run:
//   1. Get all entities mentioned in items belonging to that topic
//      (case-insensitive grouping, min 2 distinct items)
//   2. For each entity, count how many *other* topics in the same run
//      surfaced it — used as a specificity penalty
//   3. Score = item_count × type_weight − 0.5 × (other_topic_count − 1)
//   4. Insert top-8 entities by score as subtopic rows
//
// Type weights bias toward specific named things (products + companies)
// over abstract concepts.
async function persistSubtopics(runId: number): Promise<number> {
  const result = await db.execute(sql`
    WITH active_topics AS (
      SELECT id AS topic_id
      FROM marketing.marketing_topics
      WHERE run_id = ${runId}
    ),
    -- entity ↔ topic occurrences, case-insensitive grouping
    topic_entity_raw AS (
      SELECT
        ti.topic_id,
        e.entity_type,
        lower(e.entity_value)                        AS entity_value,
        e.entity_value                                AS display_first_seen,
        count(DISTINCT ti.raw_item_id)::int           AS item_count
      FROM marketing.marketing_topic_items ti
      JOIN active_topics t ON t.topic_id = ti.topic_id
      JOIN marketing.marketing_extracted_entities e
        ON e.raw_item_id = ti.raw_item_id
      WHERE coalesce(trim(e.entity_value), '') <> ''
      GROUP BY ti.topic_id, e.entity_type, lower(e.entity_value), e.entity_value
    ),
    -- collapse multiple display variants per (topic, entity) — pick the most-cased one
    topic_entity AS (
      SELECT
        topic_id,
        entity_type,
        entity_value,
        sum(item_count)::int AS item_count,
        (array_agg(display_first_seen ORDER BY item_count DESC, length(display_first_seen) DESC))[1] AS display_value
      FROM topic_entity_raw
      GROUP BY topic_id, entity_type, entity_value
    ),
    -- specificity penalty: how many other topics in this run also surface this entity?
    entity_topic_counts AS (
      SELECT
        entity_type,
        entity_value,
        count(DISTINCT topic_id)::int AS topic_count
      FROM topic_entity
      GROUP BY entity_type, entity_value
    ),
    scored AS (
      SELECT
        te.topic_id,
        te.entity_type,
        te.entity_value,
        te.display_value,
        te.item_count,
        (
          te.item_count::numeric *
          CASE te.entity_type
            -- Original 4 (Gemini scraped extraction)
            WHEN 'product'         THEN 1.0
            WHEN 'company'         THEN 1.0
            WHEN 'concept'         THEN 0.7
            WHEN 'person'          THEN 0.3
            -- Phase A.6 — reels-kg taxonomy. Strategy types are gold for
            -- content prep (tell AJ HOW to frame his post), so we weight
            -- them above generic topics.
            WHEN 'hook_pattern'    THEN 0.9
            WHEN 'cta_type'        THEN 0.9
            WHEN 'pacing_style'    THEN 0.9
            WHEN 'narrative_arc'   THEN 0.9
            WHEN 'topic'           THEN 0.8
            WHEN 'aesthetic'       THEN 0.8
            WHEN 'music_genre'     THEN 0.8
            WHEN 'technique'       THEN 0.8
            WHEN 'content_format'  THEN 0.7
            WHEN 'audience_segment' THEN 0.7
            WHEN 'engagement_signal' THEN 0.6
            WHEN 'text_overlay'    THEN 0.5
            WHEN 'object'          THEN 0.5
            WHEN 'location'        THEN 0.5
            ELSE 0.5
          END
          - 0.5 * (etc.topic_count - 1)
        )::numeric(8,3) AS rank_score
      FROM topic_entity te
      JOIN entity_topic_counts etc
        ON etc.entity_type = te.entity_type
       AND etc.entity_value = te.entity_value
      WHERE te.item_count >= 2  -- min mention floor
    ),
    ranked AS (
      SELECT
        topic_id,
        entity_type,
        entity_value,
        display_value,
        item_count,
        rank_score,
        row_number() OVER (PARTITION BY topic_id ORDER BY rank_score DESC, item_count DESC) AS rnk
      FROM scored
    )
    INSERT INTO marketing.marketing_topic_subtopics
      (topic_id, entity_type, entity_value, display_value, rank, item_count, rank_score)
    SELECT topic_id, entity_type, entity_value, display_value, rnk, item_count, rank_score
    FROM ranked
    WHERE rnk <= 8
    ON CONFLICT (topic_id, entity_value) DO NOTHING
    RETURNING id
  `);
  const rows = (result as unknown as { rows: { id: number }[] }).rows;
  return rows.length;
}

async function activateRun(runId: number, topicCount: number, cost: number): Promise<void> {
  // Deactivate all prior runs, then activate this one.
  await db
    .update(schema.marketingTopicRuns)
    .set({ isActive: false })
    .where(eq(schema.marketingTopicRuns.isActive, true));

  await db
    .update(schema.marketingTopicRuns)
    .set({
      status: "success",
      completedAt: new Date(),
      topicCount,
      costUsd: String(cost),
      isActive: true,
    })
    .where(eq(schema.marketingTopicRuns.id, runId));
}

async function failRun(runId: number, err: unknown): Promise<void> {
  await db
    .update(schema.marketingTopicRuns)
    .set({
      status: "failed",
      completedAt: new Date(),
      errorMessage: err instanceof Error ? err.message : String(err),
    })
    .where(eq(schema.marketingTopicRuns.id, runId));
}

export async function runClusterer(daysBack = 7, limit = 1500): Promise<{
  topicCount: number;
  itemCount: number;
  cost: number;
}> {
  console.log(`[topics] fetching relevant items (last ${daysBack} days, max ${limit})...`);
  const items = await fetchRelevantItems(daysBack, limit);
  console.log(`[topics] fetched ${items.length} items`);
  if (items.length === 0) {
    throw new Error("no relevant items in window");
  }
  if (items.length > 0) {
    const sample = items.slice(0, 3).map((i) => ({ id: i.id, type: typeof i.id }));
    console.log(`[topics] item id sample: ${JSON.stringify(sample)}`);
  }

  // pg-node returns bigint as string by default; Gemini returns IDs as
  // numbers in the JSON response. Coerce to number so Map.has() matches.
  const itemsById = new Map(items.map((i) => [Number(i.id), { ...i, id: Number(i.id) }]));
  const runId = await persistRun(items.length, 0, 0);
  console.log(`[topics] opened run #${runId}`);

  try {
    console.log(`[topics] calling Gemini ${MODEL}...`);
    const { clusters, cost, inputTokens, outputTokens } = await callGemini(items);
    console.log(
      `[topics] received ${clusters.length} clusters · in=${inputTokens} out=${outputTokens} tokens · $${cost.toFixed(4)}`,
    );

    if (clusters.length === 0) {
      throw new Error("Gemini returned 0 clusters");
    }

    const topicsWritten = await persistTopics(runId, clusters, itemsById);
    console.log(`[topics] wrote ${topicsWritten} topics + memberships`);

    if (topicsWritten === 0) {
      throw new Error(
        `0 topics persisted from ${clusters.length} clusters — likely ID-type mismatch or empty filter`,
      );
    }

    const subtopicsWritten = await persistSubtopics(runId);
    console.log(`[topics] wrote ${subtopicsWritten} subtopics from existing entities`);

    await activateRun(runId, topicsWritten, cost);
    await emitEvent({
      eventType: "topic.cluster.success",
      actor: "topic-clusterer",
      payload: {
        runId,
        itemCount: items.length,
        topicCount: topicsWritten,
        subtopicCount: subtopicsWritten,
        daysBack,
        inputTokens,
        outputTokens,
      },
      costUsd: cost,
    });

    return { topicCount: topicsWritten, itemCount: items.length, cost };
  } catch (err) {
    await failRun(runId, err);
    await emitEvent({
      eventType: "topic.cluster.failure",
      actor: "topic-clusterer",
      payload: {
        runId,
        error: err instanceof Error ? err.message : String(err),
      },
    });
    throw err;
  }
}

if (import.meta.main) {
  const { days, limit } = parseArgs();
  const result = await runClusterer(days, limit);
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
