import Link from "next/link";
import type { SubtopicRow, TopicWithExamples, TopicRow } from "../lib/queries";
import { fmtNum, timeAgo, clip } from "../lib/format";
import { SubtopicChips } from "./SubtopicChips";

type Variant = "hero" | "compact" | "list";

const STAGE_STYLES: Record<string, string> = {
  emerging: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  building: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  peaked: "bg-red-500/15 text-red-300 border-red-500/30",
  fading: "bg-zinc-700/40 text-zinc-500 border-zinc-700",
};

const SOURCE_LABELS: Record<string, string> = {
  hn: "HN",
  rss: "RSS",
  github: "GH",
  youtube: "YT",
  google_trends: "Trends",
  linkedin: "LI",
  x_kols: "X-KOL",
  x_trends: "X-Tr",
  instagram: "IG",
  reddit: "R",
  product_hunt: "PH",
};

export function TopicCard({
  topic,
  variant = "list",
}: {
  topic: TopicWithExamples | TopicRow;
  variant?: Variant;
}) {
  const examples =
    "examples" in topic ? (topic as TopicWithExamples).examples : [];
  const topKols =
    "top_kols" in topic ? (topic as TopicWithExamples).top_kols : [];
  const subtopics: SubtopicRow[] =
    "subtopics" in topic ? (topic as TopicWithExamples).subtopics ?? [] : [];

  if (variant === "hero") {
    return (
      <Link
        href={`/topics/${topic.slug}`}
        className="block border border-zinc-700 hover:border-zinc-500 rounded-lg p-6 bg-gradient-to-br from-zinc-900/40 to-zinc-950/40 transition"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1">
            <StagePill stage={topic.stage} />
            <h2 className="text-2xl font-semibold text-zinc-100 mt-2">
              {topic.name}
            </h2>
            {topic.blurb && (
              <p className="text-zinc-400 text-sm mt-2 leading-relaxed">
                {topic.blurb}
              </p>
            )}
            <SubtopicChips subtopics={subtopics} topicSlug={topic.slug} max={8} />
          </div>
          <Velocity v={topic.velocity_24h} />
        </div>

        <div className="grid md:grid-cols-2 gap-6 mt-5">
          <div>
            <div className="text-xs uppercase tracking-wider text-zinc-600 mb-2">Driving items</div>
            <ul className="space-y-2">
              {examples.slice(0, 3).map((e) => (
                <li key={e.raw_item_id} className="text-sm">
                  <span className="text-zinc-600 font-mono text-xs mr-2">
                    [{SOURCE_LABELS[e.source_slug] ?? e.source_slug}]
                  </span>
                  <span className="text-zinc-200">{clip(e.title || e.body_excerpt, 100)}</span>
                  {e.engagement > 0 && (
                    <span className="text-zinc-500 text-xs ml-2 tabular-nums">
                      · {fmtNum(e.engagement)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-3">
            <Meta topic={topic} topKols={topKols} />
          </div>
        </div>
      </Link>
    );
  }

  if (variant === "compact") {
    return (
      <Link
        href={`/topics/${topic.slug}`}
        className="block border border-zinc-800 hover:border-zinc-600 rounded-md p-4 transition bg-zinc-950/30"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <StagePill stage={topic.stage} />
            <h3 className="text-base font-semibold text-zinc-100 mt-1.5 truncate">
              {topic.name}
            </h3>
            {topic.blurb && (
              <p className="text-zinc-500 text-xs mt-1 line-clamp-2">
                {clip(topic.blurb, 160)}
              </p>
            )}
          </div>
          <Velocity v={topic.velocity_24h} small />
        </div>
        <div className="flex items-center gap-3 mt-3 text-xs text-zinc-500">
          <span>{fmtNum(topic.item_count)} items</span>
          <SourceDots slugs={topic.source_slugs} />
          {topic.kol_count > 0 && (
            <span className="text-zinc-400">{topic.kol_count} KOL{topic.kol_count > 1 ? "s" : ""}</span>
          )}
        </div>
        <SubtopicChips subtopics={subtopics} topicSlug={topic.slug} max={5} size="xs" />
      </Link>
    );
  }

  // list variant
  return (
    <Link
      href={`/topics/${topic.slug}`}
      className="block border border-zinc-800 hover:border-zinc-600 rounded-md p-3 transition bg-zinc-950/30"
    >
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <StagePill stage={topic.stage} />
            <h3 className="text-sm font-semibold text-zinc-100 truncate">
              {topic.name}
            </h3>
          </div>
          {topic.blurb && (
            <p className="text-zinc-500 text-xs mt-1 line-clamp-1">
              {topic.blurb}
            </p>
          )}
          <div className="flex items-center gap-3 mt-2 text-xs text-zinc-600">
            <span>{fmtNum(topic.item_count)} items</span>
            <SourceDots slugs={topic.source_slugs} />
            {topic.kol_count > 0 && (
              <span>{topic.kol_count} KOL{topic.kol_count > 1 ? "s" : ""}</span>
            )}
            <span>last {timeAgo(topic.last_seen_at)}</span>
          </div>
        </div>
        <Velocity v={topic.velocity_24h} small />
      </div>
    </Link>
  );
}

function StagePill({ stage }: { stage: string }) {
  const cls = STAGE_STYLES[stage] ?? STAGE_STYLES.emerging;
  return (
    <span className={`inline-block px-2 py-0.5 text-[10px] uppercase tracking-wider border rounded-full ${cls}`}>
      {stage}
    </span>
  );
}

function Velocity({ v, small = false }: { v: number; small?: boolean }) {
  const arrow = v >= 5 ? "▲" : v >= 1 ? "↗" : "·";
  const cls =
    v >= 5
      ? "text-green-400"
      : v >= 1
        ? "text-zinc-300"
        : "text-zinc-600";
  if (small) {
    return (
      <div className={`text-right ${cls} tabular-nums`}>
        <div className="text-base font-semibold leading-none">{v}</div>
        <div className="text-[10px] uppercase tracking-wider text-zinc-600 mt-0.5">/ 24h</div>
      </div>
    );
  }
  return (
    <div className={`text-right ${cls} tabular-nums`}>
      <div className="text-3xl font-semibold leading-none">
        {arrow} {v}
      </div>
      <div className="text-[10px] uppercase tracking-wider text-zinc-600 mt-1">items / 24h</div>
    </div>
  );
}

function SourceDots({ slugs }: { slugs: string[] }) {
  if (!slugs || slugs.length === 0) return null;
  return (
    <span className="flex items-center gap-1">
      {slugs.slice(0, 6).map((s) => (
        <span
          key={s}
          title={s}
          className="px-1 py-0 text-[9px] uppercase tracking-wider text-zinc-400 bg-zinc-900 border border-zinc-800 rounded"
        >
          {SOURCE_LABELS[s] ?? s}
        </span>
      ))}
      {slugs.length > 6 && <span className="text-zinc-600">+{slugs.length - 6}</span>}
    </span>
  );
}

function Meta({
  topic,
  topKols,
}: {
  topic: TopicWithExamples | TopicRow;
  topKols: { id: number; name: string; tier: number | null }[];
}) {
  return (
    <div className="space-y-2 text-sm">
      <Row label="Item count" value={fmtNum(topic.item_count)} />
      <Row label="Source spread" value={`${topic.source_spread} sources`} />
      <Row label="Sources" value={<SourceDots slugs={topic.source_slugs} />} />
      <Row
        label="KOLs covering"
        value={
          topKols.length > 0 ? (
            <span className="text-zinc-300">
              {topKols.map((k) => k.name).join(" · ")}
            </span>
          ) : (
            <span className="text-zinc-600">—</span>
          )
        }
      />
      <Row label="First seen" value={timeAgo(topic.first_seen_at)} />
      <Row label="Last activity" value={timeAgo(topic.last_seen_at)} />
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-xs uppercase tracking-wider text-zinc-600">{label}</span>
      <span className="text-zinc-300">{value}</span>
    </div>
  );
}
