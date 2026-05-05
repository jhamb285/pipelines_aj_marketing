# trend-ideation dashboard

Local Next.js app for browsing the marketing ingestion data on `mediaos:2420/marketing`.

Read-only — uses the `marketing_reader` Postgres role.

## One-time setup

1. Install deps:
   ```bash
   bun install
   ```

2. Get the read-only connection string from the server (mode 600 file):
   ```bash
   ssh root@91.99.102.124 "cat /opt/automations/marketing/.dashboard-url"
   ```

3. Save it to `.env.local`:
   ```bash
   cp .env.local.example .env.local
   # paste the full URL into DATABASE_URL=
   ```

## Run

In **two terminals**:

```bash
# Terminal 1 — keep open, forwards Postgres :2420 from mediaos to localhost
bun run tunnel
```

```bash
# Terminal 2 — Next.js dev server
bun run dev
```

Open http://localhost:4040.

## Pages

- `/` — dashboard: totals, source health, top concepts/people
- `/items` — paginated raw items with filters (source, KOL, full-text search, retweet toggle)
- `/items/[id]` — single item: body, metrics, extracted entities, raw payload
- `/kols` — KOL roster with platform handles and per-KOL item counts
- `/concepts` — top extracted concepts/people/companies/products
