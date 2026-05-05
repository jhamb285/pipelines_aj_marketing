import Link from "next/link";
import { notFound } from "next/navigation";
import { AnalyzeVideoButton } from "../../../components/AnalyzeVideoButton";
import { Nav } from "../../../components/Nav";
import { fmtNum, fmtTier, timeAgo } from "../../../lib/format";
import { getHnStoryByExternalId, getItemDetail, getItemEntities } from "../../../lib/queries";

export const dynamic = "force-dynamic";

export default async function ItemDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const numId = parseInt(id, 10);
  if (Number.isNaN(numId)) notFound();

  const [item, entities] = await Promise.all([
    getItemDetail(numId),
    getItemEntities(numId),
  ]);
  if (!item) notFound();

  const m = item.metrics as { story_id?: number; story_title?: string; type?: string } | null;
  const isHnComment = m?.type === "comment";
  const parentStory = isHnComment && m?.story_id ? await getHnStoryByExternalId(m.story_id) : null;

  const groups: Record<string, string[]> = {};
  for (const e of entities) {
    (groups[e.entity_type] ??= []).push(e.entity_value);
  }

  return (
    <>
      <Nav active="items" />
      <main className="max-w-5xl mx-auto px-6 py-6 space-y-6">
        <div className="text-sm text-zinc-500">
          <Link href="/items" className="hover:text-zinc-300">← Items</Link>
          <span className="mx-2">/</span>
          <span className="font-mono">#{item.id}</span>
        </div>

        <div className="space-y-1">
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono">
              {item.source_slug}
            </span>
            {item.kol_name && (
              <Link
                href={`/items?kol=${item.kol_id}`}
                className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800"
              >
                {item.kol_name} {fmtTier(item.kol_tier)}
              </Link>
            )}
            <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800">
              {item.processing_status}
            </span>
            {item.is_relevant === true && (
              <span className="px-2 py-0.5 rounded bg-green-900/30 border border-green-800/50 text-green-300">
                ● relevant
              </span>
            )}
            {item.is_relevant === false && (
              <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-500">
                not relevant
              </span>
            )}
            {item.is_lead_signal === true && (
              <span className="px-2 py-0.5 rounded bg-amber-900/30 border border-amber-800/50 text-amber-300">
                ★ lead signal
              </span>
            )}
            {item.embedding_model && (
              <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono">
                {item.embedding_model}
              </span>
            )}
          </div>

          {item.relevance_reasoning && (
            <div className="mt-3 px-3 py-2 bg-zinc-950/40 border border-zinc-800 rounded text-sm text-zinc-300 italic">
              {item.relevance_reasoning}
            </div>
          )}

          {item.title && (
            <h1 className="text-2xl font-semibold text-zinc-100 mt-3">{item.title}</h1>
          )}

          <div className="text-xs text-zinc-500">
            {item.author_handle && <>by <span className="font-mono">@{item.author_handle}</span> · </>}
            {timeAgo(item.published_at)}
            {item.external_url && (
              <>
                {" · "}
                <a
                  href={item.external_url}
                  target="_blank"
                  rel="noopener"
                  className="hover:text-zinc-300 underline"
                >
                  open original ↗
                </a>
              </>
            )}
          </div>
        </div>

        {parentStory && (
          <div className="bg-zinc-900/30 border border-zinc-800 rounded-md p-4 text-sm">
            <div className="text-xs uppercase text-zinc-500 mb-1">Parent story</div>
            <Link href={`/items/${parentStory.id}`} className="block">
              <div className="font-semibold text-zinc-100">{parentStory.title}</div>
              {parentStory.author_handle && (
                <div className="text-xs text-zinc-500 mt-0.5">by @{parentStory.author_handle}</div>
              )}
              {parentStory.body && (
                <div className="mt-2 text-zinc-400 text-xs whitespace-pre-wrap leading-relaxed">
                  {parentStory.body.length > 500
                    ? parentStory.body.slice(0, 500) + "…"
                    : parentStory.body}
                </div>
              )}
            </Link>
          </div>
        )}

        {item.body && (
          <div className="bg-zinc-950/40 border border-zinc-800 rounded-md p-4 text-zinc-200 whitespace-pre-wrap text-sm leading-relaxed">
            {isHnComment && (
              <div className="text-xs uppercase text-zinc-500 mb-2">Comment</div>
            )}
            {item.body}
          </div>
        )}

        {item.video_url && (
          <div className="space-y-2">
            <div className="text-xs uppercase text-zinc-500">Video</div>
            <div className="bg-zinc-950/40 border border-zinc-800 rounded-md p-4">
              <video
                controls
                src={item.video_url}
                className="max-w-full max-h-[60vh] rounded"
              />
              <div className="flex items-center gap-3 mt-2 text-xs">
                <a
                  href={item.video_url}
                  target="_blank"
                  rel="noopener"
                  className="text-blue-400 hover:underline break-all"
                >
                  {item.video_url}
                </a>
                <AnalyzeVideoButton itemId={item.id} videoUrl={item.video_url} />
              </div>
            </div>
          </div>
        )}

        {item.image_urls && Array.isArray(item.image_urls) && item.image_urls.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs uppercase text-zinc-500">Images</div>
            <div className="flex flex-wrap gap-2">
              {(item.image_urls as string[]).map((u) => (
                <a key={u} href={u} target="_blank" rel="noopener" className="text-xs text-zinc-400 hover:text-zinc-200 underline break-all">
                  {u}
                </a>
              ))}
            </div>
          </div>
        )}

        <section className="grid md:grid-cols-2 gap-4">
          <div className="border border-zinc-800 rounded-md overflow-hidden">
            <div className="px-4 py-2 bg-zinc-900/40 text-sm text-zinc-400 border-b border-zinc-800">
              Metrics
            </div>
            <pre className="p-4 text-xs text-zinc-300 overflow-x-auto">
              {JSON.stringify(item.metrics ?? {}, null, 2)}
            </pre>
          </div>
          <div className="border border-zinc-800 rounded-md overflow-hidden">
            <div className="px-4 py-2 bg-zinc-900/40 text-sm text-zinc-400 border-b border-zinc-800">
              Extracted entities {fmtNum(entities.length)}
            </div>
            <div className="p-4 space-y-3 text-sm">
              {(["person", "company", "product", "concept"] as const).map((t) => (
                <div key={t}>
                  <div className="text-xs uppercase text-zinc-500 mb-1">{t}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(groups[t] ?? []).map((v) => (
                      <span
                        key={v}
                        className="text-xs px-2 py-0.5 bg-zinc-900 border border-zinc-800 rounded"
                      >
                        {v}
                      </span>
                    ))}
                    {(groups[t] ?? []).length === 0 && (
                      <span className="text-xs text-zinc-600">—</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <details className="border border-zinc-800 rounded-md overflow-hidden">
          <summary className="px-4 py-2 bg-zinc-900/40 text-sm text-zinc-400 cursor-pointer">
            Raw payload (JSONB)
          </summary>
          <pre className="p-4 text-xs text-zinc-400 overflow-x-auto">
            {JSON.stringify(item.payload ?? {}, null, 2)}
          </pre>
        </details>
      </main>
    </>
  );
}
