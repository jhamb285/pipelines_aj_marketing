import { Card } from "../../components/Card";
import { Nav } from "../../components/Nav";
import { fmtMoney, fmtNum, timeAgo } from "../../lib/format";
import {
  getApifyActorBreakdown,
  getCostHeadline,
  getDailyCosts,
  getGeminiEventBreakdown,
  getRecentCostRuns,
  type DailyCostRow,
} from "../../lib/queries";

export const dynamic = "force-dynamic";

export default async function CostsPage() {
  const [headline, daily, apifyActors, geminiEvents, recent] = await Promise.all([
    getCostHeadline(),
    getDailyCosts(30),
    getApifyActorBreakdown(),
    getGeminiEventBreakdown(),
    getRecentCostRuns(20),
  ]);

  // Avg daily over last 30 days
  const totalLast30 = Number(headline.total_30d);
  const avgDaily = totalLast30 / 30;

  // Burn-rate projection: if today's pace held, monthly cost
  const today24h = Number(headline.total_24h);
  const projectedMonthly = today24h * 30;

  return (
    <>
      <Nav active="costs" />
      <main className="max-w-7xl mx-auto px-6 py-6 space-y-6">
        <header className="flex items-baseline justify-between">
          <h1 className="text-xl font-semibold text-zinc-100">
            Costs
            <span className="text-zinc-500 text-sm font-normal ml-3">
              ${Number(headline.total_total).toFixed(2)} all-time
            </span>
          </h1>
          <div className="text-xs text-zinc-500">
            Apify ${Number(headline.apify_total).toFixed(2)} · Gemini ${Number(headline.gemini_total).toFixed(2)}
          </div>
        </header>

        {/* Headline cards */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card label="All-time" value={`$${Number(headline.total_total).toFixed(2)}`} sub="Apify + Gemini" />
          <Card label="Last 30d" value={`$${totalLast30.toFixed(2)}`} sub={`avg $${avgDaily.toFixed(3)}/day`} />
          <Card label="Last 7d" value={`$${Number(headline.total_7d).toFixed(2)}`} sub={`avg $${(Number(headline.total_7d) / 7).toFixed(3)}/day`} />
          <Card label="Last 24h" value={`$${today24h.toFixed(4)}`} sub={`projects to $${projectedMonthly.toFixed(2)}/mo`} />
        </section>

        {/* Per-system breakdown */}
        <section className="grid md:grid-cols-2 gap-3">
          <SystemPanel
            title="Apify"
            colorBar="bg-blue-500"
            total={Number(headline.apify_total)}
            d24h={Number(headline.apify_24h)}
            d7d={Number(headline.apify_7d)}
            d30d={Number(headline.apify_30d)}
          />
          <SystemPanel
            title="Gemini"
            colorBar="bg-emerald-500"
            total={Number(headline.gemini_total)}
            d24h={Number(headline.gemini_24h)}
            d7d={Number(headline.gemini_7d)}
            d30d={Number(headline.gemini_30d)}
          />
        </section>

        {/* Daily timeline */}
        <section>
          <div className="flex items-baseline justify-between mb-2">
            <h2 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider">
              Daily spend (last 30 days)
            </h2>
            <span className="text-xs text-zinc-600">
              <span className="inline-block w-2 h-2 bg-blue-500 rounded-sm mr-1 align-middle" /> Apify
              <span className="inline-block w-2 h-2 bg-emerald-500 rounded-sm ml-3 mr-1 align-middle" /> Gemini
            </span>
          </div>
          <DailyChart rows={daily} />
        </section>

        {/* Per-actor / per-event-type breakdowns */}
        <section className="grid md:grid-cols-2 gap-4">
          <div className="border border-zinc-800 rounded-md overflow-hidden">
            <div className="px-4 py-2 bg-zinc-900/40 text-sm text-zinc-400 border-b border-zinc-800">
              Apify by actor
            </div>
            <table className="w-full text-sm">
              <thead className="text-left text-zinc-500 text-xs uppercase tracking-wide">
                <tr>
                  <th className="px-3 py-2">Actor</th>
                  <th className="px-3 py-2 text-right">Runs</th>
                  <th className="px-3 py-2 text-right">Spend</th>
                  <th className="px-3 py-2 text-right">Last run</th>
                </tr>
              </thead>
              <tbody>
                {apifyActors.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-6 text-center text-zinc-500">No Apify runs yet.</td></tr>
                ) : apifyActors.map((a) => (
                  <tr key={a.actor} className="border-t border-zinc-800/60 hover:bg-zinc-900/30">
                    <td className="px-3 py-2 font-mono text-xs text-zinc-300 break-all">{a.actor}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-400">{a.runs}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-200">${Number(a.spend).toFixed(4)}</td>
                    <td className="px-3 py-2 text-right text-zinc-500 text-xs">{timeAgo(a.last_run_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="border border-zinc-800 rounded-md overflow-hidden">
            <div className="px-4 py-2 bg-zinc-900/40 text-sm text-zinc-400 border-b border-zinc-800">
              Gemini by event type
            </div>
            <table className="w-full text-sm">
              <thead className="text-left text-zinc-500 text-xs uppercase tracking-wide">
                <tr>
                  <th className="px-3 py-2">Event type</th>
                  <th className="px-3 py-2 text-right">Events</th>
                  <th className="px-3 py-2 text-right">Spend</th>
                  <th className="px-3 py-2 text-right">Last</th>
                </tr>
              </thead>
              <tbody>
                {geminiEvents.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-6 text-center text-zinc-500">No cost-bearing Gemini events yet.</td></tr>
                ) : geminiEvents.map((e) => (
                  <tr key={e.event_type} className="border-t border-zinc-800/60 hover:bg-zinc-900/30">
                    <td className="px-3 py-2 font-mono text-xs text-zinc-300">{e.event_type}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-400">{fmtNum(e.events)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-200">${Number(e.spend).toFixed(4)}</td>
                    <td className="px-3 py-2 text-right text-zinc-500 text-xs">{timeAgo(e.last_occurred_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recent runs */}
        <section className="border border-zinc-800 rounded-md overflow-hidden">
          <div className="px-4 py-2 bg-zinc-900/40 text-sm text-zinc-400 border-b border-zinc-800">
            Recent cost-bearing runs ({recent.length})
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-zinc-500 text-xs uppercase tracking-wide">
              <tr>
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">System</th>
                <th className="px-3 py-2">Label</th>
                <th className="px-3 py-2 text-right">Cost</th>
              </tr>
            </thead>
            <tbody>
              {recent.length === 0 ? (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-zinc-500">Nothing yet.</td></tr>
              ) : recent.map((r, i) => (
                <tr key={i} className="border-t border-zinc-800/60 hover:bg-zinc-900/30">
                  <td className="px-3 py-2 text-zinc-500">{timeAgo(r.occurred_at)}</td>
                  <td className="px-3 py-2">
                    <span className={
                      r.source === "apify"
                        ? "px-2 py-0.5 text-xs bg-blue-500/15 text-blue-300 border border-blue-500/30 rounded-full"
                        : "px-2 py-0.5 text-xs bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 rounded-full"
                    }>
                      {r.source}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-zinc-300">{r.label}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-zinc-200">${Number(r.cost).toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
    </>
  );
}

function SystemPanel({
  title,
  colorBar,
  total,
  d24h,
  d7d,
  d30d,
}: {
  title: string;
  colorBar: string;
  total: number;
  d24h: number;
  d7d: number;
  d30d: number;
}) {
  return (
    <div className="border border-zinc-800 rounded-md p-4 bg-zinc-950/40">
      <div className="flex items-baseline gap-2">
        <span className={`inline-block w-2 h-2 ${colorBar} rounded-sm`} />
        <span className="text-xs uppercase tracking-wider text-zinc-500">{title}</span>
      </div>
      <div className="text-3xl font-semibold text-zinc-100 tabular-nums mt-2">
        ${total.toFixed(2)}
      </div>
      <div className="text-xs text-zinc-600 mt-0.5">all-time</div>
      <div className="grid grid-cols-3 gap-2 mt-4 text-xs">
        <div>
          <div className="text-zinc-600 uppercase tracking-wider">24h</div>
          <div className="text-zinc-200 tabular-nums mt-0.5">${d24h.toFixed(4)}</div>
        </div>
        <div>
          <div className="text-zinc-600 uppercase tracking-wider">7d</div>
          <div className="text-zinc-200 tabular-nums mt-0.5">${d7d.toFixed(4)}</div>
        </div>
        <div>
          <div className="text-zinc-600 uppercase tracking-wider">30d</div>
          <div className="text-zinc-200 tabular-nums mt-0.5">${d30d.toFixed(4)}</div>
        </div>
      </div>
    </div>
  );
}

function DailyChart({ rows }: { rows: DailyCostRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="border border-zinc-800 rounded-md p-12 text-center text-sm text-zinc-500">
        No cost data yet.
      </div>
    );
  }

  // Stacked bar chart: Apify on bottom (blue), Gemini on top (emerald)
  const totals = rows.map((r) => Number(r.total_cost));
  const maxVal = Math.max(...totals, 0.0001);
  const W = 1000;
  const H = 200;
  const PADDING = 24;
  const chartW = W - PADDING * 2;
  const chartH = H - PADDING * 2;
  const barW = (chartW / rows.length) - 2;

  return (
    <div className="border border-zinc-800 rounded-md p-3 bg-zinc-950/40 overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full" style={{ minHeight: 220 }}>
        {/* Y-axis grid */}
        {[0.25, 0.5, 0.75, 1].map((frac) => (
          <line
            key={frac}
            x1={PADDING}
            y1={PADDING + chartH * (1 - frac)}
            x2={PADDING + chartW}
            y2={PADDING + chartH * (1 - frac)}
            stroke="#27272a"
            strokeDasharray="2,4"
          />
        ))}

        {/* Bars */}
        {rows.map((r, i) => {
          const apify = Number(r.apify_cost);
          const gemini = Number(r.gemini_cost);
          const apifyH = (apify / maxVal) * chartH;
          const geminiH = (gemini / maxVal) * chartH;
          const x = PADDING + i * (chartW / rows.length) + 1;
          const apifyY = PADDING + chartH - apifyH;
          const geminiY = apifyY - geminiH;
          return (
            <g key={r.day}>
              {apify > 0 && (
                <rect x={x} y={apifyY} width={barW} height={apifyH} fill="#3b82f6">
                  <title>{`${r.day} — Apify $${apify.toFixed(4)} (${r.apify_runs} runs)`}</title>
                </rect>
              )}
              {gemini > 0 && (
                <rect x={x} y={geminiY} width={barW} height={geminiH} fill="#10b981">
                  <title>{`${r.day} — Gemini $${gemini.toFixed(4)} (${r.gemini_events} events)`}</title>
                </rect>
              )}
            </g>
          );
        })}

        {/* Y-axis labels */}
        <text x={4} y={PADDING + 4} fontSize="10" fill="#71717a">${maxVal.toFixed(2)}</text>
        <text x={4} y={PADDING + chartH} fontSize="10" fill="#71717a">$0</text>

        {/* X-axis labels */}
        <text x={PADDING} y={H - 4} fontSize="10" fill="#71717a">{rows[0]?.day}</text>
        <text x={PADDING + chartW - 60} y={H - 4} fontSize="10" fill="#71717a">{rows[rows.length - 1]?.day}</text>
      </svg>
    </div>
  );
}
