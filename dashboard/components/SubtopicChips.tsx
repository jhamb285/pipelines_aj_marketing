"use client";

import Link from "next/link";
import type { SubtopicRow } from "../lib/queries";

const TYPE_STYLES: Record<string, string> = {
  product: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  company: "bg-purple-500/15 text-purple-300 border-purple-500/30",
  concept: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  person: "bg-zinc-700/40 text-zinc-300 border-zinc-700",
};

export function SubtopicChips({
  subtopics,
  topicSlug,
  size = "sm",
  max,
  onChipNav = "topic-detail",
}: {
  subtopics: SubtopicRow[];
  topicSlug: string;
  size?: "xs" | "sm";
  max?: number;
  onChipNav?: "topic-detail" | "items-page";
}) {
  if (!subtopics || subtopics.length === 0) return null;
  const list = max ? subtopics.slice(0, max) : subtopics;

  const padding = size === "xs" ? "px-1.5 py-0.5" : "px-2 py-0.5";
  const text = size === "xs" ? "text-[10px]" : "text-xs";

  return (
    <div className="flex flex-wrap gap-1.5 mt-2">
      {list.map((s) => {
        const cls = TYPE_STYLES[s.entity_type] ?? TYPE_STYLES.concept;
        const href =
          onChipNav === "items-page"
            ? `/items?q=${encodeURIComponent(s.display_value)}`
            : `/topics/${topicSlug}?subtopic=${encodeURIComponent(s.entity_value)}`;
        return (
          <Link
            key={s.id}
            href={href}
            className={`inline-flex items-center gap-1 ${padding} ${text} border rounded-full hover:brightness-125 transition ${cls}`}
            title={`${s.entity_type} · ${s.item_count} items`}
            onClick={(e) => e.stopPropagation()}
          >
            <span>{s.display_value}</span>
            <span className="opacity-60 tabular-nums">{s.item_count}</span>
          </Link>
        );
      })}
    </div>
  );
}
