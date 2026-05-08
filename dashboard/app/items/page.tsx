import Link from "next/link";
import { AnalyzeVideoButton } from "../../components/AnalyzeVideoButton";
import { Nav } from "../../components/Nav";
import { clip, fmtNum, timeAgo } from "../../lib/format";
import { listItems, type HnTrack, type RssTrack } from "../../lib/queries";

export const dynamic = "force-dynamic";

const HN_TRACK_OPTIONS: { key: HnTrack; label: string; tone: string }[] = [
  { key: "ai_news", label: "AI news (24h)", tone: "text-emerald-300 border-emerald-500/40 bg-emerald-500/10" },
  { key: "show_hn_github", label: "Show HN repos (7d)", tone: "text-blue-300 border-blue-500/40 bg-blue-500/10" },
  { key: "firehose", label: "Firehose (lead-mining)", tone: "text-zinc-300 border-zinc-600 bg-zinc-800/50" },
];

const RSS_TRACK_OPTIONS: { key: RssTrack; label: string; tone: string }[] = [
  { key: "lab", label: "Lab", tone: "text-purple-300 border-purple-500/40 bg-purple-500/10" },
  { key: "news", label: "News", tone: "text-blue-300 border-blue-500/40 bg-blue-500/10" },
  { key: "kol", label: "KOL", tone: "text-orange-300 border-orange-500/40 bg-orange-500/10" },
  { key: "aggregator", label: "Aggregator", tone: "text-zinc-300 border-zinc-600 bg-zinc-800/50" },
  { key: "vertical", label: "Vertical", tone: "text-emerald-300 border-emerald-500/40 bg-emerald-500/10" },
];

function parseHnTrack(raw: string | undefined): HnTrack | undefined {
  if (raw === "ai_news" || raw === "show_hn_github" || raw === "firehose") return raw;
  return undefined;
}

function parseRssTrack(raw: string | undefined): RssTrack | undefined {
  if (raw === "lab" || raw === "news" || raw === "kol" || raw === "aggregator" || raw === "vertical") return raw;
  return undefined;
}

export default async function ItemsPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; kol?: string; q?: string; page?: string; rt?: string; relevant?: string; lead?: string; curated?: string; sort?: string; hn_track?: string; rss_track?: string }>;
}) {
  const sp = await searchParams;
  const page = sp.page ? parseInt(sp.page, 10) : 1;
  const excludeRetweets = sp.rt !== "1";
  const relevantOnly = sp.relevant === "1";
  const leadOnly = sp.lead === "1";
  const curatedOnly = sp.curated === "1";
  const sort = sp.sort === "likes" ? "likes" : "published";
  const hnTrack = parseHnTrack(sp.hn_track);
  const rssTrack = parseRssTrack(sp.rss_track);

  const { rows, total } = await listItems({
    source: sp.source,
    kolId: sp.kol ? parseInt(sp.kol, 10) : undefined,
    q: sp.q,
    excludeRetweets,
    relevantOnly,
    leadOnly,
    curatedOnly,
    hnTrack,
    rssTrack,
    sort,
    page,
    pageSize: 30,
  });
  const pageSize = 30;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  const linkBase = (overrides: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    if (sp.source) next.set("source", sp.source);
    if (sp.kol) next.set("kol", sp.kol);
    if (sp.q) next.set("q", sp.q);
    if (sp.rt === "1") next.set("rt", "1");
    if (sp.relevant === "1") next.set("relevant", "1");
    if (sp.lead === "1") next.set("lead", "1");
    if (curatedOnly) next.set("curated", "1");
    if (hnTrack) next.set("hn_track", hnTrack);
    if (rssTrack) next.set("rss_track", rssTrack);
    if (sp.sort === "likes") next.set("sort", "likes");
    if (page > 1) next.set("page", String(page));
    for (const [k, v] of Object.entries(overrides)) {
      if (v == null) next.delete(k);
      else next.set(k, v);
    }
    return `/items${next.toString() ? "?" + next.toString() : ""}`;
  };

  return (
    <>
      <Nav active="items" />
      <main className="max-w-7xl mx-auto px-6 py-6 space-y-4">
        <div className="flex items-baseline justify-between">
          <h1 className="text-xl font-semibold text-zinc-100">
            Items <span className="text-zinc-500 text-sm font-normal">— {fmtNum(total)} matching</span>
          </h1>
          <div className="text-xs flex gap-3 items-center">
            <Link
              href={linkBase({ curated: curatedOnly ? undefined : "1", page: undefined })}
              className={curatedOnly ? "text-amber-300 font-semibold" : "text-zinc-500 hover:text-amber-300"}
            >
              {curatedOnly ? "★ curated only" : "★ curated only"}
            </Link>
            <Link
              href={linkBase({ relevant: relevantOnly ? undefined : "1", page: undefined })}
              className={relevantOnly ? "text-green-400" : "text-zinc-500 hover:text-zinc-300"}
            >
              {relevantOnly ? "✓ relevant only" : "relevant only"}
            </Link>
            <Link
              href={linkBase({ lead: leadOnly ? undefined : "1", page: undefined })}
              className={leadOnly ? "text-amber-400" : "text-zinc-500 hover:text-zinc-300"}
            >
              {leadOnly ? "✓ lead signals" : "lead signals only"}
            </Link>
            <Link
              href={linkBase({ rt: excludeRetweets ? "1" : undefined, page: undefined })}
              className="text-zinc-500 hover:text-zinc-300"
            >
              {excludeRetweets ? "show retweets" : "hide retweets"}
            </Link>
            <span className="text-zinc-700">|</span>
            <span className="text-zinc-500">sort:</span>
            <Link
              href={linkBase({ sort: undefined, page: undefined })}
              className={sort === "published" ? "text-zinc-200" : "text-zinc-500 hover:text-zinc-300"}
            >
              published
            </Link>
            <Link
              href={linkBase({ sort: "likes", page: undefined })}
              className={sort === "likes" ? "text-zinc-200" : "text-zinc-500 hover:text-zinc-300"}
            >
              likes
            </Link>
          </div>
        </div>

        {/* Filters */}
        <form action="/items" method="get" className="flex gap-2 text-sm">
          <input
            name="q"
            defaultValue={sp.q ?? ""}
            placeholder="search title/body…"
            className="bg-zinc-900 border border-zinc-800 rounded px-3 py-1.5 text-sm text-zinc-100 placeholder-zinc-500 flex-1 max-w-md"
          />
          <select
            name="source"
            defaultValue={sp.source ?? ""}
            className="bg-zinc-900 border border-zinc-800 rounded px-2 py-1.5 text-sm text-zinc-100"
          >
            <option value="">all sources</option>
            <option value="hn">hn</option>
            <option value="rss">AI News (rss)</option>
            <option value="google_trends">google_trends</option>
            <option value="github">github</option>
            <option value="reddit">reddit</option>
            <option value="product_hunt">product_hunt</option>
            <option value="youtube">youtube</option>
            <option value="linkedin">linkedin</option>
            <option value="x_kols">x_kols</option>
            <option value="x_trends">x_trends</option>
            <option value="instagram">instagram</option>
          </select>
          {!excludeRetweets ? <input type="hidden" name="rt" value="1" /> : null}
          <button className="px-3 py-1.5 bg-zinc-100 text-zinc-900 rounded text-sm">Apply</button>
          {(sp.source || sp.kol || sp.q || hnTrack || rssTrack) && (
            <Link
              href="/items"
              className="px-3 py-1.5 border border-zinc-800 rounded text-sm text-zinc-300"
            >
              Clear
            </Link>
          )}
        </form>

        {/* RSS / AI News track chips — only meaningful when source is rss (or unfiltered) */}
        {(!sp.source || sp.source === "rss") && (
          <div className="flex items-center gap-2 text-xs flex-wrap">
            <span className="text-zinc-600 uppercase tracking-wider mr-1">AI News track:</span>
            {RSS_TRACK_OPTIONS.map((opt) => {
              const active = rssTrack === opt.key;
              return (
                <Link
                  key={opt.key}
                  href={linkBase({ rss_track: active ? undefined : opt.key, page: undefined })}
                  className={
                    "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border " +
                    (active ? opt.tone : "text-zinc-500 border-zinc-800 hover:text-zinc-300")
                  }
                >
                  {active && <span>✓</span>}
                  {opt.label}
                </Link>
              );
            })}
            {rssTrack && (
              <Link
                href={linkBase({ rss_track: undefined, page: undefined })}
                className="text-zinc-600 hover:text-zinc-300 ml-1"
              >
                ✕ clear track
              </Link>
            )}
          </div>
        )}

        {/* HN track chips — only meaningful when source is hn (or unfiltered) */}
        {(!sp.source || sp.source === "hn") && (
          <div className="flex items-center gap-2 text-xs flex-wrap">
            <span className="text-zinc-600 uppercase tracking-wider mr-1">HN track:</span>
            {HN_TRACK_OPTIONS.map((opt) => {
              const active = hnTrack === opt.key;
              return (
                <Link
                  key={opt.key}
                  href={linkBase({ hn_track: active ? undefined : opt.key, page: undefined })}
                  className={
                    "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border " +
                    (active ? opt.tone : "text-zinc-500 border-zinc-800 hover:text-zinc-300")
                  }
                >
                  {active && <span>✓</span>}
                  {opt.label}
                </Link>
              );
            })}
            {hnTrack && (
              <Link
                href={linkBase({ hn_track: undefined, page: undefined })}
                className="text-zinc-600 hover:text-zinc-300 ml-1"
              >
                ✕ clear track
              </Link>
            )}
          </div>
        )}

        <div className="border border-zinc-800 rounded-md overflow-x-auto">
          <table className="w-full min-w-[1200px] text-sm">
            <thead className="text-left text-zinc-500 text-xs uppercase tracking-wide">
              <tr>
                <th className="px-4 py-2 w-10">Flags</th>
                <th className="px-3 py-2">Source</th>
                <th className="px-3 py-2">KOL</th>
                <th className="px-3 py-2">Author</th>
                <th className="px-3 py-2">Body</th>
                <th className="px-3 py-2">Topics</th>
                <th className="px-3 py-2">Media</th>
                <th className="px-3 py-2 text-right">Likes</th>
                <th className="px-3 py-2 text-right">Published</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const m = r.metrics as
                  | {
                      likes?: number;
                      points?: number;
                      story_id?: number;
                      story_title?: string;
                      type?: string;
                      hn_track?: HnTrack;
                      rss_track?: RssTrack;
                      github_repo?: string;
                      num_comments?: number;
                      feedName?: string;
                    }
                  | null;
                const likes = m?.likes ?? m?.points ?? null;
                const isHnComment = m?.type === "comment";
                const hnTrackTag = m?.hn_track;
                const rssTrackTag = m?.rss_track;
                const githubRepo = m?.github_repo;
                const hookText = (m as { hook_text?: string } | null)?.hook_text;
                const hookRating = (m as { hook_rating?: number | null } | null)?.hook_rating;
                const contentCategory = (m as { content_category?: string | null } | null)?.content_category;
                // Display alias for the rss source slug.
                const displaySlug = r.source_slug === "rss" ? "ai_news" : r.source_slug;
                return (
                  <tr key={r.id} className="border-t border-zinc-800/60 hover:bg-zinc-900/30 align-top">
                    <td className="px-4 py-2">
                      <div className="flex gap-1 leading-none items-center">
                        {r.curated === true && (
                          <span
                            title={`Curated · ${r.curation_source ?? "manual"}`}
                            className="text-amber-300 text-xs leading-none"
                          >
                            ★
                          </span>
                        )}
                        {r.is_relevant === true && (
                          <span title={r.relevance_reasoning ?? "Relevant"} className="inline-block w-2 h-2 rounded-full bg-green-500" />
                        )}
                        {r.is_lead_signal === true && (
                          <span title={r.relevance_reasoning ?? "Lead signal"} className="inline-block w-2 h-2 rounded-full bg-amber-400" />
                        )}
                        {r.is_relevant === null && (
                          <span title="not yet processed" className="inline-block w-2 h-2 rounded-full bg-zinc-700" />
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-zinc-400">
                      <div>{displaySlug}</div>
                      {hnTrackTag && hnTrackTag !== "firehose" && (
                        <Link
                          href={linkBase({ hn_track: hnTrackTag, page: undefined })}
                          className={
                            "inline-block mt-1 px-1.5 py-0.5 text-[10px] rounded border " +
                            (hnTrackTag === "ai_news"
                              ? "text-emerald-300 border-emerald-500/40 bg-emerald-500/10"
                              : "text-blue-300 border-blue-500/40 bg-blue-500/10")
                          }
                        >
                          {hnTrackTag === "ai_news" ? "ai news" : "show hn"}
                        </Link>
                      )}
                      {rssTrackTag && (
                        <Link
                          href={linkBase({ rss_track: rssTrackTag, page: undefined })}
                          className={
                            "inline-block mt-1 px-1.5 py-0.5 text-[10px] rounded border " +
                            (rssTrackTag === "lab"
                              ? "text-purple-300 border-purple-500/40 bg-purple-500/10"
                              : rssTrackTag === "news"
                                ? "text-blue-300 border-blue-500/40 bg-blue-500/10"
                                : rssTrackTag === "kol"
                                  ? "text-orange-300 border-orange-500/40 bg-orange-500/10"
                                  : rssTrackTag === "aggregator"
                                    ? "text-zinc-300 border-zinc-600 bg-zinc-800/50"
                                    : "text-emerald-300 border-emerald-500/40 bg-emerald-500/10")
                          }
                        >
                          {rssTrackTag}
                        </Link>
                      )}
                      {m?.feedName && r.source_slug === "rss" && (
                        <div className="mt-1 text-[10px] text-zinc-500 truncate max-w-[140px]" title={m.feedName}>
                          {clip(m.feedName, 22)}
                        </div>
                      )}
                      {githubRepo && (
                        <a
                          href={`https://github.com/${githubRepo}`}
                          target="_blank"
                          rel="noreferrer"
                          className="block mt-1 text-[10px] text-zinc-300 hover:text-zinc-100 truncate max-w-[140px]"
                          title={githubRepo}
                        >
                          ↗ {githubRepo}
                        </a>
                      )}
                    </td>
                    <td className="px-3 py-2 text-zinc-300">
                      {r.kol_name ? (
                        <Link href={`/items?kol=${r.kol_id}`} className="hover:text-zinc-100">
                          {r.kol_name}
                        </Link>
                      ) : (
                        <span className="text-zinc-600">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-zinc-500 font-mono text-xs">
                      {r.author_handle ?? "—"}
                    </td>
                    <td className="px-3 py-2 max-w-xl">
                      <Link href={`/items/${r.id}`} className="text-zinc-200 hover:text-white">
                        {/* For HN comments, show the parent story title in dim gray */}
                        {isHnComment && m?.story_title && (
                          <div className="text-[11px] text-zinc-500 mb-0.5">
                            re: {clip(m.story_title, 80)}
                          </div>
                        )}
                        {r.title && (
                          <div className="font-semibold mb-0.5">{clip(r.title, 90)}</div>
                        )}
                        {/* Curated reel hook preview */}
                        {r.curated && hookText && (
                          <div className="my-1 px-2 py-1.5 bg-amber-500/5 border-l-2 border-amber-500/40 rounded-r text-[12px] italic text-amber-100">
                            &ldquo;{clip(hookText, 220)}&rdquo;
                            {hookRating != null && hookRating > 0 && (
                              <span className="text-amber-400 not-italic ml-2">★ {hookRating}/10</span>
                            )}
                          </div>
                        )}
                        {r.curated && contentCategory && (
                          <div className="text-[11px] text-amber-300 mb-1">
                            {contentCategory}
                          </div>
                        )}
                        <div className="text-zinc-400">{clip(r.body, 200)}</div>
                      </Link>
                      {r.relevance_reasoning && (r.is_relevant || r.is_lead_signal) && (
                        <div className="mt-1 text-[11px] text-zinc-500 italic">
                          {clip(r.relevance_reasoning, 140)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1 max-w-[180px]">
                        {(r.top_concepts ?? []).slice(0, 3).map((c) => (
                          <Link
                            key={c}
                            href={`/items?q=${encodeURIComponent(c)}`}
                            className="text-[11px] px-1.5 py-0.5 bg-zinc-900 border border-zinc-800 rounded hover:bg-zinc-800 text-zinc-300"
                          >
                            {clip(c, 30)}
                          </Link>
                        ))}
                        {(!r.top_concepts || r.top_concepts.length === 0) && (
                          <span className="text-zinc-700">—</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {r.video_url ? (
                        <div className="flex flex-col gap-1">
                          <a
                            href={r.video_url}
                            target="_blank"
                            rel="noopener"
                            className="text-xs text-blue-400 hover:underline"
                          >
                            ▶ video
                          </a>
                          <AnalyzeVideoButton itemId={r.id} videoUrl={r.video_url} />
                        </div>
                      ) : (
                        <span className="text-zinc-700 text-xs">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right text-zinc-400 tabular-nums whitespace-nowrap">
                      {likes != null ? fmtNum(likes) : "—"}
                    </td>
                    <td className="px-3 py-2 text-right text-zinc-500 whitespace-nowrap">
                      {timeAgo(r.published_at)}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-6 text-zinc-500 text-center">
                    No items match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {pages > 1 && (
          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <span>page {page} / {pages}</span>
            {page > 1 && (
              <Link
                href={linkBase({ page: String(page - 1) })}
                className="px-3 py-1 border border-zinc-800 rounded hover:bg-zinc-900"
              >
                ← prev
              </Link>
            )}
            {page < pages && (
              <Link
                href={linkBase({ page: String(page + 1) })}
                className="px-3 py-1 border border-zinc-800 rounded hover:bg-zinc-900"
              >
                next →
              </Link>
            )}
          </div>
        )}
      </main>
    </>
  );
}
