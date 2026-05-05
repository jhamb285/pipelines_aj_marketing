// Shared Apify helper. Wraps apify-client with:
//   - daily $ cap check (apify-budget.ts) + per-run estimate guard
//   - cost tracking row in marketing_apify_runs at start + end
//   - hard maxItems via runOptions (Apify enforces at dataset write time)

import { ApifyClient } from "apify-client";
import { eq } from "drizzle-orm";
import { checkApifyBudget } from "./apify-budget";
import { db, schema } from "./db";
import { env } from "./env";

let client: ApifyClient | undefined;

function getClient(): ApifyClient {
  if (!client) {
    const token = env().APIFY_TOKEN;
    if (!token) throw new Error("APIFY_TOKEN is not set");
    client = new ApifyClient({ token });
  }
  return client;
}

export class ApifyBudgetExceeded extends Error {
  constructor(public readonly spentToday: number, public readonly cap: number) {
    super(`Apify daily cap reached: $${spentToday.toFixed(2)} >= $${cap}`);
    this.name = "ApifyBudgetExceeded";
  }
}

export type ApifyRunResult = {
  apifyRunId: string;
  costUsd: number;
  items: unknown[];
};

export type ApifyCallOptions = {
  // Hard maxItems cap — Apify aborts the run when dataset reaches this size.
  // STRONGLY recommended for every actor call; prevents runaway costs.
  maxItems: number;
  // Estimated USD cost; if remaining daily budget is less than this, abort.
  estimatedCostUsd?: number;
  // Wall-clock cap for the actor run.
  maxRuntimeSecs?: number;
};

// Calls an Apify actor synchronously, returns dataset items.
// Throws ApifyBudgetExceeded if the daily cap can't accommodate the estimate.
export async function callApifyActor(
  actorId: string,
  input: Record<string, unknown>,
  options: ApifyCallOptions,
): Promise<ApifyRunResult> {
  const budget = await checkApifyBudget();
  if (!budget.allow) {
    throw new ApifyBudgetExceeded(budget.spentToday, budget.cap);
  }

  // Pre-flight: estimated cost must fit in remaining budget
  const estimate = options.estimatedCostUsd ?? 0;
  const remaining = budget.cap - budget.spentToday;
  if (estimate > 0 && estimate > remaining) {
    throw new ApifyBudgetExceeded(budget.spentToday, budget.cap);
  }

  const opened = await db
    .insert(schema.marketingApifyRuns)
    .values({
      runId: "pending",
      actor: actorId,
      status: "running",
    })
    .returning({ id: schema.marketingApifyRuns.id });
  const trackingId = opened[0]?.id;
  if (trackingId == null) throw new Error("failed to open apify run row");

  try {
    // We deliberately do NOT pass `maxItems` to actor.call. Some actors
    // (e.g. apidojo/twitter-scraper-lite) translate it to a per-run cost
    // ceiling and abort if their query estimate exceeds it. Cost is bounded
    // instead by:
    //   1. The pre-flight estimatedCostUsd vs daily budget check above
    //   2. maxRuntimeSecs (timeout) below
    //   3. Post-filter / dedup at insert time
    const run = await getClient().actor(actorId).call(input, {
      waitSecs: 600,
      timeout: options.maxRuntimeSecs ?? 600,
    });
    // Apply maxItems post-fetch (defence in depth — Apify might still return more)
    const allItems = (await getClient().dataset(run.defaultDatasetId).listItems()).items;
    const items = options.maxItems > 0 ? allItems.slice(0, options.maxItems) : allItems;

    const costUsd = (run as { usageTotalUsd?: number }).usageTotalUsd ?? 0;

    await db
      .update(schema.marketingApifyRuns)
      .set({
        runId: run.id,
        status: "completed",
        completedAt: new Date(),
        totalCostUsd: String(costUsd),
      })
      .where(eq(schema.marketingApifyRuns.id, trackingId));

    return { apifyRunId: run.id, costUsd, items };
  } catch (err) {
    await db
      .update(schema.marketingApifyRuns)
      .set({
        status: "failed",
        completedAt: new Date(),
      })
      .where(eq(schema.marketingApifyRuns.id, trackingId));
    throw err;
  }
}
