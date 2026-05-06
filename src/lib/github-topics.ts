// GitHub topics that define the "universe" we snapshot daily.
// Curated against AJ's brand: AI agents, LLM tooling, automation.
//
// Lookup is `topic:<slug>` in GitHub search — slugs are singular kebab-case.
// Per-topic top-100 by stars; deduped across topics; capped at TOP_N total.
//
// To re-tune: edit the arrays below + run scraper. No migration needed.

export const TOPIC_GROUPS = {
  agents: [
    "agent",
    "agents",
    "ai-agent",
    "ai-agents",
    "autonomous-agent",
    "agentic",
    "agentic-ai",
    "multi-agent",
    "agent-framework",
    "agentic-workflow",
    "langchain",
    "langgraph",
    "llamaindex",
    "autogen",
    "crewai",
    "dspy",
    "pydantic-ai",
    "swarm",
  ],
  llm: [
    "llm",
    "llms",
    "large-language-model",
    "language-model",
    "foundation-model",
    "gpt",
    "chatgpt",
    "claude",
    "gemini",
    "llama",
    "mistral",
    "qwen",
    "deepseek",
    "prompt-engineering",
    "prompt",
    "function-calling",
    "tool-use",
    "tool-calling",
    "inference",
    "fine-tuning",
    "lora",
  ],
  rag: [
    "mcp",
    "model-context-protocol",
    "rag",
    "retrieval-augmented-generation",
    "vector-database",
    "vector-search",
    "embeddings",
    "embedding",
    "semantic-search",
    "knowledge-graph",
  ],
  automation: [
    "automation",
    "workflow-automation",
    "workflow",
    "workflows",
    "workflow-engine",
    "orchestration",
    "n8n",
    "zapier",
    "no-code",
    "low-code",
    "rpa",
    "task-automation",
    "business-automation",
    "web-scraping",
    "browser-automation",
    "web-automation",
    "scraping",
    "crawler",
  ],
  voice: [
    "voice-ai",
    "voice-assistant",
    "speech-recognition",
    "text-to-speech",
    "tts",
    "speech-to-text",
    "stt",
    "whisper",
    "asr",
    "multimodal",
    "vision-language-model",
    "vlm",
    "ocr",
  ],
  generative: [
    "generative-ai",
    "genai",
    "gen-ai",
    "text-generation",
    "image-generation",
    "video-generation",
    "stable-diffusion",
    "diffusion",
    "comfyui",
    "flux",
  ],
  tooling: [
    "ai-tools",
    "ai-toolkit",
    "ai-sdk",
    "llm-tools",
    "llm-toolkit",
    "copilot",
    "code-assistant",
    "code-generation",
    "code-completion",
    "chatbot",
    "chatbots",
    "conversational-ai",
  ],
  inference: [
    "ollama",
    "vllm",
    "llama-cpp",
    "lm-studio",
    "openrouter",
    "model-serving",
    "inference-engine",
    "gguf",
    "quantization",
  ],
  ops: [
    "llmops",
    "mlops",
    "evaluation",
    "benchmark",
    "guardrails",
    "alignment",
    "ai-safety",
    "observability",
  ],
} as const;

export const ALL_TOPICS: string[] = Object.values(TOPIC_GROUPS).flat();

// Universe size — top-N by stars after dedup across all topic queries.
export const TOP_N = 2000;

// Per-topic page size for the GitHub search API (max 100).
export const PER_TOPIC_LIMIT = 100;

// Floor on stars to skip dead repos. Anything below this is unlikely to ever
// trend. Keeps API quota focused on real signals.
export const MIN_STARS = 20;
