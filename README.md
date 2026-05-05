# Trend / Ideation Engine

**Category:** `marketing` · **Status:** `active (Phase 0)` · **Repo:** `pipelines-ajpa/trend-ideation` · **Owner:** AJ

> Marketing data-ingestion layer. Pulls signals from 10 sources (GitHub, HN, Reddit, RSS, Product Hunt, YouTube, Google Trends, LinkedIn, X, Instagram) into shared Postgres for downstream trend synthesis and content generation.

---

## Build plan

Phased build is documented at `/Users/arpitjhamb/.claude/plans/go-thru-the-2-jolly-bonbon.md`. Read it end-to-end before contributing. Source specs:

- `marketing/scraping-system-spec.md` — what to build, why, source list, KOL list
- `marketing/full-context-handoff.md` — voice DNA, methodology, decisions log

## Read first

This repo is one workflow inside the par1k automations system. Architecture rules and team conventions are documented centrally — read these before making structural changes here:

- **[`SETUP.md`](https://github.com/pipelines-ajpa/pipelines/blob/main/SETUP.md)** — full cross-cutting architecture (canonical)
- **[`COLLABORATION.md`](https://github.com/pipelines-ajpa/pipelines/blob/main/COLLABORATION.md)** — team workflow (branch flow, CODEOWNERS, conventions)
- **[`ARCHITECTURE.md`](ARCHITECTURE.md)** — what this specific workflow is and where it plugs in

## Where this workflow plugs in

- **Reads from:** external APIs (GitHub, HN, Reddit, RSS, Product Hunt, YouTube, Google Trends) and Apify actors (LinkedIn, X, Instagram)
- **Writes to:** `marketing.*` schema in shared Postgres (cluster on `mediaos:9801`) — tables defined in `platform/db/schema.ts`
- **Called by:** BullMQ scheduler (`platform/queue/scheduler.ts`) on cadences from `marketing.marketing_sources`
- **Consumed by:** downstream marketing workflows (`content/`, `image-post/`, `video/`) read processed items via `marketing.v_ready_for_synthesis` view

## Operations

See `runbook.md` for SSH tunnel setup, key checks, queue smoke tests, and reprocess workflow.



## Standard automation folder structure (when built)

Per [`SETUP.md` §11](https://github.com/pipelines-ajpa/pipelines/blob/main/SETUP.md), each workflow follows this layout when it has actual code:

```
trend-ideation/
├── README.md             # This file
├── ARCHITECTURE.md       # One-pager linking to canonical SETUP.md
├── CLAUDE.md             # Repo-local Claude Code conventions (when added)
├── src/                  # Workflow-specific code (scrapers, draft generators, cron jobs)
├── prompts/              # LLM prompts (if any)
├── runbooks/             # Employee-facing checklists (if applicable)
├── .github/
│   ├── CODEOWNERS
│   └── PULL_REQUEST_TEMPLATE.md
└── .gitignore
```

## Architectural rules that apply here

(Inherited from [`SETUP.md`](https://github.com/pipelines-ajpa/pipelines/blob/main/SETUP.md) — full list there. Most relevant:)

- **No cross-imports** between workflow modules. Coordinate via shared Postgres tables or HTTP only.
- **Apify per-workflow** for v1 — this workflow owns its own scraper integration if it has one. No shared scraper service.
- **`user_owner` scoping** on every record (PK / AJ).
- **No "Phavella"** in any string — brand rule, non-negotiable.
- **Slack** is the lead-handoff notifier surface, not per-action approval.
- **Manual curation goes to Google Sheets** with sync to Postgres (for KOL DB, ICPs, saved searches, etc.).

## Don'ts

- Don't import from sibling workflow folders (`../linkedin-kol/` etc.).
- Don't introduce new database engines — Postgres is the choice.
- Don't bypass the role-gating in `platform/web/` — every UI-facing call respects `users.role`.
- Don't touch `~/Desktop/par1k/lead-magnet/` — that's the running production tool.
- Don't use the word "Phavella" anywhere in code, comments, or output.
