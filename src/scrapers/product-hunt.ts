// Product Hunt scraper — GraphQL API.
// Spec §3.1.E. Daily/weekly leaderboards, AI/SaaS/B2B/productivity topics.

import { contentHash } from "../lib/hash";
import { env } from "../lib/env";
import { insertRawItems, type InsertCounts, type RawItemInput } from "../lib/insert-items";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSince } from "../lib/since";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

type PhPost = {
  id: string;
  name: string;
  tagline: string;
  description: string;
  url: string;
  website: string | null;
  votesCount: number;
  commentsCount: number;
  reviewsCount: number;
  createdAt: string;
  featuredAt: string | null;
  thumbnail: { url: string } | null;
  topics: { edges: Array<{ node: { name: string; slug: string } }> };
  user: { id: string; name: string; username: string };
  makers: Array<{ name: string; username: string }>;
};

type PhResponse = {
  data?: {
    posts?: {
      edges: Array<{ node: PhPost }>;
    };
  };
  errors?: Array<{ message: string }>;
};

const QUERY = `
query TrendingPosts($postedAfter: DateTime!, $first: Int!) {
  posts(postedAfter: $postedAfter, order: VOTES, first: $first) {
    edges {
      node {
        id
        name
        tagline
        description
        url
        website
        votesCount
        commentsCount
        reviewsCount
        createdAt
        featuredAt
        thumbnail { url }
        topics(first: 10) {
          edges { node { name slug } }
        }
        user { id name username }
        makers { name username }
      }
    }
  }
}`;

export async function scrapeProductHunt(): Promise<InsertCounts> {
  const source = await getSourceBySlug("product_hunt");
  if (!source) throw new Error("marketing_sources slug=product_hunt missing");

  const { runId } = await openRun(source.id);
  try {
    const token = env().PRODUCT_HUNT_TOKEN;
    if (!token) throw new Error("PRODUCT_HUNT_TOKEN is not set");

    const since = await getSince("product_hunt");

    const resp = await fetch("https://api.producthunt.com/v2/api/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "eaglytics-trend-ideation/0.1",
      },
      body: JSON.stringify({
        query: QUERY,
        variables: { postedAfter: since.toISOString(), first: 50 },
      }),
    });

    if (!resp.ok) {
      throw new Error(`PH GraphQL failed: ${resp.status} ${resp.statusText}`);
    }
    const data = (await resp.json()) as PhResponse;
    if (data.errors?.length) {
      throw new Error(`PH GraphQL errors: ${data.errors.map((e) => e.message).join("; ")}`);
    }

    const edges = data.data?.posts?.edges ?? [];
    const items: RawItemInput[] = edges.map(({ node: p }) => {
      const topics = p.topics.edges.map((e) => e.node.slug);
      const title = p.name;
      const body = `${p.tagline}\n\n${p.description}`.trim();
      return {
        externalId: p.id,
        externalUrl: p.url,
        contentHash: contentHash(`${title}\n${body}`),
        title,
        body,
        authorHandle: p.user.username,
        publishedAt: new Date(p.createdAt),
        metrics: {
          votes: p.votesCount,
          comments: p.commentsCount,
          reviews: p.reviewsCount,
          topics,
          featuredAt: p.featuredAt,
          website: p.website,
          makers: p.makers.map((m) => m.username),
        },
        imageUrls: p.thumbnail ? [p.thumbnail.url] : null,
        payload: p as unknown as Record<string, unknown>,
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

if (import.meta.main) {
  const result = await scrapeProductHunt();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
