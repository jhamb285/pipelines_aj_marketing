import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "../../../lib/db";

// Force-graph payload for /topics/map. Mirrors the par1kahl-expertise pattern:
//   - large nodes  = umbrella topics  (kind: "topic")
//   - medium nodes = subtopic entities (kind: "subtopic")
//   - small dots   = items in topic   (kind: "item")
//
// Edges:
//   topic    → subtopic  (every subtopic under its umbrella)
//   topic    → item      (each item belongs to its umbrella)
//   subtopic → item      (when item mentions the subtopic's entity_value)
//
// Items are capped at TOP_ITEMS_PER_TOPIC by engagement to keep the canvas
// readable. The cap is per-topic, not global.

const TOP_ITEMS_PER_TOPIC = 8;

export type GraphNodeKind = "topic" | "subtopic" | "item";

export type GraphTopicNode = {
  id: string;
  kind: "topic";
  label: string;
  slug: string;
  stage: "emerging" | "building" | "peaked" | "fading";
  item_count: number;
  source_spread: number;
  velocity_24h: number;
};

export type GraphSubtopicNode = {
  id: string;
  kind: "subtopic";
  label: string;
  topic_slug: string;
  topic_id: number;
  // Phase A.6 — entity_type widened to cover the reels-kg taxonomy
  entity_type: string;
  entity_value: string;
  item_count: number;
  rank: number;
};

export type GraphItemNode = {
  id: string;
  kind: "item";
  label: string;
  raw_item_id: number;
  topic_id: number;
  source_slug: string;
  external_url: string | null;
  engagement: number;
  curated: boolean;
};

export type GraphLink = {
  source: string;
  target: string;
  kind: "topic-sub" | "topic-item" | "sub-item";
};

export type GraphResponse = {
  nodes: (GraphTopicNode | GraphSubtopicNode | GraphItemNode)[];
  links: GraphLink[];
  meta: {
    run_id: number | null;
    topic_count: number;
    subtopic_count: number;
    item_count: number;
    generated_at: string;
  };
};

export const dynamic = "force-dynamic";

export async function GET() {
  const topicsR = await db.execute(sql`
    SELECT id, name, slug, stage, item_count, source_spread, velocity_24h, run_id
    FROM marketing.v_topics_active
  `);
  const topics = (topicsR as unknown as {
    rows: {
      id: number;
      name: string;
      slug: string;
      stage: GraphTopicNode["stage"];
      item_count: number;
      source_spread: number;
      velocity_24h: number;
      run_id: number;
    }[];
  }).rows;

  if (topics.length === 0) {
    return NextResponse.json({
      nodes: [],
      links: [],
      meta: {
        run_id: null,
        topic_count: 0,
        subtopic_count: 0,
        item_count: 0,
        generated_at: new Date().toISOString(),
      },
    } satisfies GraphResponse);
  }

  const runId = Number(topics[0]!.run_id);
  const topicSlugById = new Map<number, string>();
  for (const t of topics) topicSlugById.set(Number(t.id), t.slug);

  const subtopicsR = await db.execute(sql`
    SELECT s.id, s.topic_id, s.entity_type, s.entity_value, s.display_value,
           s.rank, s.item_count
    FROM marketing.marketing_topic_subtopics s
    JOIN marketing.marketing_topics t ON t.id = s.topic_id
    WHERE t.run_id = ${runId}
    ORDER BY s.topic_id, s.rank
  `);
  const subtopics = (subtopicsR as unknown as {
    rows: {
      id: number;
      topic_id: number;
      entity_type: GraphSubtopicNode["entity_type"];
      entity_value: string;
      display_value: string;
      rank: number;
      item_count: number;
    }[];
  }).rows;

  // Top-N items per topic by engagement. Curated items always sort first
  // so they're guaranteed to make it into the rendered graph.
  const itemsR = await db.execute(sql`
    WITH ranked AS (
      SELECT
        ti.topic_id,
        ti.raw_item_id,
        ri.title,
        ri.body,
        ri.external_url,
        ri.curated,
        s.slug AS source_slug,
        coalesce(
          (ri.metrics->>'likes')::int,
          (ri.metrics->>'points')::int,
          (ri.metrics->>'engagement')::int,
          0
        ) AS engagement,
        row_number() OVER (
          PARTITION BY ti.topic_id
          ORDER BY ri.curated DESC,
                   coalesce(
                     (ri.metrics->>'likes')::int,
                     (ri.metrics->>'points')::int,
                     (ri.metrics->>'engagement')::int,
                     0
                   ) DESC NULLS LAST,
                   ri.id DESC
        ) AS rnk
      FROM marketing.marketing_topic_items ti
      JOIN marketing.marketing_topics t ON t.id = ti.topic_id
      JOIN marketing.marketing_raw_items ri ON ri.id = ti.raw_item_id
      JOIN marketing.marketing_sources s ON s.id = ri.source_id
      WHERE t.run_id = ${runId}
    )
    SELECT topic_id, raw_item_id, title, body, external_url, source_slug, engagement, curated
    FROM ranked
    WHERE rnk <= ${TOP_ITEMS_PER_TOPIC}
  `);
  const items = (itemsR as unknown as {
    rows: {
      topic_id: number;
      raw_item_id: number;
      title: string | null;
      body: string | null;
      external_url: string | null;
      source_slug: string;
      engagement: number;
      curated: boolean;
    }[];
  }).rows;

  // Subtopic-to-item edges: for each kept item, which active subtopics
  // mention an entity_value present in that item?
  const itemIds = items.map((i) => Number(i.raw_item_id));
  const subItemEdgesR = itemIds.length === 0
    ? { rows: [] as { subtopic_id: number; raw_item_id: number }[] }
    : await db.execute(sql`
        SELECT DISTINCT s.id AS subtopic_id, e.raw_item_id
        FROM marketing.marketing_extracted_entities e
        JOIN marketing.marketing_topic_subtopics s
          ON s.entity_type = e.entity_type
         AND s.entity_value = lower(e.entity_value)
        JOIN marketing.marketing_topics t ON t.id = s.topic_id
        WHERE t.run_id = ${runId}
          AND e.raw_item_id IN (${sql.join(
            itemIds.map((id) => sql`${id}`),
            sql`, `,
          )})
      `);
  const subItemPairs = (subItemEdgesR as unknown as {
    rows: { subtopic_id: number; raw_item_id: number }[];
  }).rows;

  const nodes: GraphResponse["nodes"] = [];
  const links: GraphLink[] = [];

  for (const t of topics) {
    nodes.push({
      id: `t:${t.id}`,
      kind: "topic",
      label: t.name,
      slug: t.slug,
      stage: t.stage,
      item_count: Number(t.item_count),
      source_spread: Number(t.source_spread),
      velocity_24h: Number(t.velocity_24h),
    });
  }

  for (const s of subtopics) {
    const slug = topicSlugById.get(Number(s.topic_id)) ?? "";
    nodes.push({
      id: `s:${s.id}`,
      kind: "subtopic",
      label: s.display_value,
      topic_slug: slug,
      topic_id: Number(s.topic_id),
      entity_type: s.entity_type,
      entity_value: s.entity_value,
      item_count: Number(s.item_count),
      rank: Number(s.rank),
    });
    links.push({
      source: `t:${s.topic_id}`,
      target: `s:${s.id}`,
      kind: "topic-sub",
    });
  }

  for (const item of items) {
    nodes.push({
      id: `i:${item.raw_item_id}`,
      kind: "item",
      label: (item.title ?? item.body ?? "").slice(0, 80),
      raw_item_id: Number(item.raw_item_id),
      topic_id: Number(item.topic_id),
      source_slug: item.source_slug,
      external_url: item.external_url,
      engagement: Number(item.engagement),
      curated: Boolean(item.curated),
    });
    links.push({
      source: `t:${item.topic_id}`,
      target: `i:${item.raw_item_id}`,
      kind: "topic-item",
    });
  }

  // Subtopic ↔ item edges (only for items we kept).
  const keptItemIds = new Set(itemIds);
  for (const e of subItemPairs) {
    if (!keptItemIds.has(Number(e.raw_item_id))) continue;
    links.push({
      source: `s:${e.subtopic_id}`,
      target: `i:${e.raw_item_id}`,
      kind: "sub-item",
    });
  }

  return NextResponse.json({
    nodes,
    links,
    meta: {
      run_id: runId,
      topic_count: topics.length,
      subtopic_count: subtopics.length,
      item_count: items.length,
      generated_at: new Date().toISOString(),
    },
  } satisfies GraphResponse);
}
