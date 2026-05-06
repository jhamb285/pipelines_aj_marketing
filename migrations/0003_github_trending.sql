-- Iteration 3 — GitHub trending: dedicated metadata + daily snapshot tables.
--
-- Why separate tables (vs. extending marketing_raw_items): raw_items is
-- content-hashed for unique social signals. Star counts are a numerical time
-- series — same repo, new value every day. Different shape entirely.
--
-- Slug `github` is reused (already in marketing_source_slug enum). The old
-- github.ts scraper that wrote into raw_items is replaced; nothing lands in
-- raw_items from this source going forward.

-- Stable per-repo metadata. One row per repo, ever.
CREATE TABLE IF NOT EXISTS marketing.marketing_github_repos (
  id              bigint PRIMARY KEY,                       -- GitHub's numeric repo id
  full_name       text NOT NULL,                            -- owner/repo
  owner           text NOT NULL,
  description     text,
  homepage        text,
  language        text,
  topics          text[] NOT NULL DEFAULT '{}',
  license         text,
  archived        boolean NOT NULL DEFAULT false,
  fork            boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL,
  pushed_at       timestamptz,
  html_url        text NOT NULL,
  matched_topic   text,                                     -- first of OUR topics it surfaced under
  first_seen_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS marketing_github_repos_full_name_uniq
  ON marketing.marketing_github_repos (full_name);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS marketing_github_repos_matched_topic_idx
  ON marketing.marketing_github_repos (matched_topic);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS marketing_github_repos_created_at_idx
  ON marketing.marketing_github_repos (created_at DESC);
--> statement-breakpoint

-- Daily time series. One row per (repo, day).
CREATE TABLE IF NOT EXISTS marketing.marketing_github_repo_snapshots (
  repo_id         bigint NOT NULL REFERENCES marketing.marketing_github_repos(id) ON DELETE CASCADE,
  snapshot_date   date NOT NULL,
  stars           integer NOT NULL,
  forks           integer NOT NULL,
  watchers        integer NOT NULL,
  open_issues     integer NOT NULL,
  captured_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (repo_id, snapshot_date)
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS marketing_github_repo_snapshots_date_idx
  ON marketing.marketing_github_repo_snapshots (snapshot_date DESC);
--> statement-breakpoint

-- Latest snapshot per repo, joined with stable metadata.
CREATE OR REPLACE VIEW marketing.v_github_repos_latest AS
SELECT DISTINCT ON (s.repo_id)
  r.id,
  r.full_name,
  r.owner,
  r.description,
  r.language,
  r.topics,
  r.html_url,
  r.created_at,
  r.pushed_at,
  r.archived,
  r.fork,
  r.matched_topic,
  s.snapshot_date AS latest_date,
  s.stars,
  s.forks,
  s.watchers,
  s.open_issues
FROM marketing.marketing_github_repos r
JOIN marketing.marketing_github_repo_snapshots s ON s.repo_id = r.id
ORDER BY s.repo_id, s.snapshot_date DESC;
--> statement-breakpoint

-- Day-over-day stars delta. Empty until the second snapshot day.
CREATE OR REPLACE VIEW marketing.v_github_growing_day AS
SELECT
  r.id AS repo_id,
  r.full_name,
  r.owner,
  r.description,
  r.language,
  r.html_url,
  r.matched_topic,
  today.snapshot_date AS today_date,
  today.stars        AS today_stars,
  prev.snapshot_date AS prev_date,
  prev.stars         AS prev_stars,
  (today.stars - prev.stars) AS stars_delta,
  CASE WHEN prev.stars > 0
    THEN ROUND(100.0 * (today.stars - prev.stars) / prev.stars, 2)
    ELSE NULL
  END AS stars_delta_pct
FROM marketing.marketing_github_repos r
JOIN LATERAL (
  SELECT * FROM marketing.marketing_github_repo_snapshots
  WHERE repo_id = r.id
  ORDER BY snapshot_date DESC
  LIMIT 1
) today ON true
JOIN LATERAL (
  SELECT * FROM marketing.marketing_github_repo_snapshots
  WHERE repo_id = r.id AND snapshot_date < today.snapshot_date
  ORDER BY snapshot_date DESC
  LIMIT 1
) prev ON true;
--> statement-breakpoint

-- Week-over-week stars delta. Empty until day 8.
CREATE OR REPLACE VIEW marketing.v_github_growing_week AS
SELECT
  r.id AS repo_id,
  r.full_name,
  r.owner,
  r.description,
  r.language,
  r.html_url,
  r.matched_topic,
  today.snapshot_date AS today_date,
  today.stars        AS today_stars,
  weekago.snapshot_date AS prev_date,
  weekago.stars         AS prev_stars,
  (today.stars - weekago.stars) AS stars_delta,
  CASE WHEN weekago.stars > 0
    THEN ROUND(100.0 * (today.stars - weekago.stars) / weekago.stars, 2)
    ELSE NULL
  END AS stars_delta_pct
FROM marketing.marketing_github_repos r
JOIN LATERAL (
  SELECT * FROM marketing.marketing_github_repo_snapshots
  WHERE repo_id = r.id
  ORDER BY snapshot_date DESC
  LIMIT 1
) today ON true
JOIN LATERAL (
  SELECT * FROM marketing.marketing_github_repo_snapshots
  WHERE repo_id = r.id AND snapshot_date <= today.snapshot_date - INTERVAL '7 days'
  ORDER BY snapshot_date DESC
  LIMIT 1
) weekago ON true;
--> statement-breakpoint

-- Recently-created repos (in our universe), latest snapshot only.
CREATE OR REPLACE VIEW marketing.v_github_recently_created AS
SELECT *
FROM marketing.v_github_repos_latest
WHERE created_at > now() - INTERVAL '30 days';
--> statement-breakpoint

-- Re-enable + retune the github source row. Daily cadence (1440 minutes).
UPDATE marketing.marketing_sources
   SET enabled = true, cadence_minutes = 1440
 WHERE slug = 'github';
