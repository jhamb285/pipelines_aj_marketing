"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { forceCollide, forceX, forceY } from "d3-force";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  GraphItemNode,
  GraphLink,
  GraphResponse,
  GraphSubtopicNode,
  GraphTopicNode,
} from "../../api/map/route";

// react-force-graph-2d touches `window` at import — load on client only.
const ForceGraph2D = dynamic(
  () => import("react-force-graph-2d").then((m) => m.default),
  { ssr: false },
);

type SimNode = (GraphTopicNode | GraphSubtopicNode | GraphItemNode) & {
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
};

type SimLink = Omit<GraphLink, "source" | "target"> & {
  source: string | SimNode;
  target: string | SimNode;
};

const STAGE_COLOR: Record<string, string> = {
  emerging: "#f59e0b",
  building: "#3b82f6",
  peaked: "#ef4444",
  fading: "#52525b",
};

const ENTITY_COLOR: Record<string, string> = {
  product: "#3b82f6",
  company: "#a855f7",
  concept: "#10b981",
  person: "#71717a",
};

const SOURCE_COLOR: Record<string, string> = {
  hn: "#fb923c",
  rss: "#a3a3a3",
  github: "#e5e7eb",
  youtube: "#ef4444",
  reddit: "#fb7185",
  product_hunt: "#f87171",
  google_trends: "#3b82f6",
  linkedin: "#60a5fa",
  x_kols: "#a78bfa",
  x_trends: "#a78bfa",
  instagram: "#ec4899",
};

function endpointId(end: string | SimNode): string {
  return typeof end === "string" ? end : end.id;
}

function monogram(label: string): string {
  const words = label.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}

type Filters = { topics: boolean; subtopics: boolean; items: boolean };
const DEFAULT_FILTERS: Filters = { topics: true, subtopics: true, items: true };
const FILTER_KEY = "trend-map-filters";

function loadFilters(): Filters {
  if (typeof localStorage === "undefined") return DEFAULT_FILTERS;
  try {
    const raw = localStorage.getItem(FILTER_KEY);
    if (!raw) return DEFAULT_FILTERS;
    const p = JSON.parse(raw);
    return {
      topics: p.topics !== false,
      subtopics: p.subtopics !== false,
      items: p.items !== false,
    };
  } catch {
    return DEFAULT_FILTERS;
  }
}

function saveFilters(f: Filters) {
  try {
    localStorage.setItem(FILTER_KEY, JSON.stringify(f));
  } catch {
    /* ignore */
  }
}

export function MapView() {
  const router = useRouter();
  const [data, setData] = useState<GraphResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const hoverIdRef = useRef<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const graphRef = useRef<unknown>(null);
  const [hasFit, setHasFit] = useState(false);
  const [tooltip, setTooltip] = useState<{ x: number; y: number; node: SimNode } | null>(null);

  useEffect(() => setFilters(loadFilters()), []);
  useEffect(() => {
    saveFilters(filters);
    setHasFit(false);
  }, [filters]);

  const graphKey = `${filters.topics}-${filters.subtopics}-${filters.items}`;

  // Fetch graph
  useEffect(() => {
    let cancelled = false;
    fetch("/api/map", { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: GraphResponse) => {
        if (cancelled) return;
        setData(d);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  // Resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let raf: number;
    const ro = new ResizeObserver((entries) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        for (const e of entries) {
          const { width, height } = e.contentRect;
          setSize((p) => {
            const w = Math.max(300, Math.round(width));
            const h = Math.max(300, Math.round(height));
            return p.width === w && p.height === h ? p : { width: w, height: h };
          });
        }
      });
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  // Filter + deep-copy node objects so d3-force can't carry positions over.
  const filteredData = useMemo<{ nodes: SimNode[]; links: SimLink[] }>(() => {
    if (!data) return { nodes: [], links: [] };
    const kept = new Set<string>();
    for (const n of data.nodes) {
      if (n.kind === "topic" && filters.topics) kept.add(n.id);
      else if (n.kind === "subtopic" && filters.subtopics) kept.add(n.id);
      else if (n.kind === "item" && filters.items) kept.add(n.id);
    }
    const nodes = data.nodes
      .filter((n) => kept.has(n.id))
      .map((n) => {
        const { x, y, vx, vy, ...rest } = n as SimNode;
        void x; void y; void vx; void vy;
        return { ...rest } as SimNode;
      });
    const links = data.links
      .filter(
        (l) => kept.has(l.source as string) && kept.has(l.target as string),
      )
      .map((l) => ({ source: l.source, target: l.target, kind: l.kind })) as SimLink[];
    return { nodes, links };
  }, [data, filters]);

  // Hover adjacency
  const adjacency = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of filteredData.links) {
      const s = endpointId(l.source);
      const t = endpointId(l.target);
      if (!m.has(s)) m.set(s, new Set());
      if (!m.has(t)) m.set(t, new Set());
      m.get(s)!.add(t);
      m.get(t)!.add(s);
    }
    return m;
  }, [filteredData]);
  const adjacencyRef = useRef(adjacency);
  adjacencyRef.current = adjacency;

  const nodeColorState = useCallback(
    (nodeId: string): "colored" | "grey" | "normal" => {
      const hov = hoverIdRef.current;
      if (!hov) return "normal";
      if (nodeId === hov || adjacencyRef.current.get(hov)?.has(nodeId)) return "colored";
      return "grey";
    },
    [],
  );

  const nodeSize = useCallback((node: SimNode): number => {
    if (node.kind === "topic") {
      return 6 + Math.sqrt((node as GraphTopicNode).item_count) * 1.8;
    }
    if (node.kind === "subtopic") {
      return 5 + Math.sqrt((node as GraphSubtopicNode).item_count) * 2.2;
    }
    // Curated reels render larger so they're scannable in the firehose.
    if ((node as GraphItemNode).curated) return 6;
    return 2.4;
  }, []);

  const drawTopic = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      node: GraphTopicNode & { x: number; y: number },
      r: number,
      isGrey: boolean,
      globalScale: number,
    ) => {
      const color = isGrey ? "#3a3a3a" : STAGE_COLOR[node.stage] ?? STAGE_COLOR.emerging;
      // Halo
      ctx.beginPath();
      ctx.arc(node.x, node.y, r + 3, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      const baseAlpha = ctx.globalAlpha;
      ctx.globalAlpha = baseAlpha * 0.18;
      ctx.fill();
      ctx.globalAlpha = baseAlpha;
      // Core
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#0a0a0a";
      ctx.stroke();
      // Label
      const fontSize = Math.max(11, Math.min(14, 12 / Math.max(0.55, globalScale)));
      ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const ty = node.y + r + 5;
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#0a0a0a";
      ctx.strokeText(node.label, node.x, ty);
      ctx.fillStyle = "#e4e4e7";
      ctx.fillText(node.label, node.x, ty);
    },
    [],
  );

  const drawSubtopic = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      node: GraphSubtopicNode & { x: number; y: number },
      r: number,
      isGrey: boolean,
      globalScale: number,
    ) => {
      const color = isGrey ? "#3a3a3a" : ENTITY_COLOR[node.entity_type] ?? ENTITY_COLOR.concept;
      // Background chip
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = "#0a0a0a";
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = color;
      ctx.stroke();
      // Monogram
      ctx.fillStyle = color;
      ctx.font = `700 ${Math.max(8, r * 0.85)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(monogram(node.label), node.x, node.y + 0.5);
      // Label below at higher zoom or hover
      if (globalScale > 1.1 || hoverIdRef.current === node.id) {
        const fontSize = Math.max(9, 10 / Math.max(0.7, globalScale));
        ctx.font = `500 ${fontSize}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#0a0a0a";
        ctx.strokeText(node.label, node.x, node.y + r + 4);
        ctx.fillStyle = "#a1a1aa";
        ctx.fillText(node.label, node.x, node.y + r + 4);
      }
    },
    [],
  );

  const drawItem = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      node: GraphItemNode & { x: number; y: number },
      r: number,
      isGrey: boolean,
      globalScale: number,
    ) => {
      const color = isGrey ? "#3a3a3a" : SOURCE_COLOR[node.source_slug] ?? "#a3a3a3";
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
      // Curated reels: gold ring + star glyph in center
      if (node.curated && !isGrey) {
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = "#fbbf24";
        ctx.stroke();
        // Star glyph
        const starSize = Math.max(6, r * 0.9);
        ctx.fillStyle = "#fbbf24";
        ctx.font = `700 ${starSize}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("★", node.x, node.y + 0.5);
      }
      if (hoverIdRef.current === node.id && globalScale > 0.5) {
        const fontSize = Math.max(9, 10 / Math.max(0.7, globalScale));
        ctx.font = `500 ${fontSize}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#0a0a0a";
        ctx.strokeText(node.label, node.x, node.y + r + 3);
        ctx.fillStyle = node.curated ? "#fbbf24" : "#a1a1aa";
        ctx.fillText(node.label, node.x, node.y + r + 3);
      }
    },
    [],
  );

  const paintNode = useCallback(
    (nodeAny: unknown, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const node = nodeAny as SimNode;
      if (node.x === undefined || node.y === undefined) return;
      const colorState = nodeColorState(node.id);
      const isGrey = colorState === "grey";
      ctx.globalAlpha = isGrey ? 0.4 : 1;
      const r = nodeSize(node);
      if (node.kind === "topic") drawTopic(ctx, node as never, r, isGrey, globalScale);
      else if (node.kind === "subtopic") drawSubtopic(ctx, node as never, r, isGrey, globalScale);
      else drawItem(ctx, node as never, r, isGrey, globalScale);
      ctx.globalAlpha = 1;
    },
    [nodeColorState, nodeSize, drawTopic, drawSubtopic, drawItem],
  );

  const linkColor = useCallback((linkAny: unknown): string => {
    const hov = hoverIdRef.current;
    const link = linkAny as SimLink;
    const s = endpointId(link.source);
    const t = endpointId(link.target);
    if (hov && (s === hov || t === hov)) return "#a3a3a3";
    return "#27272a";
  }, []);

  const linkWidth = useCallback((linkAny: unknown): number => {
    const hov = hoverIdRef.current;
    const link = linkAny as SimLink;
    const s = endpointId(link.source);
    const t = endpointId(link.target);
    return hov && (s === hov || t === hov) ? 1.5 : 0.5;
  }, []);

  const handleNodeClick = useCallback(
    (nodeAny: unknown) => {
      const node = nodeAny as SimNode;
      if (node.kind === "topic") {
        router.push(`/topics/${(node as GraphTopicNode).slug}`);
      } else if (node.kind === "subtopic") {
        const s = node as GraphSubtopicNode;
        router.push(`/topics/${s.topic_slug}?subtopic=${encodeURIComponent(s.entity_value)}`);
      } else if (node.kind === "item") {
        router.push(`/items/${(node as GraphItemNode).raw_item_id}`);
      }
    },
    [router],
  );

  const handleNodeHover = useCallback((nodeAny: unknown) => {
    const node = nodeAny as SimNode | null;
    hoverIdRef.current = node?.id ?? null;
    setHoverId(node?.id ?? null);
    if (typeof document !== "undefined") {
      document.body.style.cursor = node ? "pointer" : "default";
    }
    if (!node) {
      setTooltip(null);
      return;
    }
    const g = graphRef.current as
      | { graph2ScreenCoords?: (x: number, y: number) => { x: number; y: number } }
      | null;
    if (g?.graph2ScreenCoords && node.x !== undefined && node.y !== undefined) {
      const sc = g.graph2ScreenCoords(node.x, node.y);
      setTooltip({ x: sc.x, y: sc.y, node });
    }
  }, []);

  // Apply force tuning. Items get pulled into a circular ring around their parent topic.
  useEffect(() => {
    if (!graphRef.current || filteredData.nodes.length === 0) return;
    const g = graphRef.current as {
      d3Force: (name: string, force?: unknown) => unknown;
      d3ReheatSimulation?: () => void;
    };
    try {
      const charge = g.d3Force("charge") as
        | { strength: (n: number) => unknown; theta: (n: number) => unknown }
        | undefined;
      charge?.strength(-55);
      charge?.theta(0.9);

      const link = g.d3Force("link") as
        | {
            distance: (fn: (l: SimLink) => number) => unknown;
            strength: (fn: (l: SimLink) => number) => unknown;
          }
        | undefined;
      link?.distance((l) => {
        if (l.kind === "topic-item" || l.kind === "sub-item") return 18;
        if (l.kind === "topic-sub") return 55;
        return 70;
      });
      link?.strength((l) => (l.kind === "topic-item" ? 0.9 : 0.25));

      const center = g.d3Force("center") as { strength: (n: number) => unknown } | undefined;
      center?.strength(0.2);

      // Degree-based centering (isolated topics drift inward more)
      const degree = new Map<string, number>();
      for (const l of filteredData.links) {
        const s = endpointId(l.source);
        const t = endpointId(l.target);
        degree.set(s, (degree.get(s) ?? 0) + 1);
        degree.set(t, (degree.get(t) ?? 0) + 1);
      }
      const centerStrength = (n: SimNode): number => {
        const d = degree.get(n.id) ?? 1;
        return Math.max(0.05, 0.28 - d * 0.008);
      };

      g.d3Force("collide", forceCollide<SimNode>((n) => nodeSize(n) + 2));
      g.d3Force("x", forceX<SimNode>(0).strength(centerStrength));
      g.d3Force("y", forceY<SimNode>(0).strength(centerStrength));

      // Custom force: arrange items in a clean circle around their parent topic.
      const topicMap = new Map<number, SimNode>();
      const itemGroups = new Map<number, SimNode[]>();
      for (const n of filteredData.nodes) {
        if (n.kind === "topic") {
          const tid = parseInt(n.id.slice(2), 10);
          topicMap.set(tid, n);
        }
      }
      for (const n of filteredData.nodes) {
        if (n.kind === "item") {
          const tid = (n as GraphItemNode).topic_id;
          if (!itemGroups.has(tid)) itemGroups.set(tid, []);
          itemGroups.get(tid)!.push(n);
        }
      }

      const itemRingForce = () => {
        for (const [tid, items] of itemGroups) {
          const parent = topicMap.get(tid);
          if (!parent || parent.x === undefined || parent.y === undefined) continue;
          const N = items.length;
          const radius = Math.max(22, Math.sqrt(N) * 9);
          for (let i = 0; i < N; i++) {
            const angle = (2 * Math.PI * i) / N - Math.PI / 2;
            const tx = parent.x + radius * Math.cos(angle);
            const ty = parent.y + radius * Math.sin(angle);
            const it = items[i]!;
            if (it.x === undefined) it.x = tx;
            if (it.y === undefined) it.y = ty;
            it.vx = (it.vx ?? 0) + (tx - it.x) * 0.12;
            it.vy = (it.vy ?? 0) + (ty - it.y) * 0.12;
          }
        }
      };
      g.d3Force("itemRing", itemRingForce as never);

      g.d3ReheatSimulation?.();
    } catch {
      /* not ready yet */
    }
  }, [filteredData, nodeSize]);

  // First-fit zoom
  useEffect(() => {
    if (hasFit || filteredData.nodes.length === 0) return;
    const g = graphRef.current as { zoomToFit?: (ms?: number, padding?: number) => void } | null;
    const t = setTimeout(() => {
      g?.zoomToFit?.(600, 60);
      setHasFit(true);
    }, 1200);
    return () => clearTimeout(t);
  }, [filteredData, hasFit]);

  return (
    <div className="relative h-[calc(100vh-7rem)] w-full" ref={containerRef}>
      {error && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-md border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-zinc-400">
          Failed to load map: {error}
        </div>
      )}

      {!error && size.width > 0 && (
        <ForceGraph2D
          key={graphKey}
          ref={graphRef as never}
          graphData={filteredData as never}
          width={size.width}
          height={size.height}
          backgroundColor="rgba(0,0,0,0)"
          nodeId="id"
          nodeRelSize={2}
          nodeCanvasObject={paintNode as never}
          nodePointerAreaPaint={(nodeAny: unknown, color: string, ctx: CanvasRenderingContext2D) => {
            const node = nodeAny as SimNode;
            if (node.x === undefined || node.y === undefined) return;
            const r = nodeSize(node);
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(node.x, node.y, r + 2, 0, 2 * Math.PI);
            ctx.fill();
          }}
          linkColor={linkColor as never}
          linkWidth={linkWidth as never}
          onNodeHover={handleNodeHover as never}
          onNodeClick={handleNodeClick as never}
          cooldownTicks={300}
          enableNodeDrag
          minZoom={0.15}
          maxZoom={8}
          warmupTicks={80}
        />
      )}

      {/* Filter pills (top-right) */}
      <div
        className="absolute right-3 top-3 flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950/80 p-1 backdrop-blur-md"
      >
        {(
          [
            { key: "topics" as const, label: "Topics", color: "#3b82f6" },
            { key: "subtopics" as const, label: "Subtopics", color: "#10b981" },
            { key: "items" as const, label: "Items", color: "#a3a3a3" },
          ]
        ).map(({ key, label, color }) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilters((f) => ({ ...f, [key]: !f[key] }))}
            aria-pressed={filters[key]}
            className={
              "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors " +
              (filters[key] ? "bg-zinc-900 text-zinc-100" : "text-zinc-500 hover:text-zinc-300")
            }
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ background: filters[key] ? color : "#3f3f46" }}
            />
            {label}
          </button>
        ))}
      </div>

      {/* Header counts (top-left) */}
      {data && data.meta.run_id !== null && (
        <div className="absolute left-3 top-3 flex items-baseline gap-3 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-1.5 text-[11px] text-zinc-400 backdrop-blur-md">
          <span>
            <span className="font-semibold text-zinc-200 tabular-nums">{data.meta.topic_count}</span>{" "}
            topics
          </span>
          <span className="text-zinc-700">·</span>
          <span>
            <span className="font-semibold text-zinc-200 tabular-nums">{data.meta.subtopic_count}</span>{" "}
            subtopics
          </span>
          <span className="text-zinc-700">·</span>
          <span>
            <span className="font-semibold text-zinc-200 tabular-nums">{data.meta.item_count}</span>{" "}
            items
          </span>
        </div>
      )}

      {/* Hover tooltip */}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-30 max-w-[280px] rounded-xl border border-zinc-800 bg-zinc-950/95 px-3 py-2 text-[12px] text-zinc-200 shadow-lg backdrop-blur-md"
          style={{ left: tooltip.x + 18, top: tooltip.y + 18 }}
        >
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            {tooltip.node.kind}
            {tooltip.node.kind === "topic" && ` · ${(tooltip.node as GraphTopicNode).stage}`}
            {tooltip.node.kind === "subtopic" && ` · ${(tooltip.node as GraphSubtopicNode).entity_type}`}
            {tooltip.node.kind === "item" && (
              <>
                {(tooltip.node as GraphItemNode).curated && (
                  <span className="text-amber-300"> · ★ curated</span>
                )}
                {` · ${(tooltip.node as GraphItemNode).source_slug}`}
              </>
            )}
          </p>
          <p className="mt-0.5 text-[13px] font-semibold leading-tight text-zinc-100">
            {tooltip.node.label}
          </p>
          {tooltip.node.kind === "topic" && (
            <p className="mt-1 text-[11px] text-zinc-400">
              {(tooltip.node as GraphTopicNode).item_count} items ·{" "}
              {(tooltip.node as GraphTopicNode).source_spread} sources
            </p>
          )}
          {tooltip.node.kind === "subtopic" && (
            <p className="mt-1 text-[11px] text-zinc-400">
              {(tooltip.node as GraphSubtopicNode).item_count} items mentioning this
            </p>
          )}
          {tooltip.node.kind === "item" && (tooltip.node as GraphItemNode).engagement > 0 && (
            <p className="mt-1 text-[11px] text-zinc-400">
              engagement: {(tooltip.node as GraphItemNode).engagement.toLocaleString()}
            </p>
          )}
        </div>
      )}

      {/* Legend (bottom-left) */}
      <div className="absolute bottom-3 left-3 flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-1.5 text-[10px] text-zinc-500 backdrop-blur-md">
        <span className="uppercase tracking-wider">Stages:</span>
        <Dot color="#f59e0b" label="emerging" />
        <Dot color="#3b82f6" label="building" />
        <Dot color="#ef4444" label="peaked" />
        <span className="text-zinc-700 mx-1">·</span>
        <span className="text-amber-300">★ curated reel</span>
      </div>
    </div>
  );
}

function Dot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />
      <span>{label}</span>
    </span>
  );
}
