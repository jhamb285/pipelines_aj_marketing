-- Iteration 4 — Topic discovery: clusters of raw items into named topics.
--
-- A "topic" is a coherent narrative that spans multiple raw items, possibly
-- across multiple sources. Each clustering run produces a fresh set of topics
-- — old topics from prior runs are deleted (run_id distinguishes them).
--
-- Stage classification:
--   emerging  — items only from 1 source family (e.g., HN only, or RSS only)
--   building  — items from 2-3 source families
--   peaked    — items from 4+ source families
--   fading    — velocity declining over time (computed from item_count_by_day)
--
-- Velocity = items in last 24h. Source-spread = distinct source families touched.

-- Run table — one row per clustering run. Allows reverting to prior runs if
-- the LLM produces garbage.
CREATE TABLE IF NOT EXISTS marketing.marketing_topic_runs (
  id            bigserial PRIMARY KEY,
  started_at    timestamptz NOT NULL DEFAULT now(),
  completed_at  timestamptz,
  status        text NOT NULL DEFAULT 'running',  -- running | success | failed
  item_count    integer NOT NULL DEFAULT 0,        -- items considered
  topic_count   integer NOT NULL DEFAULT 0,        -- topics produced
  cost_usd      numeric(10,4),
  error_message text,
  is_active     boolean NOT NULL DEFAULT false      -- only one active at a time
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS marketing_topic_runs_active_idx
  ON marketing.marketing_topic_runs (is_active) WHERE is_active = true;
--> statement-breakpoint

-- Topics table — clusters from a specific run.
CREATE TABLE IF NOT EXISTS marketing.marketing_topics (
  id              bigserial PRIMARY KEY,
  run_id          bigint NOT NULL REFERENCES marketing.marketing_topic_runs(id) ON DELETE CASCADE,
  name            text NOT NULL,                    -- 3-5 word LLM-generated name
  slug            text NOT NULL,                    -- url-safe slug
  blurb           text,                             -- 2-sentence "why this matters" blurb
  velocity_24h    integer NOT NULL DEFAULT 0,       -- items in last 24h
  velocity_7d     integer NOT NULL DEFAULT 0,       -- items in last 7d
  source_spread   integer NOT NULL DEFAULT 0,       -- distinct source families
  source_slugs    text[] NOT NULL DEFAULT '{}',     -- which sources touched it
  stage           text NOT NULL DEFAULT 'emerging', -- emerging | building | peaked | fading
  item_count      integer NOT NULL DEFAULT 0,
  kol_count       integer NOT NULL DEFAULT 0,
  top_kol_ids     integer[] NOT NULL DEFAULT '{}',  -- up to 3 top KOLs by item count
  first_seen_at   timestamptz NOT NULL,             -- earliest item published_at in cluster
  last_seen_at    timestamptz NOT NULL,             -- latest item published_at in cluster
  created_at      timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS marketing_topics_run_idx
  ON marketing.marketing_topics (run_id);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS marketing_topics_slug_idx
  ON marketing.marketing_topics (slug);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS marketing_topics_velocity_idx
  ON marketing.marketing_topics (velocity_24h DESC);
--> statement-breakpoint

-- Item-to-topic membership.
CREATE TABLE IF NOT EXISTS marketing.marketing_topic_items (
  topic_id      bigint NOT NULL REFERENCES marketing.marketing_topics(id) ON DELETE CASCADE,
  raw_item_id   bigint NOT NULL REFERENCES marketing.marketing_raw_items(id) ON DELETE CASCADE,
  score         numeric(4,3),                       -- LLM-assigned confidence
  PRIMARY KEY (topic_id, raw_item_id)
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS marketing_topic_items_raw_item_idx
  ON marketing.marketing_topic_items (raw_item_id);
--> statement-breakpoint

-- Active topics (from the latest successful run only).
CREATE OR REPLACE VIEW marketing.v_topics_active AS
SELECT t.*
FROM marketing.marketing_topics t
JOIN marketing.marketing_topic_runs r ON r.id = t.run_id
WHERE r.is_active = true;
--> statement-breakpoint

-- Daily Brief candidates — topics ranked by daily-pick score.
-- Score formula: velocity_24h × log(item_count + 1) × kol_boost × stage_boost
--   stage_boost: emerging=1.5, building=2.0, peaked=1.0, fading=0.3
--   kol_boost:   1 + (kol_count * 0.5) capped at 3.0
CREATE OR REPLACE VIEW marketing.v_topics_daily_brief AS
SELECT
  t.*,
  (
    GREATEST(t.velocity_24h, 1)::numeric
    * LN(t.item_count + 1)
    * LEAST(1 + (t.kol_count * 0.5), 3.0)
    * CASE t.stage
        WHEN 'emerging' THEN 1.5
        WHEN 'building' THEN 2.0
        WHEN 'peaked'   THEN 1.0
        WHEN 'fading'   THEN 0.3
        ELSE 1.0
      END
  ) AS daily_score
FROM marketing.v_topics_active t
ORDER BY daily_score DESC;
--> statement-breakpoint

-- Convenience view: per-topic items joined with source + KOL metadata.
CREATE OR REPLACE VIEW marketing.v_topic_items_full AS
SELECT
  ti.topic_id,
  ti.score,
  ri.id        AS raw_item_id,
  ri.title,
  ri.body,
  ri.author_handle,
  ri.published_at,
  ri.external_url,
  ri.metrics,
  ri.is_relevant,
  ri.is_lead_signal,
  s.slug       AS source_slug,
  s.tier       AS source_tier,
  k.id         AS kol_id,
  k.display_name AS kol_name,
  k.tier       AS kol_tier
FROM marketing.marketing_topic_items ti
JOIN marketing.marketing_raw_items ri ON ri.id = ti.raw_item_id
JOIN marketing.marketing_sources    s  ON s.id  = ri.source_id
LEFT JOIN marketing.marketing_kols  k  ON k.id  = ri.kol_id;
