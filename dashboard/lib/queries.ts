import { sql } from "drizzle-orm";
import { db } from "./db";

export type SourceHealth = {
  source_slug: string;
  tier: number;
  enabled: boolean;
  cadence_minutes: number;
  last_run_at: Date | null;
  items_24h: number;
  items_7d: number;
  runs_24h: number;
  success_24h: number;
  failed_24h: number;
  cost_24h_usd: string;
};

export type ProcessingHealth = {
  pending: number;
  processed_total: number;
  failed_total: number;
  skipped_total: number;
  processed_24h: number;
  failed_24h: number;
};

export type Totals = {
  raw_items: number;
  embeddings: number;
  entities: number;
  events: number;
  apify_runs: number;
  apify_total_usd: string;
  gemini_total_usd: string;
};

export async function getTotals(): Promise<Totals> {
  const r = await db.execute(sql`
    SELECT
      (SELECT count(*) FROM marketing.marketing_raw_items)::int                                  AS raw_items,
      (SELECT count(*) FROM marketing.marketing_embeddings)::int                                 AS embeddings,
      (SELECT count(*) FROM marketing.marketing_extracted_entities)::int                         AS entities,
      (SELECT count(*) FROM marketing.marketing_events)::int                                     AS events,
      (SELECT count(*) FROM marketing.marketing_apify_runs)::int                                 AS apify_runs,
      (SELECT coalesce(sum(total_cost_usd), 0)::text FROM marketing.marketing_apify_runs)        AS apify_total_usd,
      (SELECT coalesce(sum(cost_usd), 0)::text FROM marketing.marketing_events)                  AS gemini_total_usd
  `);
  return (r as unknown as { rows: Totals[] }).rows[0]!;
}

export async function getSourceHealth(): Promise<SourceHealth[]> {
  const r = await db.execute(sql`
    SELECT * FROM marketing.v_source_health ORDER BY tier, source_slug
  `);
  return (r as unknown as { rows: SourceHealth[] }).rows;
}

export async function getProcessingHealth(): Promise<ProcessingHealth> {
  const r = await db.execute(sql`SELECT * FROM marketing.v_processing_health`);
  return (r as unknown as { rows: ProcessingHealth[] }).rows[0]!;
}

export type ItemRow = {
  id: number;
  source_slug: string;
  source_tier: number;
  kol_id: number | null;
  kol_name: string | null;
  kol_tier: number | null;
  external_id: string;
  external_url: string | null;
  title: string | null;
  body: string | null;
  author_handle: string | null;
  published_at: Date | null;
  created_at: Date;
  metrics: Record<string, unknown> | null;
  processing_status: string;
  is_relevant: boolean | null;
  is_lead_signal: boolean | null;
  relevance_reasoning: string | null;
  // computed in SQL
  video_url: string | null;       // best mp4 variant if present
  top_concepts: string[] | null;  // up to 3 concepts from extracted entities
};

export type SortKey = "published" | "likes";

export type ItemFilters = {
  source?: string;
  kolId?: number;
  q?: string;
  excludeRetweets?: boolean;
  relevantOnly?: boolean;
  leadOnly?: boolean;
  sort?: SortKey;
  page?: number;
  pageSize?: number;
};

export async function listItems(f: ItemFilters): Promise<{
  rows: ItemRow[];
  total: number;
}> {
  const page = Math.max(1, f.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, f.pageSize ?? 30));
  const offset = (page - 1) * pageSize;

  const conditions = [sql`true`];
  if (f.source) conditions.push(sql`s.slug = ${f.source}`);
  if (f.kolId) conditions.push(sql`ri.kol_id = ${f.kolId}`);
  if (f.q) conditions.push(sql`(ri.title ILIKE ${"%" + f.q + "%"} OR ri.body ILIKE ${"%" + f.q + "%"})`);
  if (f.excludeRetweets) conditions.push(sql`coalesce((ri.payload->>'isRetweet')::bool, false) IS FALSE`);
  if (f.relevantOnly) conditions.push(sql`ri.is_relevant = true`);
  if (f.leadOnly) conditions.push(sql`ri.is_lead_signal = true`);

  const whereClause = conditions.reduce((acc, c, i) => (i === 0 ? c : sql`${acc} AND ${c}`));

  // Sort: published (default) or likes desc.
  // For likes we look at metrics->>'likes' (X, LinkedIn, IG) or metrics->>'points' (HN).
  const orderBy =
    f.sort === "likes"
      ? sql`coalesce((ri.metrics->>'likes')::numeric, (ri.metrics->>'points')::numeric, 0) DESC NULLS LAST, ri.id DESC`
      : sql`ri.published_at DESC NULLS LAST, ri.id DESC`;

  const rowsR = await db.execute(sql`
    SELECT ri.id, s.slug AS source_slug, s.tier AS source_tier,
           ri.kol_id, k.display_name AS kol_name, k.tier AS kol_tier,
           ri.external_id, ri.external_url, ri.title, ri.body, ri.author_handle,
           ri.published_at, ri.created_at, ri.metrics, ri.processing_status,
           ri.is_relevant, ri.is_lead_signal, ri.relevance_reasoning,
           -- best mp4 variant from Twitter extendedEntities (X items only)
           (
             SELECT v->>'url'
             FROM jsonb_array_elements(coalesce(ri.payload->'extendedEntities'->'media', '[]'::jsonb)) m,
                  jsonb_array_elements(coalesce(m->'video_info'->'variants', '[]'::jsonb)) v
             WHERE v->>'content_type' = 'video/mp4'
             ORDER BY (v->>'bitrate')::int DESC NULLS LAST
             LIMIT 1
           ) AS video_url,
           -- top 3 concept terms from extracted entities
           (
             SELECT array_agg(entity_value)
             FROM (
               SELECT entity_value FROM marketing.marketing_extracted_entities
               WHERE raw_item_id = ri.id AND entity_type = 'concept'
               ORDER BY id LIMIT 3
             ) t
           ) AS top_concepts
    FROM marketing.marketing_raw_items ri
    JOIN marketing.marketing_sources s ON s.id = ri.source_id
    LEFT JOIN marketing.marketing_kols k ON k.id = ri.kol_id
    WHERE ${whereClause}
    ORDER BY ${orderBy}
    LIMIT ${pageSize} OFFSET ${offset}
  `);

  const totalR = await db.execute(sql`
    SELECT count(*)::int AS c
    FROM marketing.marketing_raw_items ri
    JOIN marketing.marketing_sources s ON s.id = ri.source_id
    LEFT JOIN marketing.marketing_kols k ON k.id = ri.kol_id
    WHERE ${whereClause}
  `);

  return {
    rows: (rowsR as unknown as { rows: ItemRow[] }).rows,
    total: (totalR as unknown as { rows: { c: number }[] }).rows[0]?.c ?? 0,
  };
}

export type ItemDetail = ItemRow & {
  payload: Record<string, unknown> | null;
  image_urls: string[] | null;
  content_hash: string;
  processed_at: Date | null;
  embedding_model: string | null;
};

export async function getItemDetail(id: number): Promise<ItemDetail | null> {
  const r = await db.execute(sql`
    SELECT ri.id, s.slug AS source_slug, s.tier AS source_tier,
           ri.kol_id, k.display_name AS kol_name, k.tier AS kol_tier,
           ri.external_id, ri.external_url, ri.title, ri.body, ri.author_handle,
           ri.published_at, ri.created_at, ri.metrics, ri.processing_status,
           ri.payload, ri.image_urls, ri.content_hash, ri.processed_at,
           ri.is_relevant, ri.is_lead_signal, ri.relevance_reasoning,
           e.model AS embedding_model,
           (
             SELECT v->>'url'
             FROM jsonb_array_elements(coalesce(ri.payload->'extendedEntities'->'media', '[]'::jsonb)) m,
                  jsonb_array_elements(coalesce(m->'video_info'->'variants', '[]'::jsonb)) v
             WHERE v->>'content_type' = 'video/mp4'
             ORDER BY (v->>'bitrate')::int DESC NULLS LAST
             LIMIT 1
           ) AS video_url,
           (
             SELECT array_agg(entity_value)
             FROM (
               SELECT entity_value FROM marketing.marketing_extracted_entities
               WHERE raw_item_id = ri.id AND entity_type = 'concept'
               ORDER BY id LIMIT 3
             ) t
           ) AS top_concepts
    FROM marketing.marketing_raw_items ri
    JOIN marketing.marketing_sources s ON s.id = ri.source_id
    LEFT JOIN marketing.marketing_kols k ON k.id = ri.kol_id
    LEFT JOIN marketing.marketing_embeddings e ON e.raw_item_id = ri.id
    WHERE ri.id = ${id}
  `);
  return (r as unknown as { rows: ItemDetail[] }).rows[0] ?? null;
}

// Look up a parent HN story by HN id (used for showing context on a comment detail page)
export async function getHnStoryByExternalId(
  hnStoryId: number,
): Promise<{ id: number; title: string | null; body: string | null; author_handle: string | null } | null> {
  const r = await db.execute(sql`
    SELECT id, title, body, author_handle
    FROM marketing.marketing_raw_items
    WHERE external_id = ${"hn-story-" + hnStoryId}
    LIMIT 1
  `);
  return (
    (r as unknown as { rows: { id: number; title: string | null; body: string | null; author_handle: string | null }[] })
      .rows[0] ?? null
  );
}

export type EntityRow = { entity_type: string; entity_value: string };

export async function getItemEntities(rawItemId: number): Promise<EntityRow[]> {
  const r = await db.execute(sql`
    SELECT entity_type, entity_value FROM marketing.marketing_extracted_entities
    WHERE raw_item_id = ${rawItemId} ORDER BY entity_type, entity_value
  `);
  return (r as unknown as { rows: EntityRow[] }).rows;
}

export type KolWithStats = {
  id: number;
  display_name: string;
  tier: number | null;
  linkedin_handle: string | null;
  x_handle: string | null;
  instagram_handle: string | null;
  youtube_channel_id: string | null;
  notes: string | null;
  items: number;
  avg_likes: number | null;
  last_seen_at: Date | null;
};

export async function listKols(): Promise<KolWithStats[]> {
  const r = await db.execute(sql`
    SELECT k.id, k.display_name, k.tier, k.linkedin_handle, k.x_handle,
           k.instagram_handle, k.youtube_channel_id, k.notes,
           coalesce(stats.items, 0)::int AS items,
           round(stats.avg_likes::numeric, 0)::int AS avg_likes,
           stats.last_seen_at
    FROM marketing.marketing_kols k
    LEFT JOIN LATERAL (
      SELECT count(*) AS items,
             avg((metrics->>'likes')::int) AS avg_likes,
             max(created_at) AS last_seen_at
      FROM marketing.marketing_raw_items WHERE kol_id = k.id
    ) stats ON true
    ORDER BY stats.items DESC NULLS LAST, k.tier NULLS LAST, k.display_name
  `);
  return (r as unknown as { rows: KolWithStats[] }).rows;
}

export type FlagCounts = {
  relevant_7d: number;
  lead_signal_7d: number;
  relevant_24h: number;
  lead_signal_24h: number;
};

export async function getFlagCounts(): Promise<FlagCounts> {
  const r = await db.execute(sql`
    SELECT
      count(*) FILTER (WHERE is_relevant = true AND created_at > now() - interval '7 days')::int AS relevant_7d,
      count(*) FILTER (WHERE is_lead_signal = true AND created_at > now() - interval '7 days')::int AS lead_signal_7d,
      count(*) FILTER (WHERE is_relevant = true AND created_at > now() - interval '24 hours')::int AS relevant_24h,
      count(*) FILTER (WHERE is_lead_signal = true AND created_at > now() - interval '24 hours')::int AS lead_signal_24h
    FROM marketing.marketing_raw_items
  `);
  return (r as unknown as { rows: FlagCounts[] }).rows[0]!;
}

export type ConceptRow = { entity_value: string; mentions: number };

export async function topEntities(
  type: "concept" | "person" | "company" | "product",
  limit = 25,
  minMentions = 2,
): Promise<ConceptRow[]> {
  const r = await db.execute(sql`
    SELECT entity_value, count(*)::int AS mentions
    FROM marketing.marketing_extracted_entities
    WHERE entity_type = ${type}
    GROUP BY entity_value
    HAVING count(*) >= ${minMentions}
    ORDER BY 2 DESC
    LIMIT ${limit}
  `);
  return (r as unknown as { rows: ConceptRow[] }).rows;
}
