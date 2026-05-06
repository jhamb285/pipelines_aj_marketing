import Link from "next/link";
import { Nav } from "../../components/Nav";
import { TopicCard } from "../../components/TopicCard";
import { fmtNum } from "../../lib/format";
import {
  getActiveTopicRun,
  listTopics,
  type TopicRow,
} from "../../lib/queries";

export const dynamic = "force-dynamic";

const STAGES = ["all", "emerging", "building", "peaked", "fading"] as const;
type Stage = (typeof STAGES)[number];

const SORTS = [
  { key: "velocity", label: "Velocity" },
  { key: "items", label: "Item count" },
  { key: "freshness", label: "Freshness" },
] as const;
type Sort = (typeof SORTS)[number]["key"];

export default async function TopicsPage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; sort?: string; spread?: string }>;
}) {
  const sp = await searchParams;
  const stage: Stage = (STAGES.includes(sp.stage as Stage) ? sp.stage : "all") as Stage;
  const sort: Sort = (SORTS.some((s) => s.key === sp.sort) ? sp.sort : "velocity") as Sort;
  const minSpread = sp.spread ? parseInt(sp.spread, 10) : undefined;

  const [run, topics] = await Promise.all([
    getActiveTopicRun(),
    listTopics({
      stage: stage === "all" ? undefined : stage,
      minSpread,
      sort,
      limit: 200,
    }),
  ]);

  return (
    <>
      <Nav active="topics" />
      <main className="max-w-7xl mx-auto px-6 py-6 space-y-4">
        <header className="flex items-baseline justify-between">
          <h1 className="text-xl font-semibold text-zinc-100">
            Topics
            <span className="text-zinc-500 text-sm font-normal ml-3">
              {fmtNum(topics.length)} matching
            </span>
          </h1>
          {run && (
            <div className="text-xs text-zinc-500">
              run #{run.id} · {run.topic_count} topics from {fmtNum(run.item_count)} items
            </div>
          )}
        </header>

        <div className="flex items-center gap-2 text-xs flex-wrap border-b border-zinc-900/60 pb-3">
          <span className="text-zinc-600 uppercase tracking-wider">Stage:</span>
          {STAGES.map((s) => (
            <FilterPill
              key={s}
              active={stage === s}
              href={buildUrl({ ...sp, stage: s === "all" ? undefined : s })}
              label={s}
            />
          ))}
          <span className="text-zinc-700 mx-2">|</span>
          <span className="text-zinc-600 uppercase tracking-wider">Min spread:</span>
          {[undefined, "2", "3", "4"].map((v) => (
            <FilterPill
              key={v ?? "any"}
              active={(sp.spread ?? undefined) === v}
              href={buildUrl({ ...sp, spread: v })}
              label={v ?? "any"}
            />
          ))}
          <span className="text-zinc-700 mx-2">|</span>
          <span className="text-zinc-600 uppercase tracking-wider">Sort:</span>
          {SORTS.map((s) => (
            <FilterPill
              key={s.key}
              active={sort === s.key}
              href={buildUrl({ ...sp, sort: s.key })}
              label={s.label}
            />
          ))}
        </div>

        {topics.length === 0 ? (
          <Empty />
        ) : (
          <div className="grid md:grid-cols-2 gap-3">
            {topics.map((t) => (
              <TopicCard key={t.id} topic={t} variant="list" />
            ))}
          </div>
        )}
      </main>
    </>
  );
}

function buildUrl(params: Record<string, string | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v != null && v !== "") u.set(k, v);
  }
  const qs = u.toString();
  return `/topics${qs ? `?${qs}` : ""}`;
}

function FilterPill({
  active,
  href,
  label,
}: {
  active: boolean;
  href: string;
  label: string;
}) {
  return (
    <Link
      href={href}
      className={
        active
          ? "px-2 py-0.5 rounded-full bg-zinc-200 text-zinc-900 capitalize"
          : "px-2 py-0.5 rounded-full text-zinc-400 hover:text-zinc-200 capitalize"
      }
    >
      {label}
    </Link>
  );
}

function Empty() {
  return (
    <div className="border border-zinc-800 rounded-md p-12 text-center text-zinc-500 text-sm">
      No topics match these filters.
    </div>
  );
}
