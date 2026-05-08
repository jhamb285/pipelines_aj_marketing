// Marketing ingestion schema — par1k automations § marketing/trend-ideation.
// Lives in a SEPARATE Postgres database (`marketing` on cluster aj:2420), not the
// platform DB. Has its own drizzle config + migrations folder so platform's
// db:migrate never touches these tables.
//
// Plan: /Users/arpitjhamb/.claude/plans/go-thru-the-2-jolly-bonbon.md
// Extension log: ./EXTENSIONS.md

import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const marketing = pgSchema("marketing");

export const marketingSourceSlug = marketing.enum("marketing_source_slug", [
  "github",
  "hn",
  "reddit",
  "rss",
  "product_hunt",
  "youtube",
  "google_trends",
  "linkedin",
  "x_kols",
  "x_trends",
  "instagram",
  // Phase A.6 — curated reels from jhamb285/instagram_reels_analysis
  "instagram_reels_curated",
]);

export const marketingScrapeStatus = marketing.enum("marketing_scrape_status", [
  "running",
  "success",
  "failed",
]);

export const marketingProcessingStatus = marketing.enum(
  "marketing_processing_status",
  ["pending", "processed", "failed", "skipped"],
);

export const marketingEntityType = marketing.enum("marketing_entity_type", [
  // Original 4 — Gemini extractor on scraped items
  "person",
  "company",
  "product",
  "concept",
  // Phase A.6 — extended taxonomy from reels-kg (jhamb285/instagram_reels_analysis)
  "topic",
  "location",
  "technique",
  "aesthetic",
  "object",
  "music_genre",
  "text_overlay",
  "hook_pattern",
  "cta_type",
  "pacing_style",
  "narrative_arc",
  "audience_segment",
  "content_format",
  "engagement_signal",
]);

// pgvector column type. Dim 3072 for Gemini's gemini-embedding-001 (matryoshka).
// pgvector 0.6 stores 3072-dim vectors but cannot HNSW-index them
// (HNSW capped at 2000). Sequential scan is fine until ~50K rows.
const vector3072 = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return "vector(3072)";
  },
  toDriver(value: number[]) {
    return `[${value.join(",")}]`;
  },
  fromDriver(value: string) {
    return value
      .replace(/^\[|\]$/g, "")
      .split(",")
      .map(Number);
  },
});

export const marketingSources = marketing.table(
  "marketing_sources",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    slug: marketingSourceSlug("slug").notNull().unique(),
    tier: integer("tier").notNull(),
    cadenceMinutes: integer("cadence_minutes").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    enabledIdx: index("marketing_sources_enabled_idx").on(t.enabled),
  }),
);

export const marketingKols = marketing.table(
  "marketing_kols",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    displayName: text("display_name").notNull(),
    tier: integer("tier"),
    linkedinHandle: text("linkedin_handle"),
    xHandle: text("x_handle"),
    instagramHandle: text("instagram_handle"),
    youtubeChannelId: text("youtube_channel_id"),
    notes: text("notes"),
    userOwner: text("user_owner").notNull().default("aj"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    displayNameUniq: uniqueIndex("marketing_kols_display_name_uniq").on(
      t.displayName,
    ),
    linkedinHandleIdx: index("marketing_kols_linkedin_handle_idx").on(
      t.linkedinHandle,
    ),
    xHandleIdx: index("marketing_kols_x_handle_idx").on(t.xHandle),
    instagramHandleIdx: index("marketing_kols_instagram_handle_idx").on(
      t.instagramHandle,
    ),
  }),
);

export const marketingScrapeRuns = marketing.table(
  "marketing_scrape_runs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    sourceId: integer("source_id")
      .notNull()
      .references(() => marketingSources.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    itemsFetched: integer("items_fetched").notNull().default(0),
    itemsInserted: integer("items_inserted").notNull().default(0),
    itemsSkippedDedup: integer("items_skipped_dedup").notNull().default(0),
    apifyCostUsd: numeric("apify_cost_usd", { precision: 10, scale: 4 }),
    apifyRunId: text("apify_run_id"),
    status: marketingScrapeStatus("status").notNull().default("running"),
    errorMessage: text("error_message"),
  },
  (t) => ({
    sourceStartedIdx: index("marketing_scrape_runs_source_started_idx").on(
      t.sourceId,
      t.startedAt.desc(),
    ),
  }),
);

export const marketingRawItems = marketing.table(
  "marketing_raw_items",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    sourceId: integer("source_id")
      .notNull()
      .references(() => marketingSources.id, { onDelete: "cascade" }),
    kolId: integer("kol_id").references(() => marketingKols.id, {
      onDelete: "set null",
    }),
    externalId: text("external_id").notNull(),
    externalUrl: text("external_url"),
    contentHash: text("content_hash").notNull(),
    title: text("title"),
    body: text("body"),
    authorHandle: text("author_handle"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    metrics: jsonb("metrics"),
    payload: jsonb("payload"),
    imageUrls: jsonb("image_urls"),
    processingStatus: marketingProcessingStatus("processing_status")
      .notNull()
      .default("pending"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    // Iteration 2 — Gemini-driven flags. NULL until processed.
    isRelevant: boolean("is_relevant"),
    isLeadSignal: boolean("is_lead_signal"),
    relevanceReasoning: text("relevance_reasoning"),
    // Phase A.6 — curated provenance. true means item came from a hand-vetted
    // source (currently only the reels-kg pipeline). curationSource names which.
    curated: boolean("curated").notNull().default(false),
    curationSource: text("curation_source"),
    userOwner: text("user_owner").notNull().default("aj"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    sourceExternalUniq: uniqueIndex(
      "marketing_raw_items_source_external_uniq",
    ).on(t.sourceId, t.externalId),
    sourceContentHashUniq: uniqueIndex(
      "marketing_raw_items_source_content_hash_uniq",
    ).on(t.sourceId, t.contentHash),
    processingStatusIdx: index(
      "marketing_raw_items_processing_status_idx",
    ).on(t.processingStatus),
    sourcePublishedIdx: index("marketing_raw_items_source_published_idx").on(
      t.sourceId,
      t.publishedAt.desc(),
    ),
    kolIdx: index("marketing_raw_items_kol_idx").on(t.kolId),
  }),
);

export const marketingExtractedEntities = marketing.table(
  "marketing_extracted_entities",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    rawItemId: bigint("raw_item_id", { mode: "number" })
      .notNull()
      .references(() => marketingRawItems.id, { onDelete: "cascade" }),
    entityType: marketingEntityType("entity_type").notNull(),
    entityValue: text("entity_value").notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    rawItemIdx: index("marketing_extracted_entities_raw_item_idx").on(
      t.rawItemId,
    ),
    typeValueIdx: index("marketing_extracted_entities_type_value_idx").on(
      t.entityType,
      t.entityValue,
    ),
  }),
);

export const marketingEmbeddings = marketing.table("marketing_embeddings", {
  rawItemId: bigint("raw_item_id", { mode: "number" })
    .primaryKey()
    .references(() => marketingRawItems.id, { onDelete: "cascade" }),
  embedding: vector3072("embedding").notNull(),
  model: text("model")
    .notNull()
    .default(sql`'gemini-embedding-001'`),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Topic discovery — clusters of raw items into named topics. Migration 0004.
// Each clustering run produces a fresh set of topics; only one run is active
// at a time. Old topics from prior runs are kept for revert capability.
export const marketingTopicRuns = marketing.table("marketing_topic_runs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  startedAt: timestamp("started_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  status: text("status").notNull().default("running"),
  itemCount: integer("item_count").notNull().default(0),
  topicCount: integer("topic_count").notNull().default(0),
  costUsd: numeric("cost_usd", { precision: 10, scale: 4 }),
  errorMessage: text("error_message"),
  isActive: boolean("is_active").notNull().default(false),
});

export const marketingTopics = marketing.table(
  "marketing_topics",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    runId: bigint("run_id", { mode: "number" })
      .notNull()
      .references(() => marketingTopicRuns.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    blurb: text("blurb"),
    velocity24h: integer("velocity_24h").notNull().default(0),
    velocity7d: integer("velocity_7d").notNull().default(0),
    sourceSpread: integer("source_spread").notNull().default(0),
    sourceSlugs: text("source_slugs")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    stage: text("stage").notNull().default("emerging"),
    itemCount: integer("item_count").notNull().default(0),
    kolCount: integer("kol_count").notNull().default(0),
    topKolIds: integer("top_kol_ids")
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    runIdx: index("marketing_topics_run_idx").on(t.runId),
    slugIdx: index("marketing_topics_slug_idx").on(t.slug),
    velocityIdx: index("marketing_topics_velocity_idx").on(
      t.velocity24h.desc(),
    ),
  }),
);

export const marketingTopicItems = marketing.table(
  "marketing_topic_items",
  {
    topicId: bigint("topic_id", { mode: "number" })
      .notNull()
      .references(() => marketingTopics.id, { onDelete: "cascade" }),
    rawItemId: bigint("raw_item_id", { mode: "number" })
      .notNull()
      .references(() => marketingRawItems.id, { onDelete: "cascade" }),
    score: numeric("score", { precision: 4, scale: 3 }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.topicId, t.rawItemId] }),
    rawItemIdx: index("marketing_topic_items_raw_item_idx").on(t.rawItemId),
  }),
);

// Phase A.1 — entity-derived subtopics under each umbrella topic. Refreshed
// per clustering run by topic-clusterer.ts. Migration 0005.
export const marketingTopicSubtopics = marketing.table(
  "marketing_topic_subtopics",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    topicId: bigint("topic_id", { mode: "number" })
      .notNull()
      .references(() => marketingTopics.id, { onDelete: "cascade" }),
    entityType: marketingEntityType("entity_type").notNull(),
    entityValue: text("entity_value").notNull(), // lowercased canonical
    displayValue: text("display_value").notNull(), // preserved case for UI
    rank: integer("rank").notNull(),
    itemCount: integer("item_count").notNull(),
    rankScore: numeric("rank_score", { precision: 8, scale: 3 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    topicIdx: index("marketing_topic_subtopics_topic_idx").on(t.topicId),
    entityValueIdx: index("marketing_topic_subtopics_entity_value_idx").on(
      t.entityValue,
    ),
    topicEntityUniq: uniqueIndex(
      "marketing_topic_subtopics_topic_entity_uniq",
    ).on(t.topicId, t.entityValue),
  }),
);

// Mirrors platform.platform_events but lives in the marketing DB (separate
// physical Postgres). Founder dashboard later aggregates both.
export const marketingApifyRunStatus = marketing.enum(
  "marketing_apify_run_status",
  ["running", "completed", "failed"],
);

export const marketingApifyRuns = marketing.table("marketing_apify_runs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  runId: text("run_id").notNull(),
  actor: text("actor").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  totalCostUsd: numeric("total_cost_usd", { precision: 10, scale: 4 }),
  status: marketingApifyRunStatus("status").notNull().default("running"),
});

// GitHub trending — separate from raw_items because star counts are a daily
// time series, not unique content. Migration 0003 creates these tables.
export const marketingGithubRepos = marketing.table(
  "marketing_github_repos",
  {
    id: bigint("id", { mode: "number" }).primaryKey(),
    fullName: text("full_name").notNull(),
    owner: text("owner").notNull(),
    description: text("description"),
    homepage: text("homepage"),
    language: text("language"),
    topics: text("topics")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    license: text("license"),
    archived: boolean("archived").notNull().default(false),
    fork: boolean("fork").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    pushedAt: timestamp("pushed_at", { withTimezone: true }),
    htmlUrl: text("html_url").notNull(),
    matchedTopic: text("matched_topic"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    fullNameUniq: uniqueIndex("marketing_github_repos_full_name_uniq").on(
      t.fullName,
    ),
    matchedTopicIdx: index("marketing_github_repos_matched_topic_idx").on(
      t.matchedTopic,
    ),
    createdAtIdx: index("marketing_github_repos_created_at_idx").on(
      t.createdAt.desc(),
    ),
  }),
);

export const marketingGithubRepoSnapshots = marketing.table(
  "marketing_github_repo_snapshots",
  {
    repoId: bigint("repo_id", { mode: "number" })
      .notNull()
      .references(() => marketingGithubRepos.id, { onDelete: "cascade" }),
    snapshotDate: date("snapshot_date").notNull(),
    stars: integer("stars").notNull(),
    forks: integer("forks").notNull(),
    watchers: integer("watchers").notNull(),
    openIssues: integer("open_issues").notNull(),
    capturedAt: timestamp("captured_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.repoId, t.snapshotDate] }),
    snapshotDateIdx: index("marketing_github_repo_snapshots_date_idx").on(
      t.snapshotDate.desc(),
    ),
  }),
);

export const marketingEvents = marketing.table(
  "marketing_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    eventType: text("event_type").notNull(),
    actor: text("actor"),
    payload: jsonb("payload"),
    costUsd: numeric("cost_usd", { precision: 10, scale: 4 }),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    eventTypeIdx: index("marketing_events_event_type_idx").on(t.eventType),
    occurredAtIdx: index("marketing_events_occurred_at_idx").on(
      t.occurredAt.desc(),
    ),
  }),
);
