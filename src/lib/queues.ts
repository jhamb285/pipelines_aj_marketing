import { Queue, Worker, type JobsOptions, type WorkerOptions } from "bullmq";
import IORedis from "ioredis";
import { env } from "./env";

export const MARKETING_INGEST_QUEUE = "marketing-ingest" as const;
export const MARKETING_PROCESS_QUEUE = "marketing-process" as const;

let connection: IORedis | undefined;

export function getRedis(): IORedis {
  if (!connection) {
    connection = new IORedis(env().REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
  }
  return connection;
}

const ingestDefaults: JobsOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 5 * 60 * 1000 },
  removeOnComplete: { age: 7 * 24 * 60 * 60, count: 1000 },
  removeOnFail: { age: 30 * 24 * 60 * 60 },
};

const processDefaults: JobsOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 60 * 1000 },
  removeOnComplete: { age: 24 * 60 * 60, count: 5000 },
  removeOnFail: { age: 30 * 24 * 60 * 60 },
};

let _ingestQueue: Queue | undefined;
let _processQueue: Queue | undefined;

export function ingestQueue(): Queue {
  if (!_ingestQueue) {
    _ingestQueue = new Queue(MARKETING_INGEST_QUEUE, {
      connection: getRedis(),
      defaultJobOptions: ingestDefaults,
    });
  }
  return _ingestQueue;
}

export function processQueue(): Queue {
  if (!_processQueue) {
    _processQueue = new Queue(MARKETING_PROCESS_QUEUE, {
      connection: getRedis(),
      defaultJobOptions: processDefaults,
    });
  }
  return _processQueue;
}

export function makeIngestWorker<TData>(
  handler: (data: TData, jobName: string) => Promise<void>,
  options: Partial<WorkerOptions> = {},
): Worker<TData> {
  return new Worker<TData>(
    MARKETING_INGEST_QUEUE,
    async (job) => handler(job.data, job.name),
    { connection: getRedis(), concurrency: 4, ...options },
  );
}

export function makeProcessWorker<TData>(
  handler: (data: TData) => Promise<void>,
  options: Partial<WorkerOptions> = {},
): Worker<TData> {
  return new Worker<TData>(
    MARKETING_PROCESS_QUEUE,
    async (job) => handler(job.data),
    { connection: getRedis(), concurrency: 16, ...options },
  );
}

export type IngestJobName =
  | "ingest:github"
  | "ingest:hn"
  | "ingest:reddit"
  | "ingest:rss"
  | "ingest:product_hunt"
  | "ingest:youtube"
  | "ingest:google_trends"
  | "ingest:linkedin"
  | "ingest:x_kols"
  | "ingest:x_trends"
  | "ingest:instagram"
  | "ingest:instagram_reels_curated";

export type IngestJobData = { sourceId: number; sourceSlug: string };
export type ProcessJobData = { rawItemId: number };
