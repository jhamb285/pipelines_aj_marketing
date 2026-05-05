// GitHub trending scraper — Phase 4 test rig.
// Spec §3.1.A: Python/TS/JS/Go, created within 90 days, sort by stars.

import { env } from "../lib/env";
import { contentHash } from "../lib/hash";
import { insertRawItems, type InsertCounts, type RawItemInput } from "../lib/insert-items";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSince } from "../lib/since";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

const LANGUAGES = ["python", "typescript", "javascript", "go"] as const;
const MIN_STARS = 50;

type GhRepo = {
  id: number;
  full_name: string;
  html_url: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  created_at: string;
  pushed_at: string;
  owner: { login: string };
};

type GhSearchResponse = { total_count: number; items: GhRepo[] };

export async function scrapeGithub(): Promise<InsertCounts> {
  const source = await getSourceBySlug("github");
  if (!source) throw new Error("marketing_sources slug=github missing");

  const { runId } = await openRun(source.id);
  try {
    const repos = await fetchTrendingRepos();
    const items: RawItemInput[] = repos.map((repo) => {
      const text = repo.description?.trim() ?? "";
      return {
        externalId: repo.full_name,
        externalUrl: repo.html_url,
        contentHash: contentHash(`${repo.full_name}\n${text}`),
        title: repo.full_name,
        body: text,
        authorHandle: repo.owner.login,
        publishedAt: new Date(repo.created_at),
        metrics: {
          stars: repo.stargazers_count,
          forks: repo.forks_count,
          openIssues: repo.open_issues_count,
          language: repo.language,
          pushedAt: repo.pushed_at,
        },
        payload: repo as unknown as Record<string, unknown>,
      };
    });

    const counts = await insertRawItems(source.id, items);
    await closeRunSuccess(runId, counts);
    await markSourceRun(source.id);
    return counts;
  } catch (err) {
    await closeRunFailure(runId, err);
    throw err;
  }
}

async function fetchTrendingRepos(): Promise<GhRepo[]> {
  const since = await getSince("github");
  const sinceStr = since.toISOString().slice(0, 10);

  const queries = LANGUAGES.map(
    (lang) => `created:>${sinceStr} language:${lang} stars:>${MIN_STARS}`,
  );

  const out: GhRepo[] = [];
  for (const q of queries) {
    const url = new URL("https://api.github.com/search/repositories");
    url.searchParams.set("q", q);
    url.searchParams.set("sort", "stars");
    url.searchParams.set("order", "desc");
    url.searchParams.set("per_page", "20");

    const resp = await fetch(url, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        Authorization: `Bearer ${requirePat()}`,
        "User-Agent": "eaglytics-trend-ideation/0.1",
      },
    });
    if (!resp.ok) {
      throw new Error(`github search failed: ${resp.status} ${resp.statusText}`);
    }
    const data = (await resp.json()) as GhSearchResponse;
    out.push(...data.items);
  }
  return out;
}

function requirePat(): string {
  const pat = env().GITHUB_PAT;
  if (!pat) throw new Error("GITHUB_PAT is not set");
  return pat;
}

if (import.meta.main) {
  const result = await scrapeGithub();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
