// Gemini embedding — `gemini-embedding-001` at 3072 dims (matryoshka).
// Same dim as OpenAI text-embedding-3-large so the schema doesn't change.

import { GoogleGenAI } from "@google/genai";
import { env } from "./env";

let client: GoogleGenAI | undefined;

function getClient(): GoogleGenAI {
  if (!client) {
    client = new GoogleGenAI({ apiKey: env().GEMINI_API_KEY });
  }
  return client;
}

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIM = 3072;

// Pricing for gemini-embedding-001 (Apr 2026, USD per 1M input tokens)
const PRICE_PER_1M_TOKENS = 0.15;

export async function embed(text: string): Promise<{
  embedding: number[];
  model: string;
  usdCost: number;
}> {
  if (!text.trim()) {
    return {
      embedding: new Array(EMBEDDING_DIM).fill(0),
      model: EMBEDDING_MODEL,
      usdCost: 0,
    };
  }

  const resp = await getClient().models.embedContent({
    model: EMBEDDING_MODEL,
    contents: text.slice(0, 32000),
    config: {
      outputDimensionality: EMBEDDING_DIM,
      taskType: "SEMANTIC_SIMILARITY",
    },
  });

  const embedding = resp.embeddings?.[0]?.values ?? [];
  // Token count not always returned by embedContent — estimate from input length
  const estTokens = Math.ceil(text.length / 4);
  const usdCost = (estTokens / 1_000_000) * PRICE_PER_1M_TOKENS;

  return { embedding, model: EMBEDDING_MODEL, usdCost };
}
