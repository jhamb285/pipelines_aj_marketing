import Link from "next/link";
import { Nav } from "../components/Nav";
import { TopicCard } from "../components/TopicCard";
import { fmtNum, timeAgo } from "../lib/format";
import {
  getActiveTopicRun,
  getDailyBrief,
  getFlagCounts,
  getProcessingHealth,
  type TopicWithExamples,
} from "../lib/queries";

export const dynamic = "force-dynamic";

export default async function DailyBriefPage() {
  const [{ top, runners }, run, processing, flags] = await Promise.all([
    getDailyBrief(),
    getActiveTopicRun(),
    getProcessingHealth(),
    getFlagCounts(),
  ]);

  return (
    <>
      <Nav active="brief" />
      <main className="max-w-7xl mx-auto px-6 py-6 space-y-6">
        <header className="flex items-baseline justify-between">
          <h1 className="text-xl font-semibold text-zinc-100">
            Daily Brief
            <span className="text-zinc-500 text-sm font-normal ml-3">
              {todayStr()}
            </span>
          </h1>
          <div className="text-xs text-zinc-500 space-x-3">
            {run ? (
              <>
                <span>
                  run #{run.id} · <span className="text-zinc-400">{run.topic_count} topics</span>
                </span>
                <span>·</span>
                <span>{fmtNum(run.item_count)} items considered</span>
                <span>·</span>
                <span>refreshed {timeAgo(run.completed_at ?? run.started_at)}</span>
              </>
            ) : (
              <span className="text-amber-400">No active topic run yet — run the clusterer.</span>
            )}
          </div>
        </header>

        {top ? (
          <>
            <section>
              <div className="text-xs uppercase tracking-wider text-zinc-500 mb-2">
                Today&apos;s top topic
              </div>
              <TopicCard topic={top} variant="hero" />
            </section>

            {runners.length > 0 && (
              <section>
                <div className="text-xs uppercase tracking-wider text-zinc-500 mb-2">
                  Runner-ups
                </div>
                <div className="grid md:grid-cols-2 gap-3">
                  {runners.map((t) => (
                    <TopicCard key={t.id} topic={t} variant="compact" />
                  ))}
                </div>
              </section>
            )}
          </>
        ) : (
          <EmptyBrief />
        )}

        <section className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2 border-t border-zinc-900/60">
          <Mini label="Relevant 7d" value={fmtNum(flags.relevant_7d)} sub={`${fmtNum(flags.relevant_24h)} in 24h`} />
          <Mini label="Lead signals 7d" value={fmtNum(flags.lead_signal_7d)} sub={`${fmtNum(flags.lead_signal_24h)} in 24h`} />
          <Mini label="Processed 24h" value={fmtNum(processing.processed_24h)} />
          <Mini label="Pending" value={fmtNum(processing.pending)} sub={`${processing.failed_total} failed`} />
        </section>
      </main>
    </>
  );
}

function EmptyBrief() {
  return (
    <div className="border border-zinc-800 rounded-md p-12 text-center text-sm text-zinc-500 space-y-2">
      <div className="text-zinc-300 text-base">No topics yet.</div>
      <p>Apply migration <code className="text-zinc-400">0004_topics.sql</code>, then run:</p>
      <pre className="text-xs text-zinc-400 bg-zinc-950 inline-block px-3 py-2 rounded">bun src/workers/topic-clusterer.ts</pre>
      <p className="pt-2">First run takes ~60s and writes 30-80 topics from the last 7 days of relevant items.</p>
    </div>
  );
}

function todayStr(): string {
  const d = new Date();
  return d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

function Mini({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-zinc-600">{label}</div>
      <div className="text-lg font-semibold text-zinc-200 tabular-nums mt-0.5">{value}</div>
      {sub && <div className="text-xs text-zinc-600 mt-0.5">{sub}</div>}
    </div>
  );
}
