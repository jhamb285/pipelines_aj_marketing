// Static configuration for scrapers.
// RSS feed list updated to ~22 verified feeds across 6 sections.

export type RssFeedConfig = {
  url: string;
  name: string;
  // If set, only ingest entries whose categories include at least one match
  // (case-insensitive substring). Used for noisy feeds like NVIDIA / a16z.
  categoryFilter?: string[];
};

export const RSS_FEEDS: RssFeedConfig[] = [
  // ─── Section A — KOL newsletters ────────────────────────────────────────────
  { url: "https://latecheckout.substack.com/feed", name: "Greg's Letter (Greg Isenberg)" },
  { url: "https://www.lennysnewsletter.com/feed", name: "Lenny's Newsletter" },
  { url: "https://awilkinson.medium.com/feed", name: "Andrew Wilkinson (Medium)" },
  { url: "https://www.starterstory.com/feed", name: "Starter Story (Pat Walls)" },
  { url: "https://www.overtheshoulder.co/feed", name: "Over the Shoulder (Liam Ottley)" },

  // ─── Section B — Lab / company blogs ────────────────────────────────────────
  { url: "https://openai.com/news/rss.xml", name: "OpenAI News" },
  { url: "https://www.anthropic.com/news/feed", name: "Anthropic News" },
  {
    url: "https://huggingface.co/blog/feed.xml",
    name: "Hugging Face Blog",
    categoryFilter: ["nlp", "agents", "llm", "community-article"],
  },
  {
    url: "https://developer.nvidia.com/blog/feed/",
    name: "NVIDIA Technical Blog",
    categoryFilter: ["generative-ai", "llm", "inference"],
  },
  {
    url: "https://a16z.com/feed/",
    name: "a16z",
    categoryFilter: ["artificial-intelligence", "ai", "ml"],
  },

  // ─── Section C — Operator strategy ──────────────────────────────────────────
  { url: "https://www.notboring.co/feed", name: "Not Boring (Packy McCormick)" },
  { url: "https://andrewchen.com/feed/", name: "Andrew Chen" },
  { url: "https://www.platformer.news/feed", name: "Platformer (Casey Newton)" },
  { url: "https://www.oneusefulthing.org/feed", name: "One Useful Thing (Ethan Mollick)" },

  // ─── Section D — News aggregators (2 max — high duplication) ────────────────
  { url: "https://www.therundown.ai/feed", name: "The Rundown AI" },
  { url: "https://news.bensbites.com/feed", name: "Ben's Bites" },

  // ─── Section E — Builder / dev ──────────────────────────────────────────────
  { url: "https://www.latent.space/feed", name: "Latent Space (swyx)" },
  { url: "https://importai.substack.com/feed", name: "Import AI (Jack Clark)" },

  // ─── Section F — Vertical-specific ──────────────────────────────────────────
  { url: "https://www.servicetitan.com/blog/feed", name: "ServiceTitan Blog (home services)" },
  { url: "https://www.modernretail.co/feed/", name: "Modern Retail (DTC)" },
  { url: "https://thehustle.co/feed/", name: "The Hustle" },
  { url: "https://www.marketingbrew.com/feed", name: "Marketing Brew" },

  // ─── Tier 1 KOL: Hacker News safety net (broad) ─────────────────────────────
  { url: "https://hnrss.org/frontpage", name: "HN front page (RSS safeguard)" },

  // ─── Skipped — paid ─────────────────────────────────────────────────────────
  // Stratechery (Ben Thompson) — paid $120/yr personalized RSS. Revisit when content output proves the system.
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

export const HN_MIN_POINTS = 50;
