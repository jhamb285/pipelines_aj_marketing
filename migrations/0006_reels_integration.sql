-- Iteration 6 — Curated reels integration.
--
-- Pulls AJ's hand-vetted Instagram reels from the reels-kg project
-- (`mediaos:/opt/reels-kg/brain.sqlite`) into the marketing pipeline as
-- a high-priority source. These items dominate topic clustering because
-- they're personally vetted by AJ.
--
-- Notes on transactional handling:
--   `ALTER TYPE ... ADD VALUE` cannot run inside a BEGIN/COMMIT block.
--   psql runs each statement separately, which is what we want here. Apply
--   this script with `psql -v ON_ERROR_STOP=1 -f 0006_reels_integration.sql`
--   (no surrounding BEGIN). Each ADD VALUE commits independently.

-- 1. New source slug for the curated reels stream.
ALTER TYPE marketing.marketing_source_slug ADD VALUE IF NOT EXISTS 'instagram_reels_curated';
--> statement-breakpoint

-- 2. Extend entity_type with the 11 new types from reels-kg's taxonomy.
--    Existing values (person, company, product, concept) keep their meaning.
--    These new ones come from the reels-kg model:
--      content types:  topic, location, technique, aesthetic, object,
--                      music_genre, text_overlay
--      strategy types: hook_pattern, cta_type, pacing_style, narrative_arc,
--                      audience_segment, content_format, engagement_signal
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'topic';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'location';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'technique';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'aesthetic';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'object';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'music_genre';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'text_overlay';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'hook_pattern';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'cta_type';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'pacing_style';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'narrative_arc';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'audience_segment';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'content_format';
ALTER TYPE marketing.marketing_entity_type ADD VALUE IF NOT EXISTS 'engagement_signal';
--> statement-breakpoint

-- 3. Curation marker columns on raw_items. Default false so all existing
--    35K+ rows stay non-curated; only the reels sync sets these.
ALTER TABLE marketing.marketing_raw_items
  ADD COLUMN IF NOT EXISTS curated boolean NOT NULL DEFAULT false;
--> statement-breakpoint

ALTER TABLE marketing.marketing_raw_items
  ADD COLUMN IF NOT EXISTS curation_source text;
--> statement-breakpoint

-- Partial index — only ~40-100 rows are curated, query speed matters for
-- the "Curated highlights" Daily Brief query and the chip filter.
CREATE INDEX IF NOT EXISTS marketing_raw_items_curated_idx
  ON marketing.marketing_raw_items (created_at DESC) WHERE curated = true;
--> statement-breakpoint

-- 4. Seed the source row at tier 0 (highest priority — above the existing
--    1=free / 2=Apify scale). The cadence_minutes=60 means hourly sync if
--    PM2 is running, but the worker is also runnable on demand.
INSERT INTO marketing.marketing_sources (slug, tier, cadence_minutes, enabled)
  VALUES ('instagram_reels_curated', 0, 60, true)
  ON CONFLICT (slug) DO UPDATE
     SET tier = 0,
         cadence_minutes = 60,
         enabled = true;
