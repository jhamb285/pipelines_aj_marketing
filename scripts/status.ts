#!/usr/bin/env bun
// CLI: per-source health, processing pipeline state, KOL coverage.
// Reads marketing.v_source_health, v_processing_health, v_kol_coverage.

import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";

type SourceRow = {
  source_slug: string;
  tier: number;
  enabled: boolean;
  cadence_minutes: number;
  last_run_at: Date | null;
  items_24h: number;
  items_7d: number;
  runs_24h: number;
  success_24h: number;
  failed_24h: number;
  cost_24h_usd: string;
};

type ProcessRow = {
  pending: number;
  processed_total: number;
  failed_total: number;
  skipped_total: number;
  processed_24h: number;
  failed_24h: number;
};

type KolRow = {
  display_name: string;
  tier: number | null;
  items_7d: number;
  sources_seen: number;
  last_seen_at: Date | null;
};

function dim(s: string): string {
  return `\x1b[2m${s}\x1b[0m`;
}
function green(s: string): string {
  return `\x1b[32m${s}\x1b[0m`;
}
function yellow(s: string): string {
  return `\x1b[33m${s}\x1b[0m`;
}
function red(s: string): string {
  return `\x1b[31m${s}\x1b[0m`;
}
function bold(s: string): string {
  return `\x1b[1m${s}\x1b[0m`;
}

function healthDot(row: SourceRow): string {
  if (!row.enabled) return dim("○");
  if (row.failed_24h > row.success_24h) return red("●");
  if (row.runs_24h === 0) return yellow("●");
  return green("●");
}

function fmtTime(d: Date | null): string {
  if (!d) return dim("never");
  const ms = Date.now() - new Date(d).getTime();
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

async function main(): Promise<void> {
  const sources = (await db.execute(
    sql`SELECT * FROM marketing.v_source_health ORDER BY tier, source_slug`,
  )) as unknown as { rows: SourceRow[] };

  const proc = (await db.execute(
    sql`SELECT * FROM marketing.v_processing_health`,
  )) as unknown as { rows: ProcessRow[] };

  const kols = (await db.execute(
    sql`SELECT display_name, tier, items_7d, sources_seen, last_seen_at
        FROM marketing.v_kol_coverage
        WHERE items_7d > 0
        ORDER BY items_7d DESC
        LIMIT 10`,
  )) as unknown as { rows: KolRow[] };

  console.log(bold("\n📡 Sources"));
  console.log(
    `${"   "}${"slug".padEnd(15)} ${"tier".padEnd(4)} ${"24h".padEnd(6)} ${"7d".padEnd(6)} ${"runs".padEnd(8)} ${"$".padEnd(8)} last`,
  );
  for (const s of sources.rows) {
    console.log(
      ` ${healthDot(s)} ${s.source_slug.padEnd(15)} ${String(s.tier).padEnd(4)} ${String(s.items_24h).padEnd(6)} ${String(s.items_7d).padEnd(6)} ${`${s.success_24h}/${s.failed_24h}`.padEnd(8)} ${`$${Number(s.cost_24h_usd).toFixed(2)}`.padEnd(8)} ${fmtTime(s.last_run_at)}`,
    );
  }

  const p = proc.rows[0];
  if (p) {
    console.log(bold("\n⚙️  Processor"));
    console.log(
      `   pending:     ${p.pending}`,
    );
    console.log(
      `   processed:   ${p.processed_total}  ${dim(`(+${p.processed_24h} in 24h)`)}`,
    );
    console.log(
      `   failed:      ${p.failed_total}  ${dim(`(+${p.failed_24h} in 24h)`)}`,
    );
    console.log(`   skipped:     ${p.skipped_total}`);
  }

  if (kols.rows.length > 0) {
    console.log(bold("\n👤 Top KOLs (last 7d)"));
    for (const k of kols.rows) {
      const tier = k.tier ?? "-";
      console.log(
        `   T${tier} ${k.display_name.padEnd(28)} ${String(k.items_7d).padStart(4)} items  ${dim(fmtTime(k.last_seen_at))}`,
      );
    }
  } else {
    console.log(dim("\n   no KOL items yet"));
  }

  console.log();
  process.exit(0);
}

await main();
