-- Iteration 5 — Topic subtopics: named-entity sub-clusters under each umbrella.
--
-- Subtopics are derived from existing extracted entities (no new LLM calls).
-- For each umbrella topic, we rank entities by:
--   item_count  ×  type_weight  -  specificity_penalty
-- and keep the top 8.
--
-- Type weights:  product = 1.0, company = 1.0, concept = 0.7, person = 0.3
-- Specificity penalty: 0.5 × (other_topic_count - 1) where other_topic_count
-- is how many other umbrella topics in the active run also surfaced this entity.
-- Min-mention floor of 2 distinct items per topic. Case-insensitive grouping.
--
-- Persistence is per-clustering-run: the worker truncates rows for the run's
-- topic_ids before inserting fresh ones.

CREATE TABLE IF NOT EXISTS marketing.marketing_topic_subtopics (
  id              bigserial PRIMARY KEY,
  topic_id        bigint NOT NULL
                  REFERENCES marketing.marketing_topics(id) ON DELETE CASCADE,
  entity_type     marketing.marketing_entity_type NOT NULL,
  entity_value    text NOT NULL,                       -- canonical (lowercased) form
  display_value   text NOT NULL,                       -- preserved-case form for UI
  rank            integer NOT NULL,                    -- 1 = top subtopic in this topic
  item_count      integer NOT NULL,                    -- distinct items in the topic mentioning this entity
  rank_score      numeric(8, 3) NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (topic_id, entity_value)
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS marketing_topic_subtopics_topic_idx
  ON marketing.marketing_topic_subtopics (topic_id);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS marketing_topic_subtopics_entity_value_idx
  ON marketing.marketing_topic_subtopics (entity_value);
--> statement-breakpoint

-- Subtopic → items view. Used by `/topics/[id]?subtopic=X` to filter the
-- items list and by the mind-map detail-view click handler.
CREATE OR REPLACE VIEW marketing.v_subtopic_items AS
SELECT
  s.id            AS subtopic_id,
  s.topic_id,
  s.entity_value,
  s.display_value,
  s.entity_type,
  ti.raw_item_id
FROM marketing.marketing_topic_subtopics s
JOIN marketing.marketing_topic_items ti
     ON ti.topic_id = s.topic_id
JOIN marketing.marketing_extracted_entities e
     ON e.raw_item_id = ti.raw_item_id
    AND lower(e.entity_value) = s.entity_value
    AND e.entity_type = s.entity_type;
