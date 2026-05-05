// Gemini extractor — entities + relevance flags via structured-output JSON.
// Model: gemini-2.5-flash. Single call returns 4 entity arrays + 2 booleans + reasoning.

import { GoogleGenAI, Type } from "@google/genai";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { env } from "./env";

let client: GoogleGenAI | undefined;

function getClient(): GoogleGenAI {
  if (!client) {
    client = new GoogleGenAI({ apiKey: env().GEMINI_API_KEY });
  }
  return client;
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROMPT_PATH = join(__dirname, "../../prompts/extract-entities.md");

let cachedPrompt: string | undefined;
function getPrompt(): string {
  if (!cachedPrompt) cachedPrompt = readFileSync(PROMPT_PATH, "utf-8");
  return cachedPrompt;
}

export type ExtractedEntities = {
  people: string[];
  companies: string[];
  products: string[];
  concepts: string[];
  isRelevant: boolean;
  isLeadSignal: boolean;
  reasoning: string;
};

const EMPTY: ExtractedEntities = {
  people: [],
  companies: [],
  products: [],
  concepts: [],
  isRelevant: false,
  isLeadSignal: false,
  reasoning: "",
};

const ENTITIES_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    people: { type: Type.ARRAY, items: { type: Type.STRING } },
    companies: { type: Type.ARRAY, items: { type: Type.STRING } },
    products: { type: Type.ARRAY, items: { type: Type.STRING } },
    concepts: { type: Type.ARRAY, items: { type: Type.STRING } },
    is_relevant: { type: Type.BOOLEAN },
    is_lead_signal: { type: Type.BOOLEAN },
    reasoning: { type: Type.STRING },
  },
  required: [
    "people",
    "companies",
    "products",
    "concepts",
    "is_relevant",
    "is_lead_signal",
    "reasoning",
  ],
  propertyOrdering: [
    "people",
    "companies",
    "products",
    "concepts",
    "is_relevant",
    "is_lead_signal",
    "reasoning",
  ],
};

const MODEL = "gemini-2.5-flash";

// Pricing for gemini-2.5-flash (Apr 2026, USD per 1M tokens)
const PRICE_INPUT_PER_1M = 0.075;
const PRICE_OUTPUT_PER_1M = 0.3;

export async function extractEntities(text: string): Promise<{
  entities: ExtractedEntities;
  usdCost: number;
}> {
  if (!text.trim()) return { entities: EMPTY, usdCost: 0 };

  const resp = await getClient().models.generateContent({
    model: MODEL,
    contents: text.slice(0, 12000),
    config: {
      systemInstruction: getPrompt(),
      responseMimeType: "application/json",
      responseSchema: ENTITIES_SCHEMA,
      temperature: 0.2,
    },
  });

  const inputTokens = resp.usageMetadata?.promptTokenCount ?? 0;
  const outputTokens = resp.usageMetadata?.candidatesTokenCount ?? 0;
  const usdCost =
    (inputTokens / 1_000_000) * PRICE_INPUT_PER_1M +
    (outputTokens / 1_000_000) * PRICE_OUTPUT_PER_1M;

  const raw = resp.text ?? "";
  const entities = parseEntities(raw);
  return { entities, usdCost };
}

function parseEntities(raw: string): ExtractedEntities {
  if (!raw) return EMPTY;
  try {
    const parsed = JSON.parse(raw);
    return {
      people: arr(parsed.people),
      companies: arr(parsed.companies),
      products: arr(parsed.products),
      concepts: arr(parsed.concepts),
      isRelevant: typeof parsed.is_relevant === "boolean" ? parsed.is_relevant : false,
      isLeadSignal: typeof parsed.is_lead_signal === "boolean" ? parsed.is_lead_signal : false,
      reasoning: typeof parsed.reasoning === "string" ? parsed.reasoning.slice(0, 500) : "",
    };
  } catch {
    return EMPTY;
  }
}

function arr(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
}
