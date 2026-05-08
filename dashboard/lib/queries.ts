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
  curated: boolean;
  curation_source: string | null;
  // computed in SQL
  video_url: string | null;       // best mp4 variant if present
  top_concepts: string[] | null;  // up to 3 concepts from extracted entities
};

export type SortKey = "published" | "likes";
export type HnTrack = "firehose" | "ai_news" | "show_hn_github";
export type RssTrack = "lab" | "news" | "kol" | "aggregator" | "vertical";

export type ItemFilters = {
  source?: string;
  kolId?: number;
  q?: string;
  excludeRetweets?: boolean;
  relevantOnly?: boolean;
  leadOnly?: boolean;
  curatedOnly?: boolean;
  hnTrack?: HnTrack;
  rssTrack?: RssTrack;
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
  if (f.curatedOnly) conditions.push(sql`ri.curated = true`);
  if (f.hnTrack) conditions.push(sql`ri.metrics->>'hn_track' = ${f.hnTrack}`);
  if (f.rssTrack) conditions.push(sql`ri.metrics->>'rss_track' = ${f.rssTrack}`);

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
           ri.curated, ri.curation_source,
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

// ─── Costs (Phase A.2) ───────────────────────────────────────────────────

export type CostHeadline = {
  apify_total: string;
  apify_24h: string;
  apify_7d: string;
  apify_30d: string;
  gemini_total: string;
  gemini_24h: string;
  gemini_7d: string;
  gemini_30d: string;
  total_total: string;
  total_24h: string;
  total_7d: string;
  total_30d: string;
};

export async function getCostHeadline(): Promise<CostHeadline> {
  const r = await db.execute(sql`
    WITH apify AS (
      SELECT
        coalesce(sum(total_cost_usd), 0)::numeric                                                            AS total,
        coalesce(sum(total_cost_usd) FILTER (WHERE started_at > now() - interval '24 hours'), 0)::numeric    AS d24h,
        coalesce(sum(total_cost_usd) FILTER (WHERE started_at > now() - interval '7 days'),  0)::numeric     AS d7d,
        coalesce(sum(total_cost_usd) FILTER (WHERE started_at > now() - interval '30 days'), 0)::numeric     AS d30d
      FROM marketing.marketing_apify_runs
    ),
    gemini AS (
      SELECT
        coalesce(sum(cost_usd), 0)::numeric                                                                 AS total,
        coalesce(sum(cost_usd) FILTER (WHERE occurred_at > now() - interval '24 hours'), 0)::numeric        AS d24h,
        coalesce(sum(cost_usd) FILTER (WHERE occurred_at > now() - interval '7 days'),  0)::numeric         AS d7d,
        coalesce(sum(cost_usd) FILTER (WHERE occurred_at > now() - interval '30 days'), 0)::numeric         AS d30d
      FROM marketing.marketing_events
      WHERE cost_usd IS NOT NULL
    )
    SELECT
      a.total::text  AS apify_total,
      a.d24h::text   AS apify_24h,
      a.d7d::text    AS apify_7d,
      a.d30d::text   AS apify_30d,
      g.total::text  AS gemini_total,
      g.d24h::text   AS gemini_24h,
      g.d7d::text    AS gemini_7d,
      g.d30d::text   AS gemini_30d,
      (a.total + g.total)::text AS total_total,
      (a.d24h  + g.d24h)::text  AS total_24h,
      (a.d7d   + g.d7d)::text   AS total_7d,
      (a.d30d  + g.d30d)::text  AS total_30d
    FROM apify a, gemini g
  `);
  return (r as unknown as { rows: CostHeadline[] }).rows[0]!;
}

export type DailyCostRow = {
  day: string;
  apify_cost: string;
  gemini_cost: string;
  total_cost: string;
  apify_runs: number;
  gemini_events: number;
};

export async function getDailyCosts(daysBack = 30): Promise<DailyCostRow[]> {
  // Generate every day in the window, even if no spend, so the chart has bars.
  const r = await db.execute(sql`
    WITH days AS (
      SELECT generate_series(
        date_trunc('day', now() - (${daysBack} - 1) * interval '1 day'),
        date_trunc('day', now()),
        interval '1 day'
      )::date AS day
    ),
    apify AS (
      SELECT
        date_trunc('day', started_at)::date AS day,
        sum(total_cost_usd)::numeric        AS spend,
        count(*)::int                        AS runs
      FROM marketing.marketing_apify_runs
      WHERE started_at >= now() - (${daysBack} - 1) * interval '1 day'
      GROUP BY 1
    ),
    gemini AS (
      SELECT
        date_trunc('day', occurred_at)::date AS day,
        sum(cost_usd)::numeric                AS spend,
        count(*)::int                          AS events
      FROM marketing.marketing_events
      WHERE occurred_at >= now() - (${daysBack} - 1) * interval '1 day'
        AND cost_usd IS NOT NULL
      GROUP BY 1
    )
    SELECT
      d.day::text                                      AS day,
      coalesce(a.spend, 0)::text                       AS apify_cost,
      coalesce(g.spend, 0)::text                       AS gemini_cost,
      (coalesce(a.spend, 0) + coalesce(g.spend, 0))::text AS total_cost,
      coalesce(a.runs, 0)::int                         AS apify_runs,
      coalesce(g.events, 0)::int                       AS gemini_events
    FROM days d
    LEFT JOIN apify a USING (day)
    LEFT JOIN gemini g USING (day)
    ORDER BY d.day
  `);
  return (r as unknown as { rows: DailyCostRow[] }).rows;
}

export type ApifyActorCost = {
  actor: string;
  runs: number;
  spend: string;
  last_run_at: Date | null;
};

export async function getApifyActorBreakdown(): Promise<ApifyActorCost[]> {
  const r = await db.execute(sql`
    SELECT
      actor,
      count(*)::int                       AS runs,
      coalesce(sum(total_cost_usd), 0)::text AS spend,
      max(started_at)                     AS last_run_at
    FROM marketing.marketing_apify_runs
    GROUP BY actor
    ORDER BY sum(total_cost_usd) DESC NULLS LAST
  `);
  return (r as unknown as { rows: ApifyActorCost[] }).rows;
}

export type GeminiEventCost = {
  event_type: string;
  events: number;
  spend: string;
  last_occurred_at: Date | null;
};

export async function getGeminiEventBreakdown(): Promise<GeminiEventCost[]> {
  const r = await db.execute(sql`
    SELECT
      event_type,
      count(*)::int                AS events,
      coalesce(sum(cost_usd), 0)::text AS spend,
      max(occurred_at)             AS last_occurred_at
    FROM marketing.marketing_events
    WHERE cost_usd IS NOT NULL
    GROUP BY event_type
    ORDER BY sum(cost_usd) DESC NULLS LAST
  `);
  return (r as unknown as { rows: GeminiEventCost[] }).rows;
}

export type RecentCostRun = {
  source: "apify" | "gemini";
  label: string;
  cost: string;
  occurred_at: Date;
  detail: string | null;
};

export async function getRecentCostRuns(limit = 20): Promise<RecentCostRun[]> {
  const r = await db.execute(sql`
    SELECT * FROM (
      SELECT
        'apify'::text                          AS source,
        actor                                  AS label,
        coalesce(total_cost_usd, 0)::text      AS cost,
        coalesce(completed_at, started_at)     AS occurred_at,
        run_id                                 AS detail
      FROM marketing.marketing_apify_runs
      WHERE total_cost_usd IS NOT NULL
      UNION ALL
      SELECT
        'gemini'::text                         AS source,
        event_type                             AS label,
        coalesce(cost_usd, 0)::text            AS cost,
        occurred_at,
        coalesce(actor, '')                    AS detail
      FROM marketing.marketing_events
      WHERE cost_usd IS NOT NULL AND cost_usd > 0
    ) all_runs
    ORDER BY occurred_at DESC
    LIMIT ${limit}
  `);
  return (r as unknown as { rows: RecentCostRun[] }).rows;
}

export type GraphNode = {
  id: string;
  type: "center" | "umbrella" | "subtopic";
  label: string;
  data: {
    slug?: string;
    parent_topic_slug?: string;
    item_count?: number;
    stage?: string;
    entity_type?: "person" | "company" | "product" | "concept";
    entity_value?: string;
  };
};

export type GraphEdge = {
  id: string;
  source: string;
  target: string;
};

export async function getTopicGraph(opts: {
  detail: boolean;
  topUmbrellas?: number;
  subtopicsPerUmbrella?: number;
}): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> {
  const detail = opts.detail;
  const N = detail ? (opts.topUmbrellas ?? 12) : 200; // 200 = effectively all
  const M = opts.subtopicsPerUmbrella ?? 5;

  const topics = await listTopics({ sort: "score", limit: N });
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];

  nodes.push({
    id: "center",
    type: "center",
    label: `Trends · ${topics.length} topics`,
    data: {},
  });

  for (const t of topics) {
    const uid = `t${t.id}`;
    nodes.push({
      id: uid,
      type: "umbrella",
      label: t.name,
      data: { slug: t.slug, item_count: t.item_count, stage: t.stage },
    });
    edges.push({ id: `e-center-${uid}`, source: "center", target: uid });
  }

  if (detail && topics.length > 0) {
    const subtopicsMap = await getSubtopicsForTopics(topics.map((t) => t.id));
    for (const t of topics) {
      const subs = (subtopicsMap.get(t.id) ?? []).slice(0, M);
      const uid = `t${t.id}`;
      for (const s of subs) {
        const sid = `s${s.id}`;
        nodes.push({
          id: sid,
          type: "subtopic",
          label: s.display_value,
          data: {
            parent_topic_slug: t.slug,
            entity_type: s.entity_type,
            entity_value: s.entity_value,
            item_count: s.item_count,
          },
        });
        edges.push({ id: `e-${uid}-${sid}`, source: uid, target: sid });
      }
    }
  }

  return { nodes, edges };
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

// ─── GitHub trending ─────────────────────────────────────────────────────

export type GithubRepoRow = {
  id: number;
  full_name: string;
  owner: string;
  description: string | null;
  language: string | null;
  topics: string[] | null;
  html_url: string;
  created_at: Date;
  pushed_at: Date | null;
  archived: boolean;
  fork: boolean;
  matched_topic: string | null;
  latest_date: string;
  stars: number;
  forks: number;
  watchers: number;
  open_issues: number;
};

export type GithubGrowthRow = GithubRepoRow & {
  today_stars: number;
  prev_stars: number;
  today_date: string;
  prev_date: string;
  stars_delta: number;
  stars_delta_pct: string | null;
};

export type GithubMeta = {
  total_repos: number;
  total_snapshots: number;
  earliest_snapshot: string | null;
  latest_snapshot: string | null;
  has_day_history: boolean;
  has_week_history: boolean;
};

export async function getGithubMeta(): Promise<GithubMeta> {
  const r = await db.execute(sql`
    WITH snap AS (
      SELECT
        count(*)::int AS n,
        min(snapshot_date)::text AS earliest,
        max(snapshot_date)::text AS latest
      FROM marketing.marketing_github_repo_snapshots
    )
    SELECT
      (SELECT count(*)::int FROM marketing.marketing_github_repos) AS total_repos,
      n  AS total_snapshots,
      earliest AS earliest_snapshot,
      latest   AS latest_snapshot,
      (SELECT EXISTS(
         SELECT 1 FROM marketing.marketing_github_repo_snapshots s1
         JOIN marketing.marketing_github_repo_snapshots s2 ON s1.repo_id = s2.repo_id
         WHERE s1.snapshot_date < s2.snapshot_date
         LIMIT 1)) AS has_day_history,
      (SELECT EXISTS(
         SELECT 1 FROM marketing.marketing_github_repo_snapshots s1
         JOIN marketing.marketing_github_repo_snapshots s2 ON s1.repo_id = s2.repo_id
         WHERE s1.snapshot_date <= s2.snapshot_date - INTERVAL '7 days'
         LIMIT 1)) AS has_week_history
    FROM snap
  `);
  return (r as unknown as { rows: GithubMeta[] }).rows[0]!;
}

export async function getGithubTopCurrent(limit = 200): Promise<GithubRepoRow[]> {
  const r = await db.execute(sql`
    SELECT * FROM marketing.v_github_repos_latest
    ORDER BY stars DESC
    LIMIT ${limit}
  `);
  return (r as unknown as { rows: GithubRepoRow[] }).rows;
}

export async function getGithubRecentlyCreated(limit = 200): Promise<GithubRepoRow[]> {
  const r = await db.execute(sql`
    SELECT * FROM marketing.v_github_recently_created
    ORDER BY stars DESC
    LIMIT ${limit}
  `);
  return (r as unknown as { rows: GithubRepoRow[] }).rows;
}

export async function getGithubGrowingDay(limit = 200): Promise<GithubGrowthRow[]> {
  const r = await db.execute(sql`
    SELECT g.*, r.topics, r.created_at, r.pushed_at, r.archived, r.fork,
           r.owner, r.html_url AS repo_url,
           (SELECT s.snapshot_date::text FROM marketing.marketing_github_repo_snapshots s
              WHERE s.repo_id = g.repo_id ORDER BY s.snapshot_date DESC LIMIT 1) AS latest_date,
           (SELECT s.stars FROM marketing.marketing_github_repo_snapshots s
              WHERE s.repo_id = g.repo_id ORDER BY s.snapshot_date DESC LIMIT 1) AS stars,
           (SELECT s.forks FROM marketing.marketing_github_repo_snapshots s
              WHERE s.repo_id = g.repo_id ORDER BY s.snapshot_date DESC LIMIT 1) AS forks,
           g.repo_id AS id
    FROM marketing.v_github_growing_day g
    JOIN marketing.marketing_github_repos r ON r.id = g.repo_id
    WHERE g.stars_delta > 0
    ORDER BY g.stars_delta DESC
    LIMIT ${limit}
  `);
  return (r as unknown as { rows: GithubGrowthRow[] }).rows;
}

export async function getGithubGrowingWeek(limit = 200): Promise<GithubGrowthRow[]> {
  const r = await db.execute(sql`
    SELECT g.*, r.topics, r.created_at, r.pushed_at, r.archived, r.fork,
           r.owner, r.html_url AS repo_url,
           (SELECT s.snapshot_date::text FROM marketing.marketing_github_repo_snapshots s
              WHERE s.repo_id = g.repo_id ORDER BY s.snapshot_date DESC LIMIT 1) AS latest_date,
           (SELECT s.stars FROM marketing.marketing_github_repo_snapshots s
              WHERE s.repo_id = g.repo_id ORDER BY s.snapshot_date DESC LIMIT 1) AS stars,
           (SELECT s.forks FROM marketing.marketing_github_repo_snapshots s
              WHERE s.repo_id = g.repo_id ORDER BY s.snapshot_date DESC LIMIT 1) AS forks,
           g.repo_id AS id
    FROM marketing.v_github_growing_week g
    JOIN marketing.marketing_github_repos r ON r.id = g.repo_id
    WHERE g.stars_delta > 0
    ORDER BY g.stars_delta DESC
    LIMIT ${limit}
  `);
  return (r as unknown as { rows: GithubGrowthRow[] }).rows;
}

// ─── Topics (Phase A) ───────────────────────────────────────────────────

export type TopicRow = {
  id: number;
  run_id: number;
  name: string;
  slug: string;
  blurb: string | null;
  velocity_24h: number;
  velocity_7d: number;
  source_spread: number;
  source_slugs: string[];
  stage: "emerging" | "building" | "peaked" | "fading";
  item_count: number;
  kol_count: number;
  top_kol_ids: number[];
  first_seen_at: Date;
  last_seen_at: Date;
  created_at: Date;
  daily_score?: string | number;
};

export type SubtopicRow = {
  id: number;
  topic_id: number;
  entity_type: "person" | "company" | "product" | "concept";
  entity_value: string;
  display_value: string;
  rank: number;
  item_count: number;
};

export type TopicWithExamples = TopicRow & {
  examples: TopicExampleItem[];
  top_kols: { id: number; name: string; tier: number | null }[];
  subtopics: SubtopicRow[];
};

export type TopicExampleItem = {
  raw_item_id: number;
  title: string | null;
  body_excerpt: string | null;
  source_slug: string;
  source_tier: number;
  author_handle: string | null;
  external_url: string | null;
  published_at: Date | null;
  engagement: number;
  kol_name: string | null;
};

export type TopicRunInfo = {
  id: number;
  started_at: Date;
  completed_at: Date | null;
  status: string;
  item_count: number;
  topic_count: number;
  cost_usd: string | null;
  is_active: boolean;
};

export async function getActiveTopicRun(): Promise<TopicRunInfo | null> {
  const r = await db.execute(sql`
    SELECT id, started_at, completed_at, status, item_count, topic_count,
           cost_usd, is_active
    FROM marketing.marketing_topic_runs
    WHERE is_active = true
    ORDER BY id DESC
    LIMIT 1
  `);
  const rows = (r as unknown as { rows: TopicRunInfo[] }).rows;
  return rows[0] ?? null;
}

export async function listTopics(opts: {
  stage?: "emerging" | "building" | "peaked" | "fading";
  minSpread?: number;
  sort?: "velocity" | "items" | "freshness" | "score";
  limit?: number;
} = {}): Promise<TopicRow[]> {
  const conditions = [sql`1=1`];
  if (opts.stage) conditions.push(sql`stage = ${opts.stage}`);
  if (opts.minSpread != null) conditions.push(sql`source_spread >= ${opts.minSpread}`);
  const where = conditions.reduce((acc, c, i) => (i === 0 ? c : sql`${acc} AND ${c}`));

  const orderBy =
    opts.sort === "items"
      ? sql`item_count DESC`
      : opts.sort === "freshness"
        ? sql`last_seen_at DESC`
        : opts.sort === "score"
          ? sql`daily_score DESC`
          : sql`velocity_24h DESC, item_count DESC`;

  const limit = opts.limit ?? 200;

  const r = await db.execute(sql`
    SELECT id, run_id, name, slug, blurb, velocity_24h, velocity_7d,
           source_spread, source_slugs, stage, item_count, kol_count,
           top_kol_ids, first_seen_at, last_seen_at, created_at,
           ${opts.sort === "score" ? sql`daily_score` : sql`NULL::numeric AS daily_score`}
    FROM ${opts.sort === "score" ? sql`marketing.v_topics_daily_brief` : sql`marketing.v_topics_active`}
    WHERE ${where}
    ORDER BY ${orderBy}
    LIMIT ${limit}
  `);
  return (r as unknown as { rows: TopicRow[] }).rows;
}

async function getTopicExamples(topicId: number, n = 3): Promise<TopicExampleItem[]> {
  const r = await db.execute(sql`
    SELECT
      v.raw_item_id,
      v.title,
      coalesce(left(v.body, 280), '') AS body_excerpt,
      v.source_slug,
      v.source_tier,
      v.author_handle,
      v.external_url,
      v.published_at,
      coalesce(
        (v.metrics->>'likes')::int,
        (v.metrics->>'points')::int,
        (v.metrics->>'engagement')::int,
        0
      ) AS engagement,
      v.kol_name
    FROM marketing.v_topic_items_full v
    WHERE v.topic_id = ${topicId}
    ORDER BY engagement DESC NULLS LAST, v.published_at DESC NULLS LAST
    LIMIT ${n}
  `);
  return (r as unknown as { rows: TopicExampleItem[] }).rows;
}

export async function getSubtopicsForTopic(topicId: number, limit = 8): Promise<SubtopicRow[]> {
  const r = await db.execute(sql`
    SELECT id, topic_id, entity_type, entity_value, display_value, rank, item_count
    FROM marketing.marketing_topic_subtopics
    WHERE topic_id = ${topicId}
    ORDER BY rank
    LIMIT ${limit}
  `);
  return (r as unknown as { rows: SubtopicRow[] }).rows;
}

export async function getSubtopicsForTopics(topicIds: number[]): Promise<Map<number, SubtopicRow[]>> {
  if (topicIds.length === 0) return new Map();
  const idList = sql.join(
    topicIds.map((id) => sql`${id}`),
    sql`, `,
  );
  const r = await db.execute(sql`
    SELECT id, topic_id, entity_type, entity_value, display_value, rank, item_count
    FROM marketing.marketing_topic_subtopics
    WHERE topic_id IN (${idList})
    ORDER BY topic_id, rank
  `);
  const rows = (r as unknown as { rows: SubtopicRow[] }).rows;
  const map = new Map<number, SubtopicRow[]>();
  for (const row of rows) {
    const tid = Number(row.topic_id);
    if (!map.has(tid)) map.set(tid, []);
    map.get(tid)!.push(row);
  }
  return map;
}

async function getTopicTopKols(topKolIds: number[]) {
  const ids = topKolIds.map(Number).filter(Number.isFinite);
  if (ids.length === 0) return [];
  // Drizzle spreads array bindings into separate params — `ANY($1)` becomes
  // `ANY(($1,$2,$3))` which is invalid. Use IN with a sql.join list instead.
  const idList = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
  const r = await db.execute(sql`
    SELECT id, display_name AS name, tier
    FROM marketing.marketing_kols
    WHERE id IN (${idList})
    ORDER BY tier NULLS LAST, display_name
  `);
  return (r as unknown as { rows: { id: number; name: string; tier: number | null }[] }).rows;
}

export type CuratedHighlight = {
  topic_id: number;
  topic_name: string;
  topic_slug: string;
  curated_count: number;
  reel_titles: string[];
  reel_hooks: string[];
  reel_external_urls: string[];
};

export async function getCuratedHighlights(limit = 5): Promise<CuratedHighlight[]> {
  // Topics from the active run that contain at least one curated reel.
  // Returns topic info + the curated reels' titles + hook texts for preview.
  const r = await db.execute(sql`
    SELECT
      t.id          AS topic_id,
      t.name        AS topic_name,
      t.slug        AS topic_slug,
      t.velocity_24h,
      count(DISTINCT ri.id) FILTER (WHERE ri.curated = true)::int AS curated_count,
      array_agg(DISTINCT ri.title) FILTER (WHERE ri.curated = true)         AS reel_titles,
      array_agg(DISTINCT (ri.metrics->>'hook_text')) FILTER (WHERE ri.curated = true) AS reel_hooks,
      array_agg(DISTINCT ri.external_url) FILTER (WHERE ri.curated = true)  AS reel_external_urls
    FROM marketing.v_topics_active t
    JOIN marketing.marketing_topic_items ti ON ti.topic_id = t.id
    JOIN marketing.marketing_raw_items   ri ON ri.id = ti.raw_item_id
    GROUP BY t.id, t.name, t.slug, t.velocity_24h
    HAVING count(*) FILTER (WHERE ri.curated = true) > 0
    ORDER BY count(*) FILTER (WHERE ri.curated = true) DESC,
             t.velocity_24h DESC
    LIMIT ${limit}
  `);
  return (r as unknown as { rows: CuratedHighlight[] }).rows;
}

export async function getDailyBrief(): Promise<{
  top: TopicWithExamples | null;
  runners: TopicWithExamples[];
}> {
  const topics = await listTopics({ sort: "score", limit: 6 });
  if (topics.length === 0) return { top: null, runners: [] };
  const subtopicsMap = await getSubtopicsForTopics(topics.map((t) => t.id));
  const enriched = await Promise.all(
    topics.map(async (t) => {
      const [examples, top_kols] = await Promise.all([
        getTopicExamples(t.id, 3),
        getTopicTopKols(t.top_kol_ids),
      ]);
      return {
        ...t,
        examples,
        top_kols,
        subtopics: subtopicsMap.get(t.id) ?? [],
      };
    }),
  );
  return { top: enriched[0]!, runners: enriched.slice(1, 6) };
}

export async function getTopicById(idOrSlug: number | string): Promise<TopicWithExamples | null> {
  const condition =
    typeof idOrSlug === "number"
      ? sql`id = ${idOrSlug}`
      : sql`slug = ${idOrSlug}`;
  const r = await db.execute(sql`
    SELECT id, run_id, name, slug, blurb, velocity_24h, velocity_7d,
           source_spread, source_slugs, stage, item_count, kol_count,
           top_kol_ids, first_seen_at, last_seen_at, created_at
    FROM marketing.v_topics_active
    WHERE ${condition}
    LIMIT 1
  `);
  const rows = (r as unknown as { rows: TopicRow[] }).rows;
  const t = rows[0];
  if (!t) return null;
  const [examples, top_kols, subtopics] = await Promise.all([
    getTopicExamples(t.id, 50),
    getTopicTopKols(t.top_kol_ids),
    getSubtopicsForTopic(t.id, 8),
  ]);
  return { ...t, examples, top_kols, subtopics };
}

export async function getTopicItemsForSubtopic(
  topicId: number,
  subtopicEntityValue: string,
): Promise<TopicExampleItem[]> {
  // Items in this topic that mention the given entity (case-insensitive).
  const r = await db.execute(sql`
    SELECT
      v.raw_item_id,
      v.title,
      coalesce(left(v.body, 280), '') AS body_excerpt,
      v.source_slug,
      v.source_tier,
      v.author_handle,
      v.external_url,
      v.published_at,
      coalesce(
        (v.metrics->>'likes')::int,
        (v.metrics->>'points')::int,
        (v.metrics->>'engagement')::int,
        0
      ) AS engagement,
      v.kol_name
    FROM marketing.v_topic_items_full v
    JOIN marketing.marketing_extracted_entities e
      ON e.raw_item_id = v.raw_item_id
     AND lower(e.entity_value) = lower(${subtopicEntityValue})
    WHERE v.topic_id = ${topicId}
    GROUP BY v.raw_item_id, v.title, v.body, v.source_slug, v.source_tier,
             v.author_handle, v.external_url, v.published_at, v.metrics, v.kol_name
    ORDER BY engagement DESC NULLS LAST, v.published_at DESC NULLS LAST
  `);
  return (r as unknown as { rows: TopicExampleItem[] }).rows;
}

export type TopicItemsBySource = Record<string, TopicExampleItem[]>;

export async function getTopicItemsGrouped(topicId: number): Promise<TopicItemsBySource> {
  const r = await db.execute(sql`
    SELECT
      v.raw_item_id,
      v.title,
      coalesce(left(v.body, 280), '') AS body_excerpt,
      v.source_slug,
      v.source_tier,
      v.author_handle,
      v.external_url,
      v.published_at,
      coalesce(
        (v.metrics->>'likes')::int,
        (v.metrics->>'points')::int,
        (v.metrics->>'engagement')::int,
        0
      ) AS engagement,
      v.kol_name
    FROM marketing.v_topic_items_full v
    WHERE v.topic_id = ${topicId}
    ORDER BY v.source_slug, engagement DESC NULLS LAST
  `);
  const rows = (r as unknown as { rows: TopicExampleItem[] }).rows;
  const out: TopicItemsBySource = {};
  for (const row of rows) {
    if (!out[row.source_slug]) out[row.source_slug] = [];
    out[row.source_slug]!.push(row);
  }
  return out;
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
