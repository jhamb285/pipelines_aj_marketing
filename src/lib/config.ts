// Static configuration for scrapers.
// RSS feed list: ~50 feeds across 5 tracks (lab / news / kol / aggregator / vertical).
// Each feed gets tagged with `track`, persisted as metrics.rss_track on every item
// so the dashboard can scope by track. Mirrors the HN three-track pattern.

export type RssTrack =
  | "lab"          // official lab/company blogs (OpenAI, Anthropic, HF, NVIDIA, …)
  | "news"         // AI publications + tech press AI sections (VentureBeat, Wired, …)
  | "kol"          // operator/builder newsletters + individual experts (Greg, Lenny, …)
  | "aggregator"   // curated AI digests (aifeed.dev, Ben's Bites, TLDR AI, …)
  | "vertical";    // adjacent industry feeds for AJ's audience (ServiceTitan, …)

export type RssFeedConfig = {
  url: string;
  name: string;
  track: RssTrack;
  // If set, only ingest entries whose categories include at least one match
  // (case-insensitive substring). Used for noisy feeds like NVIDIA / a16z.
  categoryFilter?: string[];
};

export const RSS_FEEDS: RssFeedConfig[] = [
  // ─── KOL newsletters & individual experts ───────────────────────────────────
  { url: "https://latecheckout.substack.com/feed", name: "Greg's Letter (Greg Isenberg)", track: "kol" },
  { url: "https://www.lennysnewsletter.com/feed", name: "Lenny's Newsletter", track: "kol" },
  { url: "https://awilkinson.medium.com/feed", name: "Andrew Wilkinson (Medium)", track: "kol" },
  { url: "https://www.notboring.co/feed", name: "Not Boring (Packy McCormick)", track: "kol" },
  { url: "https://andrewchen.com/feed/", name: "Andrew Chen", track: "kol" },
  { url: "https://www.platformer.news/feed", name: "Platformer (Casey Newton)", track: "kol" },
  { url: "https://www.oneusefulthing.org/feed", name: "One Useful Thing (Ethan Mollick)", track: "kol" },
  { url: "https://www.latent.space/feed", name: "Latent Space (swyx)", track: "kol" },
  { url: "https://importai.substack.com/feed", name: "Import AI (Jack Clark)", track: "kol" },
  { url: "https://magazine.sebastianraschka.com/feed", name: "Ahead of AI (Sebastian Raschka)", track: "kol" },
  { url: "https://huyenchip.com/feed", name: "Chip Huyen", track: "kol" },
  { url: "https://aimodels.substack.com/feed", name: "AIModels.fyi", track: "kol" },
  { url: "https://aisnakeoil.substack.com/feed", name: "AI Snake Oil", track: "kol" },
  { url: "https://every.to/chain-of-thought/feed.xml", name: "Chain of Thought (every.to)", track: "kol" },

  // ─── Lab / company blogs ────────────────────────────────────────────────────
  { url: "https://openai.com/news/rss.xml", name: "OpenAI News", track: "lab" },
  {
    url: "https://huggingface.co/blog/feed.xml",
    name: "Hugging Face Blog",
    track: "lab",
    categoryFilter: ["nlp", "agents", "llm", "community-article"],
  },
  {
    url: "https://developer.nvidia.com/blog/feed/",
    name: "NVIDIA Technical Blog",
    track: "lab",
    categoryFilter: ["generative-ai", "llm", "inference"],
  },
  { url: "https://blog.eleuther.ai/index.xml", name: "EleutherAI Blog", track: "lab" },
  { url: "https://ainowinstitute.org/category/news/feed", name: "AI Now Institute", track: "lab" },
  { url: "https://machinelearningmastery.com/blog/feed", name: "Machine Learning Mastery", track: "lab" },

  // ─── AI publications + tech press AI sections ───────────────────────────────
  { url: "https://venturebeat.com/category/ai/feed/", name: "VentureBeat AI", track: "news" },
  { url: "https://www.wired.com/feed/tag/ai/latest/rss", name: "Wired AI", track: "news" },
  { url: "https://feeds.arstechnica.com/arstechnica/index", name: "Ars Technica", track: "news" },
  { url: "https://www.404media.co/rss", name: "404 Media", track: "news" },
  { url: "https://www.artificialintelligence-news.com/feed/rss/", name: "AI News (artificialintelligence-news.com)", track: "news" },
  { url: "https://www.sciencedaily.com/rss/computers_math/artificial_intelligence.xml", name: "ScienceDaily AI", track: "news" },
  { url: "https://news.crunchbase.com/feed", name: "Crunchbase News", track: "news" },
  { url: "https://www.theguardian.com/technology/artificialintelligenceai/rss", name: "Guardian AI", track: "news" },
  { url: "https://futurism.com/categories/ai-artificial-intelligence/feed", name: "Futurism AI", track: "news" },
  { url: "https://feeds.bloomberg.com/technology/news.rss", name: "Bloomberg Technology", track: "news" },
  { url: "https://siliconangle.com/category/ai/feed", name: "SiliconANGLE AI", track: "news" },
  { url: "https://aiacceleratorinstitute.com/rss/", name: "AI Accelerator Institute", track: "news" },
  { url: "https://aibusiness.com/rss.xml", name: "AI Business", track: "news" },

  // ─── Curated aggregators ────────────────────────────────────────────────────
  { url: "https://aifeed.dev/feed.xml", name: "aifeed.dev", track: "aggregator" },

  // ─── Vertical (operator audience) ───────────────────────────────────────────
  { url: "https://www.modernretail.co/feed/", name: "Modern Retail (DTC)", track: "vertical" },

  // ─── Skipped intentionally ──────────────────────────────────────────────────
  // - HN front-page RSS safeguard: HN has its own scraper now (hn.ts three-track ingest).
  // - Reddit feeds embedded in allainews_sources: Reddit pipeline owns those.
  // - Stratechery: paid $120/yr personalized RSS.
  // - Content-farm noise (TechRepublic, KnowTechie, Analytics India Magazine): drags
  //   topic-clustering quality.
  // - Anthropic News: official RSS feed appears to have been removed (404 across
  //   all known paths). Their announcements come through aifeed.dev / VentureBeat.
  // - Cohere Blog: redirects from /blog/rss to /blog (HTML); no working RSS.
  // - a16z: feed URL returns 404; they removed RSS in their last redesign.
  // - The Rundown AI: original /feed 404s; no obvious replacement.
  // - Ben's Bites: Substack returns HTML for /feed even with proper Accept header.
  // - The Hustle / Marketing Brew: 403/406 — owner publishes via email only.
  // - Starter Story / Over the Shoulder: 404 / DNS-resolved-down respectively.
  // - Neptune.ai: 403 even with browser UA (suspect Cloudflare bot challenge).
  // - Stability AI / ServiceTitan: server returns malformed XML rss-parser rejects.
];

export const REDDIT_SUBREDDITS: string[] = [
  "Entrepreneur",
  "smallbusiness",
  "agency",
  "SaaS",
  "sweatystartup",
  "Plumbing",
  "HVAC",
  "lawncare",
  "PrivateEquity",
  "ecommerce",
  "ShopifyApps",
  "ChatGPT",
  "LocalLLaMA",
  "AI_Agents",
  "n8n",
  "automation",
];

export const REDDIT_MIN_SCORE = 20;

export const GTRENDS_KEYWORDS: string[] = [
  "AI agency",
  "AI automation",
  "Digital employee",
  "AI receptionist",
  "service business automation",
  "home services AI",
  "AI for SMB",
];

export const GTRENDS_GEO = "US";

export const PRODUCT_HUNT_TOPICS: string[] = [
  "artificial-intelligence",
  "saas",
  "b2b",
  "productivity",
];

// ─── HN scraper config ──────────────────────────────────────────────────────
// Three tracks share the comment-tree fetch step:
//   firehose       — broad story stream, points >50, last 30d (or last_run)
//   ai_news        — last 24h, multi-keyword fan-out
//   show_hn_github — last 7d, Show HN posts that link to a github.com/owner/repo

export const HN_MIN_POINTS = 50;

export const HN_AI_KEYWORDS: string[] = [
  "AI agent",
  "AI agents",
  "LLM",
  "MCP",
  "agentic",
  "Claude",
  "GPT-5",
  "Gemini",
  "AI automation",
  "vibe coding",
  "Anthropic",
  "OpenAI",
];
export const HN_AI_NEWS_WINDOW_HOURS = 24;
export const HN_AI_NEWS_MIN_POINTS = 10;

export const HN_SHOW_HN_WINDOW_DAYS = 7;
export const HN_SHOW_HN_MIN_POINTS = 5;
export const HN_SHOW_HN_TOP_N = 30;

// ─── Curated reels (Phase A.6) ──────────────────────────────────────────────
// AJ's reels-kg project (jhamb285/instagram_reels_analysis) maintains a SQLite
// DB of hand-curated Instagram reels with rich Gemini analysis. Marketing
// pipeline reads it directly. Override via env var REELS_DB_PATH for local dev
// (e.g. after scp'ing the file off mediaos).
export const REELS_DB_PATH =
  process.env.REELS_DB_PATH ?? "/opt/reels-kg/brain.sqlite";
