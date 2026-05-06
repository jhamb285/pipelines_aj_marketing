import Link from "next/link";
import { Card } from "../../components/Card";
import { Nav } from "../../components/Nav";
import { fmtMoney, fmtNum, fmtTier, timeAgo } from "../../lib/format";
import {
  getFlagCounts,
  getProcessingHealth,
  getSourceHealth,
  getTotals,
  topEntities,
} from "../../lib/queries";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const [totals, sources, processing, flags, concepts, people] = await Promise.all([
    getTotals(),
    getSourceHealth(),
    getProcessingHealth(),
    getFlagCounts(),
    topEntities("concept", 10, 5),
    topEntities("person", 10, 4),
  ]);

  return (
    <>
      <Nav active="system" />
      <main className="max-w-7xl mx-auto px-6 py-6 space-y-6">
        <h1 className="text-xl font-semibold text-zinc-100">System — ingestion + processing health</h1>

        <section className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
          <Card label="Raw items" value={fmtNum(totals.raw_items)} />
          <Card label="Embeddings" value={fmtNum(totals.embeddings)} sub="vector(3072)" />
          <Card label="Entities" value={fmtNum(totals.entities)} />
          <Card label="Pending" value={fmtNum(processing.pending)} />
          <Card label="Failed" value={fmtNum(processing.failed_total)} />
          <Card label="Apify $" value={fmtMoney(totals.apify_total_usd, 2)} sub={`${totals.apify_runs} runs`} />
          <Card label="Gemini $" value={fmtMoney(totals.gemini_total_usd, 4)} sub="entities + embeds" />
        </section>

        <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card label="Relevant 7d" value={fmtNum(flags.relevant_7d)} sub={`${fmtNum(flags.relevant_24h)} in 24h`} />
          <Card label="Lead signals 7d" value={fmtNum(flags.lead_signal_7d)} sub={`${fmtNum(flags.lead_signal_24h)} in 24h`} />
          <Card label="Sources active" value={sources.filter((s) => s.enabled).length} sub={`${sources.length} total`} />
          <Card label="Processing rate" value={`${fmtNum(processing.processed_24h)} / 24h`} />
        </section>

        <section className="border border-zinc-800 rounded-md overflow-hidden">
          <div className="px-4 py-2 bg-zinc-900/40 text-sm text-zinc-400 border-b border-zinc-800">
            Source health
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-zinc-500 text-xs uppercase tracking-wide">
              <tr>
                <th className="px-4 py-2">Source</th>
                <th className="px-3 py-2">Tier</th>
                <th className="px-3 py-2">Enabled</th>
                <th className="px-3 py-2">Cadence</th>
                <th className="px-3 py-2 text-right">24h</th>
                <th className="px-3 py-2 text-right">7d</th>
                <th className="px-3 py-2 text-right">runs (ok / fail)</th>
                <th className="px-3 py-2 text-right">$ today</th>
                <th className="px-3 py-2 text-right">last run</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((s) => {
                const dot = !s.enabled
                  ? "bg-zinc-700"
                  : s.failed_24h > s.success_24h
                    ? "bg-red-500"
                    : s.runs_24h === 0
                      ? "bg-yellow-500"
                      : "bg-green-500";
                return (
                  <tr key={s.source_slug} className="border-t border-zinc-800/60 hover:bg-zinc-900/30">
                    <td className="px-4 py-2 font-mono">
                      <span className={`inline-block w-2 h-2 rounded-full ${dot} mr-2 align-middle`} />
                      <Link href={`/items?source=${s.source_slug}`} className="text-zinc-100 hover:underline">
                        {s.source_slug}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-zinc-400">{fmtTier(s.tier)}</td>
                    <td className="px-3 py-2 text-zinc-400">{s.enabled ? "yes" : "no"}</td>
                    <td className="px-3 py-2 text-zinc-400">{s.cadence_minutes}m</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(s.items_24h)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(s.items_7d)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      <span className="text-green-400">{s.success_24h}</span>
                      <span className="text-zinc-600"> / </span>
                      <span className="text-red-400">{s.failed_24h}</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-400">
                      {fmtMoney(s.cost_24h_usd, 2)}
                    </td>
                    <td className="px-3 py-2 text-right text-zinc-500">{timeAgo(s.last_run_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section className="grid md:grid-cols-2 gap-4">
          <ConceptList title="Top concepts" rows={concepts} />
          <ConceptList title="Top people" rows={people} />
        </section>
      </main>
    </>
  );
}

function ConceptList({
  title,
  rows,
}: {
  title: string;
  rows: { entity_value: string; mentions: number }[];
}) {
  return (
    <div className="border border-zinc-800 rounded-md overflow-hidden">
      <div className="px-4 py-2 bg-zinc-900/40 text-sm text-zinc-400 border-b border-zinc-800">
        {title}
      </div>
      <ul className="divide-y divide-zinc-800/60">
        {rows.map((r) => (
          <li key={r.entity_value} className="px-4 py-2 flex justify-between text-sm">
            <span className="text-zinc-200">{r.entity_value}</span>
            <span className="text-zinc-500 tabular-nums">{r.mentions}</span>
          </li>
        ))}
        {rows.length === 0 && (
          <li className="px-4 py-3 text-sm text-zinc-500">no data yet</li>
        )}
      </ul>
    </div>
  );
}
