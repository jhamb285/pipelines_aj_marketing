// Google Trends scraper — unofficial google-trends-api npm package.
// Spec §3.1.G. Per-keyword interest over time + related queries.
// The package is unofficial and occasionally rate-limits; handle errors per-keyword.

// @ts-expect-error — google-trends-api ships JS without types
import googleTrends from "google-trends-api";
import { GTRENDS_GEO, GTRENDS_KEYWORDS } from "../lib/config";
import { contentHash } from "../lib/hash";
import { insertRawItems, type InsertCounts, type RawItemInput } from "../lib/insert-items";
import { closeRunFailure, closeRunSuccess, openRun } from "../lib/scrape-runs";
import { getSourceBySlug, markSourceRun } from "../lib/sources";

type InterestOverTimeResp = {
  default: {
    timelineData: Array<{
      time: string;
      formattedTime: string;
      formattedAxisTime: string;
      value: number[];
      hasData: boolean[];
    }>;
  };
};

type RelatedQueriesResp = {
  default: {
    rankedList: Array<{
      rankedKeyword: Array<{ query: string; value: number }>;
    }>;
  };
};

export async function scrapeGoogleTrends(): Promise<InsertCounts> {
  const source = await getSourceBySlug("google_trends");
  if (!source) throw new Error("marketing_sources slug=google_trends missing");

  const { runId } = await openRun(source.id);
  try {
    const items: RawItemInput[] = [];
    const dateBucket = new Date().toISOString().slice(0, 13); // hourly bucket

    for (const keyword of GTRENDS_KEYWORDS) {
      try {
        const interestRaw = await googleTrends.interestOverTime({
          keyword,
          geo: GTRENDS_GEO,
          startTime: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        });
        const interest = JSON.parse(interestRaw) as InterestOverTimeResp;
        const points = interest.default.timelineData;
        const latest = points[points.length - 1];
        const recent = points.slice(-7);
        const recentAvg =
          recent.reduce((sum, p) => sum + (p.value[0] ?? 0), 0) / Math.max(recent.length, 1);

        let related: string[] = [];
        try {
          const relatedRaw = await googleTrends.relatedQueries({
            keyword,
            geo: GTRENDS_GEO,
          });
          const parsed = JSON.parse(relatedRaw) as RelatedQueriesResp;
          related =
            parsed.default.rankedList[0]?.rankedKeyword
              .slice(0, 10)
              .map((k) => k.query) ?? [];
        } catch {
          // related queries are optional
        }

        const title = `Google Trends: "${keyword}" (${GTRENDS_GEO})`;
        const body = [
          `Keyword: ${keyword}`,
          `Geo: ${GTRENDS_GEO}`,
          `Latest interest score: ${latest?.value[0] ?? 0}`,
          `7-point average: ${recentAvg.toFixed(1)}`,
          related.length > 0 ? `Related queries: ${related.join(", ")}` : "",
        ]
          .filter(Boolean)
          .join("\n");

        items.push({
          externalId: `${keyword}::${GTRENDS_GEO}::${dateBucket}`,
          externalUrl: `https://trends.google.com/trends/explore?geo=${GTRENDS_GEO}&q=${encodeURIComponent(keyword)}`,
          contentHash: contentHash(`${keyword}|${GTRENDS_GEO}|${dateBucket}|${recentAvg.toFixed(1)}`),
          title,
          body,
          authorHandle: null,
          publishedAt: new Date(),
          metrics: {
            keyword,
            geo: GTRENDS_GEO,
            latestValue: latest?.value[0] ?? 0,
            recentAverage: Number(recentAvg.toFixed(2)),
            timelineLength: points.length,
            relatedQueries: related,
          },
          payload: { interest: interest.default, related },
        });
      } catch (err) {
        console.warn(
          `[google-trends] keyword="${keyword}" failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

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
  const result = await scrapeGoogleTrends();
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}
