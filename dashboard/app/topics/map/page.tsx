import Link from "next/link";
import { Nav } from "../../../components/Nav";
import { MindMap } from "../../../components/MindMap";
import { getActiveTopicRun, getTopicGraph } from "../../../lib/queries";
import { fmtNum } from "../../../lib/format";

export const dynamic = "force-dynamic";

export default async function MapPage({
  searchParams,
}: {
  searchParams: Promise<{ detail?: string }>;
}) {
  const sp = await searchParams;
  const detail = sp.detail === "1";

  const [run, graph] = await Promise.all([
    getActiveTopicRun(),
    getTopicGraph({ detail, topUmbrellas: 12, subtopicsPerUmbrella: 5 }),
  ]);

  const umbrellaCount = graph.nodes.filter((n) => n.type === "umbrella").length;
  const subtopicCount = graph.nodes.filter((n) => n.type === "subtopic").length;

  return (
    <>
      <Nav active="map" />
      <main className="max-w-7xl mx-auto px-6 py-4 space-y-3">
        <header className="flex items-baseline justify-between">
          <h1 className="text-xl font-semibold text-zinc-100">
            Mind map
            <span className="text-zinc-500 text-sm font-normal ml-3">
              {detail
                ? `top ${umbrellaCount} topics × ${subtopicCount} subtopics`
                : `${umbrellaCount} topics`}
            </span>
          </h1>
          <div className="flex items-center gap-1 text-xs">
            <ViewToggle href="/topics/map" label="Topics only" active={!detail} />
            <ViewToggle href="/topics/map?detail=1" label="With subtopics" active={detail} />
          </div>
        </header>

        {!run ? (
          <div className="border border-zinc-800 rounded-md p-12 text-center text-sm text-zinc-500">
            No active topic run yet. Run the clusterer to populate.
          </div>
        ) : umbrellaCount === 0 ? (
          <div className="border border-zinc-800 rounded-md p-12 text-center text-sm text-zinc-500">
            No topics found in run #{run.id}.
          </div>
        ) : (
          <>
            <MindMap payload={graph} />
            <Legend detail={detail} />
            <div className="text-[10px] text-zinc-600 text-right">
              run #{run.id} · {fmtNum(run.item_count)} items considered ·{" "}
              {detail ? "click subtopic to filter topic detail" : "click topic to drill in"}
            </div>
          </>
        )}
      </main>
    </>
  );
}

function ViewToggle({
  href,
  label,
  active,
}: {
  href: string;
  label: string;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      className={
        active
          ? "px-3 py-1 rounded-full bg-zinc-200 text-zinc-900"
          : "px-3 py-1 rounded-full text-zinc-400 hover:text-zinc-200"
      }
    >
      {label}
    </Link>
  );
}

function Legend({ detail }: { detail: boolean }) {
  return (
    <div className="flex items-center gap-4 text-[10px] text-zinc-500 flex-wrap">
      <span className="uppercase tracking-wider">Stages:</span>
      <Dot color="#f59e0b" label="emerging" />
      <Dot color="#3b82f6" label="building" />
      <Dot color="#ef4444" label="peaked" />
      <Dot color="#52525b" label="fading" />
      {detail && (
        <>
          <span className="uppercase tracking-wider ml-4">Subtopic types:</span>
          <Dot color="#3b82f6" label="product" />
          <Dot color="#a855f7" label="company" />
          <Dot color="#10b981" label="concept" />
          <Dot color="#71717a" label="person" />
        </>
      )}
    </div>
  );
}

function Dot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="inline-block w-2 h-2 rounded-full"
        style={{ backgroundColor: color }}
      />
      <span>{label}</span>
    </span>
  );
}
