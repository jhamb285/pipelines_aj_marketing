// PM2 ecosystem for the marketing trend-ideation ingestion layer.
//
// Deploy target: mediaos:/opt/automations/marketing/trend-ideation/
//
// Env loading: each app's cwd is the trend-ideation root. Bun auto-loads
// `.env` from cwd, so we symlink the shared env file in once at deploy:
//   ln -sf /opt/automations/marketing/.env \
//          /opt/automations/marketing/trend-ideation/.env
//
// First-time bring-up:
//   pm2 start /opt/automations/marketing/trend-ideation/ecosystem.config.cjs
//   pm2 save
//
// Re-register BullMQ repeatables after editing marketing.marketing_sources:
//   pm2 restart marketing-scheduler
//
// Logs land in ~/.pm2/logs/marketing-*.log by default.

const CWD = "/opt/automations/marketing/trend-ideation";
const BUN = "/usr/local/bin/bun";

const baseWorker = {
  interpreter: BUN,
  cwd: CWD,
  autorestart: true,
  max_restarts: 20,
  restart_delay: 5000,
  kill_timeout: 10000,
  env: { NODE_ENV: "production" },
};

module.exports = {
  apps: [
    {
      // One-shot. Reads marketing.marketing_sources, registers BullMQ
      // repeatable jobs in Redis, exits 0. PM2 will show "stopped" after
      // a clean run — that's expected. Re-trigger with `pm2 restart`.
      name: "marketing-scheduler",
      script: "src/scripts/scheduler.ts",
      interpreter: BUN,
      cwd: CWD,
      autorestart: false,
      env: { NODE_ENV: "production" },
    },
    {
      // Long-running. Pulls from `marketing-ingest` queue and dispatches
      // by job name (`ingest:hn`, `ingest:rss`, ...) to the matching scraper.
      name: "marketing-ingest",
      script: "src/workers/ingest-runner.ts",
      ...baseWorker,
    },
    {
      // Long-running. Entity extraction + embedding + relevance/lead-signal
      // classification. Pulls from `marketing-process` queue.
      name: "marketing-process",
      script: "src/workers/processor.ts",
      ...baseWorker,
    },
  ],
};
