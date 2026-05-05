import { z } from "zod";

// Treat empty strings as missing (matches dotenv-style files with `KEY=` for unset)
const optStr = z
  .string()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

const schema = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  GEMINI_API_KEY: optStr,
  GITHUB_PAT: optStr,
  REDDIT_CLIENT_ID: optStr,
  REDDIT_CLIENT_SECRET: optStr,
  REDDIT_USER_AGENT: optStr,
  YOUTUBE_API_KEY: optStr,
  PRODUCT_HUNT_TOKEN: optStr,
  APIFY_TOKEN: optStr,
  APIFY_DAILY_USD_CAP: z.coerce.number().default(5),
  USER_OWNER_EMAIL: z.string().email().default("ajchd285@gmail.com"),
  WORKFLOW_NAME: z.string().default("marketing-ingest"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) cached = schema.parse(process.env);
  return cached;
}
