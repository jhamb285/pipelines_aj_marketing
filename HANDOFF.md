# trend-ideation → trend synthesis: Handoff Contract

This document is the read-side contract for the next pipeline phase (Phase 2 of the marketing system per `marketing/scraping-system-spec.md`). The trend synthesis agent should be able to start without re-learning the schema.

---

## Where the data lives

- **Postgres cluster:** `mediaos:2420` (cluster `aj`)
- **Database:** `marketing`
- **Schema:** `marketing`
- **Connection:** see `/opt/automations/marketing/.env` on the server (env var `DATABASE_URL`)
- **Read-only role recommendation:** create a `marketing_reader` role; do NOT use `marketing_app` from synthesis code

```sql
-- One-time setup for the synthesis agent
CREATE ROLE marketing_reader LOGIN PASSWORD '...';
GRANT USAGE ON SCHEMA marketing TO marketing_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA marketing TO marketing_reader;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA marketing TO marketing_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA marketing GRANT SELECT ON TABLES TO marketing_reader;
```

---

## Primary read surfaces (4 views)

### `marketing.v_ready_for_synthesis`

The main feed for trend synthesis. Joins processed raw items with embeddings and KOL metadata.

```sql
SELECT raw_item_id, title, body, author_handle, published_at, created_at,
       processed_at, metrics, image_urls,
       source_slug, source_tier,
       kol_id, kol_name, kol_tier,
       embedding, embedding_model
FROM marketing.v_ready_for_synthesis
WHERE created_at > now() - interval '7 days'
ORDER BY created_at DESC;
```

Only rows where `processing_status = 'processed'` appear. Embeddings are 1:1 with rows.

### `marketing.v_source_health`

Daily source-by-source freshness check. Use this to decide whether to bail out when a source is stale (e.g., LinkedIn down for 24h).

### `marketing.v_processing_health`

Pipeline backlog state. If `pending` is high, the processor is behind — synthesis should not assume "everything ingested last hour is processed yet."

### `marketing.v_kol_coverage`

Per-KOL items in last 7 days. Use to weight engagement targeting downstream.

---

## Embedding model + dimension

| Field | Value |
|---|---|
| Model | `gemini-embedding-001` |
| Dimension | `3072` (matryoshka — output truncatable to 1536/768 if needed) |
| Distance | Cosine (`<=>` operator with `vector_cosine_ops`) |
| Index | **None yet** — pgvector 0.6 caps HNSW at 2000 dims. Sequential scan is fine until ~50K rows. See `platform/db/EXTENSIONS.md`. |

**Synthesis must use the same model + same dimension for query vectors.** The `taskType` matters too — ingestion uses `SEMANTIC_SIMILARITY`; queries should match.

---

## Dedup behavior (so you don't re-implement it)

- `marketing.marketing_raw_items` has TWO unique constraints per source: `(source_id, external_id)` and `(source_id, content_hash)`
- Scrapers `INSERT ... ON CONFLICT DO NOTHING` — write-time dedup
- `content_hash` = `sha256(canonicalized_text)` where canonicalization lowercases + collapses whitespace
- Cross-source dedup (same article on HN + RSS) is **not** done — synthesis can dedup via cosine similarity if needed

---

## KOL tier mapping

`marketing.marketing_kols.tier`:

- **1** = direct competitors / peers / audience-shapers AJ's buyers actually read. Heaviest weight in trend authority scoring. Comments on Tier 1 posts → engagement queue.
- **2** = adjacent / industry-shapers. Moderate weight.
- **3** = pure signal — read but don't engage. Lower weight.

Multi-platform handles per KOL are normalized into one row (single `display_name`, multiple handle columns). Use `display_name` as canonical identity.

---

## Source tiering

`marketing.marketing_sources.tier`:

- **1** = direct API / free (GitHub, HN, Reddit, RSS, Product Hunt, YouTube, Google Trends)
- **2** = Apify-backed paid (LinkedIn, X KOLs, X trends, Instagram). Daily $ cap enforced via `apify-budget.ts` — see `marketing.marketing_apify_runs`.

---

## Replay tool

When the entity-extraction prompt or embedding model changes, re-process a date range:

```bash
# From marketing/trend-ideation/
bun run reprocess --since=2026-04-29 --until=2026-04-30 --source=github
```

This re-enqueues matching `marketing_raw_items` rows onto the `marketing-process` queue. Idempotent: rows already at `processing_status='processed'` are skipped unless `--force` is passed.

---

## Cost + observability hooks

- Per-action cost: `marketing.marketing_events.cost_usd` (Haiku + OpenAI calls)
- Per-Apify-run cost: `marketing.marketing_apify_runs.total_cost_usd`
- Daily Apify cap: env `APIFY_DAILY_USD_CAP` (currently `$5`)
- Synthesis agent emits its own events to `marketing.marketing_events` with `event_type` prefix `synthesis.*`

---

## "Done" gate (per spec §9)

The ingestion layer is considered done when:

- [ ] All 10 enabled sources scrape on cron (`marketing.v_source_health` shows ≥1 successful run in last 24h)
- [ ] Processing pipeline runs at ≥95% success rate (`processed_24h / (processed_24h + failed_24h) ≥ 0.95`)
- [ ] Dedup verified — running a source twice 5 minutes apart shows `items_inserted ≈ 0`
- [ ] All 30 confirmed KOLs have ≥1 row in last 7 days
- [ ] `sum(apify_cost_usd) over last 24h ≤ $5` (current cap)
- [ ] First 7 days of data: 5,000–20,000 rows in `marketing.marketing_raw_items`

---

## Known gaps for synthesis to handle

- **No cross-source deduplication** at write time — same Substack post can land via RSS + LinkedIn share
- **Image OCR deferred** — `image_urls` column has URLs but no extracted text yet
- **Reels not transcribed** — IG reel `metrics.audio` + `body` (caption) only
- **Some sources noisier than others** — Reddit `score` filter is set to ≥20 in `src/lib/config.ts` (`REDDIT_MIN_SCORE`) but you may want different thresholds in synthesis
- **HNSW index missing on embeddings** — sequential scan; if synthesis runs many similarity queries, see EXTENSIONS.md for upgrade path

---

## File-system map (where to look)

| Concern | File |
|---|---|
| Schema definition | `marketing/trend-ideation/src/db/schema.ts` |
| Migrations | `platform/db/marketing-migrations/*.sql` |
| Drizzle config | `platform/drizzle.config.marketing.ts` |
| Scrapers | `marketing/trend-ideation/src/scrapers/{source}.ts` |
| Processor | `marketing/trend-ideation/src/workers/processor.ts` |
| Queue infra | `marketing/trend-ideation/src/lib/queues.ts` |
| Apify helper + budget | `marketing/trend-ideation/src/lib/{apify,apify-budget}.ts` |
| Status CLI | `marketing/trend-ideation/scripts/status.ts` |
| Build plan | `/Users/arpitjhamb/.claude/plans/go-thru-the-2-jolly-bonbon.md` |

---

**Last updated:** end of Phase 9. Synthesis agent owns the next phase.
