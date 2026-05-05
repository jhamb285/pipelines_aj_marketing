# trend-ideation — runbook

Operational checklist for the marketing ingestion layer. Build phases live in `/Users/arpitjhamb/.claude/plans/go-thru-the-2-jolly-bonbon.md`.

---

## Local dev (SSH tunnel to mediaos)

The server is `mediaos` at `91.99.102.124`. Postgres listens on `127.0.0.1:9801`, Redis on `127.0.0.1:6379`. Both are firewalled — local dev uses SSH port-forwarding.

```bash
# One-shot tunnel:
bun run tunnel
# (or: ssh -N -L 9801:127.0.0.1:9801 -L 6379:127.0.0.1:6379 root@91.99.102.124)
```

Then point `DATABASE_URL` and `REDIS_URL` at `127.0.0.1` in `.env.local`.

## Verify keys

```bash
bun run check-keys
```

One-shot ping for every provider listed in `.env.example`. No actual scraping.

## Smoke-test queues

```bash
bun run queue-smoke
```

Enqueues a no-op job onto each marketing queue, verifies the worker picks it up, asserts a `platform_events` row.

## Reprocess a date range

When the entity-extraction prompt or embedding model changes:

```bash
bun run reprocess --since="2026-04-29" --until="2026-04-30" --source=github
```

Re-enqueues matching `marketing_raw_items` rows onto `marketing-process`. Idempotent.

## Production deploys

Workers run under PM2 on `mediaos` from `/opt/automations/marketing/trend-ideation/`. PM2 ecosystem file + deploy steps land in Phase 0a once the server is provisioned.

## Hard rules

- Don't touch `/opt/lead-pipeline` (Srikant's prod tool)
- `user_owner = 'aj'` on every marketing row
- Apify daily cap = `$APIFY_DAILY_USD_CAP` env (default $5). Hard kill above.
- Brand: never the word "Phavella"

## Migration workflow

We deploy migrations via `psql` directly, not `drizzle-kit migrate` (which requires a `__drizzle_migrations` tracking table that we haven't initialized). Pattern:

1. Edit `src/db/schema.ts`
2. From `platform/`: `MARKETING_DATABASE_URL=... bun x drizzle-kit generate --config=./drizzle.config.marketing.ts` — produces a new file in `db/marketing-migrations/`
3. Review the SQL
4. Apply manually: `scp` the file to mediaos and run `sudo -u postgres psql -p 2420 -d marketing -f /tmp/file.sql`

Hand-written SQL (seed data, views, one-off ops) lives in `platform/db/marketing-fixtures/` — applied the same way.
