import Link from "next/link";
import { notFound } from "next/navigation";
import { Nav } from "../../../components/Nav";
import { SubtopicChips } from "../../../components/SubtopicChips";
import { TopicCard } from "../../../components/TopicCard";
import { clip, fmtNum, timeAgo } from "../../../lib/format";
import {
  getTopicById,
  getTopicItemsForSubtopic,
  getTopicItemsGrouped,
  type SubtopicRow,
  type TopicExampleItem,
} from "../../../lib/queries";

export const dynamic = "force-dynamic";

const SOURCE_FAMILY: Record<string, string> = {
  hn: "Hacker News",
  rss: "RSS / blogs",
  github: "GitHub",
  youtube: "YouTube",
  google_trends: "Google Trends",
  linkedin: "LinkedIn",
  x_kols: "X (KOLs)",
  x_trends: "X (trends)",
  instagram: "Instagram",
  reddit: "Reddit",
  product_hunt: "Product Hunt",
};

export default async function TopicDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ subtopic?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const idOrSlug = /^\d+$/.test(id) ? parseInt(id, 10) : id;

  const topic = await getTopicById(idOrSlug);
  if (!topic) notFound();

  const subtopicFilter = sp.subtopic?.trim() || null;
  const matchedSubtopic = subtopicFilter
    ? topic.subtopics.find(
        (s) => s.entity_value === subtopicFilter.toLowerCase() ||
               s.display_value === subtopicFilter,
      ) ?? null
    : null;

  // If filtered, show only items mentioning the subtopic; else group by source.
  const filteredItems = subtopicFilter
    ? await getTopicItemsForSubtopic(topic.id, subtopicFilter)
    : null;
  const grouped = subtopicFilter ? null : await getTopicItemsGrouped(topic.id);
  const sources = grouped ? Object.keys(grouped).sort() : [];

  return (
    <>
      <Nav active="topics" />
      <main className="max-w-7xl mx-auto px-6 py-6 space-y-6">
        <div className="text-xs text-zinc-500">
          <Link href="/topics" className="hover:text-zinc-300">← All topics</Link>
        </div>

        <TopicCard topic={topic} variant="hero" />

        <SubtopicSection
          subtopics={topic.subtopics}
          topicSlug={topic.slug}
          activeFilter={matchedSubtopic ?? (subtopicFilter ? { display_value: subtopicFilter, entity_value: subtopicFilter, item_count: 0 } : null) }
        />

        {!subtopicFilter && <Angles topic={topic} />}

        <section>
          <h2 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider mb-3">
            {subtopicFilter ? (
              <>
                Items mentioning{" "}
                <span className="text-blue-300">"{matchedSubtopic?.display_value ?? subtopicFilter}"</span>
                <span className="text-zinc-600 normal-case font-normal ml-2">
                  ({filteredItems?.length ?? 0} of {topic.item_count})
                </span>
              </>
            ) : (
              "Items in this topic — grouped by source"
            )}
          </h2>
          {subtopicFilter ? (
            <FilteredItemList items={filteredItems ?? []} />
          ) : (
            <div className="space-y-6">
              {sources.map((src) => (
                <SourceGroup key={src} slug={src} items={grouped![src]!} />
              ))}
            </div>
          )}
        </section>
      </main>
    </>
  );
}

function SubtopicSection({
  subtopics,
  topicSlug,
  activeFilter,
}: {
  subtopics: SubtopicRow[];
  topicSlug: string;
  activeFilter: { display_value: string; entity_value: string; item_count: number } | null;
}) {
  if (subtopics.length === 0 && !activeFilter) return null;
  return (
    <section className="border border-zinc-800 rounded-md p-4 bg-zinc-950/30">
      <div className="flex items-baseline justify-between mb-2">
        <div className="text-xs uppercase tracking-wider text-zinc-500">
          Subtopics — specific named entities in this topic
        </div>
        {activeFilter && (
          <Link
            href={`/topics/${topicSlug}`}
            className="text-xs text-zinc-500 hover:text-zinc-200"
          >
            ✕ clear filter
          </Link>
        )}
      </div>
      {activeFilter && (
        <div className="text-sm text-blue-300 mb-3">
          Filtering to items mentioning <strong>{activeFilter.display_value}</strong>
        </div>
      )}
      <SubtopicChips subtopics={subtopics} topicSlug={topicSlug} max={20} />
    </section>
  );
}

function FilteredItemList({ items }: { items: TopicExampleItem[] }) {
  if (items.length === 0) {
    return (
      <div className="border border-zinc-800 rounded-md p-8 text-center text-sm text-zinc-500">
        No items in this topic match the subtopic filter.
      </div>
    );
  }
  return (
    <div className="border border-zinc-800 rounded-md overflow-hidden">
      <ul className="divide-y divide-zinc-900/60">
        {items.map((item) => (
          <ItemRow key={item.raw_item_id} item={item} />
        ))}
      </ul>
    </div>
  );
}

function Angles({ topic }: { topic: { name: string; blurb: string | null; source_slugs: string[]; kol_count: number } }) {
  // Lightweight client-free "angle suggestions" — derived from topic data.
  // Phase B will replace this with an LLM-generated set per topic.
  const angles: { label: string; text: string }[] = [];

  if (topic.kol_count > 0) {
    angles.push({
      label: "Contrarian take",
      text: `Counter the framing your KOLs are using on "${topic.name}". What's the un-stated assumption?`,
    });
  }
  if (topic.source_slugs.includes("hn") && topic.source_slugs.includes("rss")) {
    angles.push({
      label: "Operation leak",
      text: `HN comments + blog posts show real workflows. Pull 2-3 specific tactics into a "how it actually runs" thread.`,
    });
  }
  if (topic.source_slugs.includes("github")) {
    angles.push({
      label: "Underhyped vs overhyped",
      text: `A repo is gaining stars. Is it actually used in production, or just starred? Pair the launch story with HN/RSS skeptic takes.`,
    });
  }
  if (angles.length === 0) {
    angles.push({
      label: "Field note",
      text: `Pick the most concrete item below and frame it as a "what I noticed this week" observation for agency owners.`,
    });
  }

  return (
    <section className="border border-zinc-800 rounded-md p-4 bg-zinc-950/30">
      <div className="text-xs uppercase tracking-wider text-zinc-500 mb-2">
        Angle suggestions <span className="text-zinc-700 normal-case ml-2">(rule-based for now — LLM-generated in Phase B)</span>
      </div>
      <ul className="space-y-2">
        {angles.map((a, i) => (
          <li key={i} className="text-sm">
            <span className="inline-block px-2 py-0.5 text-[10px] uppercase tracking-wider bg-zinc-800 text-zinc-300 rounded mr-2">
              {a.label}
            </span>
            <span className="text-zinc-300">{a.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SourceGroup({ slug, items }: { slug: string; items: TopicExampleItem[] }) {
  return (
    <div className="border border-zinc-800 rounded-md overflow-hidden">
      <div className="px-4 py-2 bg-zinc-900/40 text-xs uppercase tracking-wider text-zinc-400 border-b border-zinc-800 flex justify-between items-baseline">
        <span>{SOURCE_FAMILY[slug] ?? slug}</span>
        <span className="text-zinc-600 normal-case">{items.length} items</span>
      </div>
      <ul className="divide-y divide-zinc-900/60">
        {items.map((item) => (
          <ItemRow key={item.raw_item_id} item={item} />
        ))}
      </ul>
    </div>
  );
}

function ItemRow({ item }: { item: TopicExampleItem }) {
  const display = item.title || item.body_excerpt || "(no title)";
  return (
    <li className="px-4 py-3 hover:bg-zinc-900/30">
      <div className="flex justify-between items-start gap-3">
        <div className="flex-1 min-w-0">
          {item.external_url ? (
            <a
              href={item.external_url}
              target="_blank"
              rel="noreferrer"
              className="text-zinc-200 hover:text-blue-400 text-sm font-medium"
            >
              {clip(display, 200)}
            </a>
          ) : (
            <span className="text-zinc-200 text-sm">{clip(display, 200)}</span>
          )}
          <div className="text-xs text-zinc-500 mt-1 flex items-center gap-2 flex-wrap">
            {item.kol_name && (
              <span className="text-zinc-300">{item.kol_name}</span>
            )}
            {item.author_handle && !item.kol_name && (
              <span>@{item.author_handle}</span>
            )}
            <span>·</span>
            <span>{timeAgo(item.published_at)}</span>
            {item.engagement > 0 && (
              <>
                <span>·</span>
                <span className="tabular-nums">{fmtNum(item.engagement)}</span>
              </>
            )}
          </div>
        </div>
        <Link
          href={`/items/${item.raw_item_id}`}
          className="text-zinc-600 hover:text-zinc-400 text-xs whitespace-nowrap"
        >
          detail →
        </Link>
      </div>
    </li>
  );
}
