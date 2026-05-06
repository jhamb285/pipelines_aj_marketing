// GitHub trending — daily snapshot of the top-N repos in our topic universe.
//
// Replaces the old raw_items-feeding scraper. Star counts are a daily time
// series, so they live in dedicated tables (migration 0003):
//   - marketing.marketing_github_repos          stable per-repo metadata
//   - marketing.marketing_github_repo_snapshots  one row per (repo, day)
//
// Per run:
//   1. For each topic in ALL_TOPICS: search top-100 repos by stars.
//   2. Dedup across topics, keep top TOP_N by stars.
//   3. Upsert metadata into marketing_github_repos.
//   4. Insert today's snapshot row (composite PK -> idempotent on repeat).
//   5. Emit a marketing_events row with counts.
//
// Rate limit: GitHub Search caps at 30 req/min per token. We sleep ~2.1s
// between calls (~28.5 req/min) and hard-respect any 429/secondary-limit
// response by sleeping until reset.

import { sql } from "drizzle-orm";
import { db, schema } from "../lib/db";
import { emitEvent } from "../lib/events";
import { env } from "../lib/env";
import {
  ALL_TOPICS,
  MIN_STARS,
  PER_TOPIC_LIMIT,
  TOP_N,
} from "../lib/github-topics";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

type GhRepo = {
  id: number;
  full_name: string;
  html_url: string;
  description: string | null;
  homepage: string | null;
  language: string | null;
  topics: string[];
  license: { spdx_id: string | null } | null;
  archived: boolean;
  fork: boolean;
  stargazers_count: number;
  forks_count: number;
  watchers_count: number;
  open_issues_count: number;
  created_at: string;
  pushed_at: string | null;
  owner: { login: string };
};

type GhSearchResponse = {
  total_count: number;
  incomplete_results: boolean;
  items: GhRepo[];
};

const GH_API = "https://api.github.com";
const SEARCH_THROTTLE_MS = 2100; // ~28.5 req/min, safely under 30/min cap

export async function scrapeGithub(): Promise<{
  fetched: number;
  inserted: number;
  skippedDedup: number;
}> {
  const source = await getSourceBySlug("github");
  if (!source) throw new Error("marketing_sources slug=github missing");

  const { runId } = await openRun(source.id);
  try {
    const pat = requirePat();
    const topicHits = await fetchAllTopics(pat);

    const today = isoDate(new Date());
    const universe = pickUniverse(topicHits);

    let upserts = 0;
    let snapshotsWritten = 0;
    for (const { repo, matchedTopic } of universe) {
      await upsertRepo(repo, matchedTopic);
      upserts++;
      const wrote = await writeSnapshot(repo, today);
      if (wrote) snapshotsWritten++;
    }

    await emitEvent({
      eventType: "github.snapshot.success",
      actor: "scrapeGithub",
      payload: {
        topics_queried: ALL_TOPICS.length,
        topic_hits_total: topicHits.length,
        universe_size: universe.length,
        repos_upserted: upserts,
        snapshots_written: snapshotsWritten,
        snapshot_date: today,
      },
    });

    const counts = {
      fetched: topicHits.length,
      inserted: snapshotsWritten,
      skippedDedup: topicHits.length - universe.length,
    };
    await closeRunSuccess(runId, counts);
    await markSourceRun(source.id);
    return counts;
  } catch (err) {
    await closeRunFailure(runId, err);
    await emitEvent({
      eventType: "github.snapshot.failure",
      actor: "scrapeGithub",
      payload: { error: err instanceof Error ? err.message : String(err) },
    });
    throw err;
  }
}

async function fetchAllTopics(
  pat: string,
): Promise<{ topic: string; repo: GhRepo }[]> {
  const out: { topic: string; repo: GhRepo }[] = [];
  for (let i = 0; i < ALL_TOPICS.length; i++) {
    const topic = ALL_TOPICS[i]!;
    try {
      const repos = await searchByTopic(topic, pat);
      for (const repo of repos) out.push({ topic, repo });
      console.log(
        `[github] topic=${topic} (${i + 1}/${ALL_TOPICS.length}) repos=${repos.length}`,
      );
    } catch (err) {
      // Don't kill the whole run on one bad topic.
      console.warn(
        `[github] topic=${topic} failed: ${err instanceof Error ? err.message : err}`,
      );
      await emitEvent({
        eventType: "github.snapshot.topic_failed",
        actor: "scrapeGithub",
        payload: {
          topic,
          error: err instanceof Error ? err.message : String(err),
        },
      });
    }
    if (i < ALL_TOPICS.length - 1) await sleep(SEARCH_THROTTLE_MS);
  }
  return out;
}

async function searchByTopic(topic: string, pat: string): Promise<GhRepo[]> {
  const url = new URL(`${GH_API}/search/repositories`);
  url.searchParams.set("q", `topic:${topic} stars:>=${MIN_STARS}`);
  url.searchParams.set("sort", "stars");
  url.searchParams.set("order", "desc");
  url.searchParams.set("per_page", String(PER_TOPIC_LIMIT));

  const resp = await fetch(url, { headers: ghHeaders(pat) });
  if (resp.status === 429 || resp.status === 403) {
    const reset = Number(resp.headers.get("x-ratelimit-reset") ?? "0");
    const remaining = resp.headers.get("x-ratelimit-remaining");
    const waitMs = reset > 0
      ? Math.max(1000, reset * 1000 - Date.now() + 500)
      : 60_000;
    console.warn(
      `[github] rate limited (status=${resp.status} remaining=${remaining}). Sleeping ${Math.round(waitMs / 1000)}s.`,
    );
    await sleep(waitMs);
    // retry once
    const retry = await fetch(url, { headers: ghHeaders(pat) });
    if (!retry.ok) {
      throw new Error(`search topic=${topic} ${retry.status} after retry`);
    }
    return ((await retry.json()) as GhSearchResponse).items;
  }
  if (!resp.ok) {
    throw new Error(`search topic=${topic} ${resp.status} ${resp.statusText}`);
  }
  return ((await resp.json()) as GhSearchResponse).items;
}

function pickUniverse(
  topicHits: { topic: string; repo: GhRepo }[],
): { repo: GhRepo; matchedTopic: string }[] {
  // Dedup by repo id, keep the first topic that surfaced it.
  const seen = new Map<number, { repo: GhRepo; matchedTopic: string }>();
  for (const { topic, repo } of topicHits) {
    if (!seen.has(repo.id)) seen.set(repo.id, { repo, matchedTopic: topic });
  }
  // Sort by stars desc, take top-N.
  return [...seen.values()]
    .sort((a, b) => b.repo.stargazers_count - a.repo.stargazers_count)
    .slice(0, TOP_N);
}

async function upsertRepo(repo: GhRepo, matchedTopic: string): Promise<void> {
  await db
    .insert(schema.marketingGithubRepos)
    .values({
      id: repo.id,
      fullName: repo.full_name,
      owner: repo.owner.login,
      description: repo.description,
      homepage: repo.homepage,
      language: repo.language,
      topics: repo.topics ?? [],
      license: repo.license?.spdx_id ?? null,
      archived: repo.archived,
      fork: repo.fork,
      createdAt: new Date(repo.created_at),
      pushedAt: repo.pushed_at ? new Date(repo.pushed_at) : null,
      htmlUrl: repo.html_url,
      matchedTopic,
    })
    .onConflictDoUpdate({
      target: schema.marketingGithubRepos.id,
      set: {
        fullName: repo.full_name,
        owner: repo.owner.login,
        description: repo.description,
        homepage: repo.homepage,
        language: repo.language,
        topics: repo.topics ?? [],
        license: repo.license?.spdx_id ?? null,
        archived: repo.archived,
        fork: repo.fork,
        pushedAt: repo.pushed_at ? new Date(repo.pushed_at) : null,
        htmlUrl: repo.html_url,
        lastSeenAt: new Date(),
      },
    });
}

async function writeSnapshot(repo: GhRepo, snapshotDate: string): Promise<boolean> {
  const result = await db
    .insert(schema.marketingGithubRepoSnapshots)
    .values({
      repoId: repo.id,
      snapshotDate,
      stars: repo.stargazers_count,
      forks: repo.forks_count,
      watchers: repo.watchers_count,
      openIssues: repo.open_issues_count,
    })
    .onConflictDoUpdate({
      target: [
        schema.marketingGithubRepoSnapshots.repoId,
        schema.marketingGithubRepoSnapshots.snapshotDate,
      ],
      // Re-run on the same day overwrites with the latest numbers.
      set: {
        stars: repo.stargazers_count,
        forks: repo.forks_count,
        watchers: repo.watchers_count,
        openIssues: repo.open_issues_count,
        capturedAt: sql`now()`,
      },
    })
    .returning({ repoId: schema.marketingGithubRepoSnapshots.repoId });
  return result.length > 0;
}

function ghHeaders(pat: string): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    Authorization: `Bearer ${pat}`,
    "User-Agent": "eaglytics-trend-ideation/0.1",
  };
}

function requirePat(): string {
  const pat = env().GITHUB_PAT;
  if (!pat) throw new Error("GITHUB_PAT is not set");
  return pat;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

if (import.meta.main) {
  const result = await scrapeGithub();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
