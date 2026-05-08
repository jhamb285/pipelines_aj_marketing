// Pure mappers from the reels-kg SQLite schema to the marketing pipeline's
// raw_items + extracted_entities shape. No I/O — these functions only
// transform data the scraper already pulled.

import { contentHash } from "./hash";

// Entity types reels-kg uses that are now in marketing.marketing_entity_type
// (after migration 0006). If reels-kg adds a type we haven't enum'd, we drop
// the entity rather than crash.
const VALID_ENTITY_TYPES = new Set<string>([
  "person",
  "product",
  "concept",
  "company", // reels-kg may not produce this, but safe to allow
  "topic",
  "location",
  "technique",
  "aesthetic",
  "object",
  "music_genre",
  "text_overlay",
  "hook_pattern",
  "cta_type",
  "pacing_style",
  "narrative_arc",
  "audience_segment",
  "content_format",
  "engagement_signal",
]);

export type ReelRow = {
  id: number;
  url: string;
  shortcode: string;
  display_name: string | null;
  local_path: string | null;
  duration_seconds: number | null;
  categorization: string; // JSON
  analysis_json: string; // JSON
  content_hash: string;
  status: string;
  post_type: string;
  image_count: number;
  hook_text: string | null;
  created_at: string;
  analyzed_at: string | null;
  indexed_at: string | null;
};

export type ReelEntityRow = {
  id: number;
  name: string;
  entity_type: string;
  properties: string; // JSON
  mention_count: number;
  // From the JOIN on reel_edges (where source=reel, target=entity)
  edge_weight: number;
  edge_context: string | null;
};

export type MappedReel = {
  externalId: string;
  externalUrl: string;
  contentHash: string;
  title: string;
  body: string;
  authorHandle: string | null;
  publishedAt: Date | null;
  metrics: Record<string, unknown>;
  payload: Record<string, unknown>;
  imageUrls: string[] | null;
};

export type MappedEntity = {
  entityType: string;
  entityValue: string;
  confidence: number;
};

/**
 * Map a reels-kg reel row to the marketing pipeline's RawItemInput shape.
 * Body concatenates all analysis_json.sections[*].text so entity extraction
 * downstream has the full content-DNA available (we skip Gemini here since
 * reels-kg already analyzed each reel — we set is_relevant=true on insert).
 */
export function mapReelToRawItem(reel: ReelRow): MappedReel {
  const categorization = parseJson<Record<string, unknown>>(reel.categorization, {});
  const analysis = parseJson<{
    sections?: Record<string, { text?: string; tokens?: number; seconds?: number }>;
    total_tokens?: number;
    total_seconds?: number;
  }>(reel.analysis_json, {});

  // Title preference: explicit display_name → content_category from
  // categorization → fallback to shortcode.
  const title =
    reel.display_name?.trim() ||
    asString(categorization["content_category"]) ||
    reel.shortcode;

  // Body: concatenate every analysis section's text. This is what the topic
  // clusterer + entity extractor downstream consume (we won't re-process,
  // but it's still the user-visible body).
  const sectionTexts = Object.entries(analysis.sections ?? {})
    .map(([key, sec]) => {
      const text = (sec?.text ?? "").trim();
      return text ? `## ${key}\n${text}` : null;
    })
    .filter((t): t is string => t !== null);
  const body = sectionTexts.join("\n\n").trim();

  // Use reels-kg's content_hash if available, else derive.
  const ch = reel.content_hash || contentHash(`${title}\n${body}`);

  // PublishedAt = first available timestamp.
  const publishedAt = parseTimestamp(
    reel.indexed_at ?? reel.analyzed_at ?? reel.created_at,
  );

  // Metrics carries the rich content-DNA fields. The dashboard reads these
  // to render hook text, ratings, format info on the row.
  const metrics: Record<string, unknown> = {
    hook_text: reel.hook_text ?? "",
    hook_rating: asNumber(categorization["hook_rating"]) ?? null,
    hook_description: asString(categorization["hook_description"]) || null,
    post_type: reel.post_type,
    duration_seconds: reel.duration_seconds ?? null,
    image_count: reel.image_count,
    content_category: asString(categorization["content_category"]) || null,
    text_overlays: categorization["text_overlays"] ?? [],
    has_face: asBool(categorization["has_face"]),
    has_call_to_action: asBool(categorization["has_call_to_action"]),
    pacing: asString(categorization["pacing"]) || null,
    target_audience: asString(categorization["target_audience"]) || null,
    visual_quality: asNumber(categorization["visual_quality"]) ?? null,
    total_tokens: analysis.total_tokens ?? null,
    total_seconds: analysis.total_seconds ?? null,
  };

  return {
    externalId: `reel-${reel.shortcode}`,
    externalUrl:
      reel.url || `https://www.instagram.com/${reel.post_type === "post" ? "p" : "reel"}/${reel.shortcode}/`,
    contentHash: ch,
    title,
    body,
    authorHandle: reel.display_name?.trim() ?? null,
    publishedAt,
    metrics,
    payload: {
      categorization,
      analysis,
      shortcode: reel.shortcode,
      reels_kg_id: reel.id,
    },
    imageUrls: null,
  };
}

/**
 * Map a reels-kg entity row (joined with the reel_edges weight) to a
 * marketing.marketing_extracted_entities insert payload. Returns null for
 * entities whose type isn't in our enum (they get silently skipped).
 */
export function mapReelEntity(entity: ReelEntityRow): MappedEntity | null {
  if (!VALID_ENTITY_TYPES.has(entity.entity_type)) return null;
  const value = entity.name.trim();
  if (!value) return null;
  // edge_weight comes in as a 0-1 confidence from reels-kg's
  // ExtractedEntity.confidence. Clamp it to the schema's numeric(4,3) range.
  const confidence = Math.max(0, Math.min(1, entity.edge_weight ?? 1));
  return {
    entityType: entity.entity_type,
    entityValue: value,
    confidence,
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function asString(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asBool(v: unknown): boolean {
  return v === true || v === 1 || v === "1" || v === "true";
}

function parseTimestamp(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}
