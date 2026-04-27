# Trend / Ideation Engine

**Category:** `marketing` · **Status:** `deferred` · **Repo:** `pipelines-ajpa/trend-ideation`

> Mines content trends across YouTube / Instagram / X / Google Trends to drive marketing topic selection.

---

## Read first

This repo is one workflow inside the par1k automations system. Architecture rules and team conventions are documented centrally — read these before making structural changes here:

- **[`SETUP.md`](https://github.com/pipelines-ajpa/pipelines/blob/main/SETUP.md)** — full cross-cutting architecture (canonical)
- **[`COLLABORATION.md`](https://github.com/pipelines-ajpa/pipelines/blob/main/COLLABORATION.md)** — team workflow (branch flow, CODEOWNERS, conventions)
- **[`ARCHITECTURE.md`](ARCHITECTURE.md)** — what this specific workflow is and where it plugs in

## Where this workflow plugs in

- **Reads from:** _TBD when built — typically shared Postgres tables (`platform/db`) and/or external scrapes_
- **Writes to:** _TBD — typically `leads` (for inbound contacts) or workflow-specific staging tables_
- **Called by:** _TBD — typically a cron schedule or the platform's queue dispatcher_

When this workflow is built out, fill these sections in with concrete table names, HTTP endpoints, and trigger sources. Until then, this is a scaffold.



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
