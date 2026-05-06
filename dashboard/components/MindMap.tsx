"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  type Edge,
  type Node,
  type NodeProps,
} from "reactflow";
import "reactflow/dist/style.css";
import type { GraphNode } from "../lib/queries";

// Stage colors mirror the topic-card pills.
const STAGE_FILL: Record<string, string> = {
  emerging: "#f59e0b",
  building: "#3b82f6",
  peaked: "#ef4444",
  fading: "#52525b",
};

const ENTITY_FILL: Record<string, string> = {
  product: "#3b82f6",
  company: "#a855f7",
  concept: "#10b981",
  person: "#71717a",
};

type GraphPayload = {
  nodes: GraphNode[];
  edges: { id: string; source: string; target: string }[];
};

// Custom rendering for the three node types.
function CenterNode({ data }: NodeProps<{ label: string }>) {
  return (
    <div className="px-3 py-2 text-xs uppercase tracking-wider rounded-full border border-zinc-600 bg-zinc-900 text-zinc-300 font-medium">
      {data.label}
    </div>
  );
}

function UmbrellaNode({
  data,
}: NodeProps<{
  label: string;
  stage: string;
  item_count: number;
}>) {
  const fill = STAGE_FILL[data.stage] ?? STAGE_FILL.emerging;
  // Diameter scales by log of item_count, bounded.
  const size = Math.max(56, Math.min(140, 32 + Math.log(data.item_count + 1) * 16));
  return (
    <div
      className="rounded-full flex items-center justify-center text-center text-zinc-900 font-medium leading-tight cursor-pointer hover:brightness-110 shadow-md"
      style={{
        width: size,
        height: size,
        backgroundColor: fill,
        fontSize: size < 70 ? 9 : size < 100 ? 11 : 12,
        padding: 6,
      }}
      title={`${data.label} — ${data.item_count} items · ${data.stage}`}
    >
      {data.label}
    </div>
  );
}

function SubtopicNode({
  data,
}: NodeProps<{
  label: string;
  entity_type: string;
  item_count: number;
}>) {
  const fill = ENTITY_FILL[data.entity_type] ?? ENTITY_FILL.concept;
  return (
    <div
      className="px-2 py-1 rounded-full border text-zinc-100 text-xs whitespace-nowrap cursor-pointer hover:brightness-125"
      style={{
        backgroundColor: `${fill}33`,
        borderColor: fill,
      }}
      title={`${data.entity_type} · ${data.item_count} items`}
    >
      {data.label}
    </div>
  );
}

const NODE_TYPES = {
  center: CenterNode,
  umbrella: UmbrellaNode,
  subtopic: SubtopicNode,
};

// Layout: radial. Center at (0,0). Umbrellas evenly distributed around a circle
// of radius R1. Subtopics fan out from each umbrella around its position at
// radius R2, occupying the angle slice between this umbrella and the next.
function layoutNodes(payload: GraphPayload): Node[] {
  const { nodes, edges } = payload;
  const positioned: Node[] = [];

  const center = nodes.find((n) => n.type === "center")!;
  const umbrellas = nodes.filter((n) => n.type === "umbrella");
  const subtopics = nodes.filter((n) => n.type === "subtopic");

  // Subtopic membership per umbrella.
  const subsByUmbrella = new Map<string, GraphNode[]>();
  for (const e of edges) {
    if (e.source.startsWith("t") && e.target.startsWith("s")) {
      const sub = subtopics.find((s) => s.id === e.target);
      if (!sub) continue;
      if (!subsByUmbrella.has(e.source)) subsByUmbrella.set(e.source, []);
      subsByUmbrella.get(e.source)!.push(sub);
    }
  }

  positioned.push({
    id: center.id,
    type: "center",
    position: { x: 0, y: 0 },
    data: { label: center.label },
    draggable: true,
  });

  const N = umbrellas.length;
  const hasSubs = subtopics.length > 0;
  const R1 = hasSubs ? 360 : 320;
  const R2 = 140;

  umbrellas.forEach((u, i) => {
    const angle = (2 * Math.PI * i) / Math.max(N, 1) - Math.PI / 2;
    const ux = Math.cos(angle) * R1;
    const uy = Math.sin(angle) * R1;
    positioned.push({
      id: u.id,
      type: "umbrella",
      position: { x: ux, y: uy },
      data: {
        label: u.label,
        stage: u.data.stage ?? "emerging",
        item_count: u.data.item_count ?? 0,
      },
      draggable: true,
    });

    const subs = subsByUmbrella.get(u.id) ?? [];
    if (subs.length === 0) return;

    // Spread subtopics in a small fan opening outward from the umbrella.
    const fanSpread = Math.PI / 2.5;  // ~72°
    const fanCenter = angle;
    const sliceStart = fanCenter - fanSpread / 2;
    subs.forEach((s, j) => {
      const t = subs.length === 1 ? 0.5 : j / (subs.length - 1);
      const subAngle = sliceStart + t * fanSpread;
      const sx = ux + Math.cos(subAngle) * R2;
      const sy = uy + Math.sin(subAngle) * R2;
      positioned.push({
        id: s.id,
        type: "subtopic",
        position: { x: sx, y: sy },
        data: {
          label: s.label,
          entity_type: s.data.entity_type ?? "concept",
          item_count: s.data.item_count ?? 0,
        },
        draggable: true,
      });
    });
  });

  return positioned;
}

export function MindMap({ payload }: { payload: GraphPayload }) {
  const router = useRouter();
  const nodes = useMemo(() => layoutNodes(payload), [payload]);
  const edges = useMemo<Edge[]>(
    () =>
      payload.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        style: { stroke: "#52525b", strokeWidth: 1 },
      })),
    [payload],
  );

  const slugById = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of payload.nodes) {
      if (n.type === "umbrella" && n.data.slug) m.set(n.id, n.data.slug);
    }
    return m;
  }, [payload]);

  const onNodeClick = useCallback(
    (_e: unknown, node: Node) => {
      if (node.type === "umbrella") {
        const slug = slugById.get(node.id);
        if (slug) router.push(`/topics/${slug}`);
      } else if (node.type === "subtopic") {
        const orig = payload.nodes.find((n) => n.id === node.id);
        if (orig?.data.parent_topic_slug && orig?.data.entity_value) {
          router.push(
            `/topics/${orig.data.parent_topic_slug}?subtopic=${encodeURIComponent(orig.data.entity_value)}`,
          );
        }
      }
    },
    [router, slugById, payload],
  );

  return (
    <div style={{ width: "100%", height: "calc(100vh - 7rem)" }} className="border border-zinc-800 rounded-md overflow-hidden bg-zinc-950/40">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodeClick={onNodeClick}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        minZoom={0.2}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#27272a" gap={24} />
        <Controls showInteractive={false} />
        <MiniMap
          maskColor="rgba(0,0,0,0.6)"
          style={{ backgroundColor: "#09090b" }}
          nodeColor={(n: Node) => {
            if (n.type === "umbrella") {
              const stage = (n.data as { stage?: string }).stage ?? "emerging";
              return STAGE_FILL[stage] ?? STAGE_FILL.emerging;
            }
            if (n.type === "subtopic") {
              const et = (n.data as { entity_type?: string }).entity_type ?? "concept";
              return ENTITY_FILL[et] ?? ENTITY_FILL.concept;
            }
            return "#71717a";
          }}
        />
      </ReactFlow>
    </div>
  );
}
