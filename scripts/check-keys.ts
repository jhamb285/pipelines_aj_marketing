#!/usr/bin/env bun
// One-shot validator: pings every provider key.
// Does NOT scrape — just confirms each key authenticates.

import { env } from "../src/lib/env";

type CheckResult = {
  name: string;
  status: "ok" | "missing" | "fail";
  note?: string;
};

const TIMEOUT_MS = 8000;

function abortableFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  return fetch(url, { ...init, signal: ac.signal }).finally(() => clearTimeout(t));
}

async function checkGemini(key: string | undefined): Promise<CheckResult> {
  if (!key) return { name: "GEMINI_API_KEY", status: "missing" };
  try {
    const resp = await abortableFetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${key}`,
    );
    if (resp.status === 200) {
      const data = (await resp.json()) as { models?: Array<{ name: string }> };
      return {
        name: "GEMINI_API_KEY",
        status: "ok",
        note: `${data.models?.length ?? 0} models accessible`,
      };
    }
    return { name: "GEMINI_API_KEY", status: "fail", note: `HTTP ${resp.status}` };
  } catch (err) {
    return { name: "GEMINI_API_KEY", status: "fail", note: String(err) };
  }
}

async function checkGithub(key: string | undefined): Promise<CheckResult> {
  if (!key) return { name: "GITHUB_PAT", status: "missing" };
  try {
    const resp = await abortableFetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${key}`, "User-Agent": "eaglytics" },
    });
    if (resp.status === 200) {
      const data = (await resp.json()) as { login?: string };
      return { name: "GITHUB_PAT", status: "ok", note: `as @${data.login}` };
    }
    if (resp.status === 401) return { name: "GITHUB_PAT", status: "fail", note: "unauthorized" };
    // Fine-grained PATs without `read:user` may return 403 on /user; try a public endpoint
    const r2 = await abortableFetch("https://api.github.com/rate_limit", {
      headers: { Authorization: `Bearer ${key}`, "User-Agent": "eaglytics" },
    });
    if (r2.status === 200) {
      return { name: "GITHUB_PAT", status: "ok", note: "limited scope (no read:user)" };
    }
    return { name: "GITHUB_PAT", status: "fail", note: `HTTP ${resp.status}` };
  } catch (err) {
    return { name: "GITHUB_PAT", status: "fail", note: String(err) };
  }
}

async function checkReddit(
  id: string | undefined,
  secret: string | undefined,
  ua: string | undefined,
): Promise<CheckResult> {
  if (!id) return { name: "REDDIT_CLIENT_ID", status: "missing" };
  try {
    const basic = Buffer.from(`${id}:${secret ?? ""}`).toString("base64");
    const resp = await abortableFetch("https://www.reddit.com/api/v1/access_token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": ua ?? "eaglytics-trend-ideation/0.1",
      },
      body: new URLSearchParams({
        grant_type: "https://oauth.reddit.com/grants/installed_client",
        device_id: "DO_NOT_TRACK_THIS_DEVICE_AAAA",
      }),
    });
    if (resp.status === 200) {
      const data = (await resp.json()) as { access_token?: string };
      return {
        name: "REDDIT",
        status: data.access_token ? "ok" : "fail",
        note: data.access_token ? "installed_client token granted" : "no token",
      };
    }
    return { name: "REDDIT", status: "fail", note: `HTTP ${resp.status}` };
  } catch (err) {
    return { name: "REDDIT", status: "fail", note: String(err) };
  }
}

async function checkYoutube(key: string | undefined): Promise<CheckResult> {
  if (!key) return { name: "YOUTUBE_API_KEY", status: "missing" };
  try {
    // Cheap call: list a single known channel
    const url = new URL("https://www.googleapis.com/youtube/v3/channels");
    url.searchParams.set("part", "id");
    url.searchParams.set("id", "UC_x5XG1OV2P6uZZ5FSM9Ttw"); // Google Developers
    url.searchParams.set("key", key);
    const resp = await abortableFetch(url.toString());
    return {
      name: "YOUTUBE_API_KEY",
      status: resp.status === 200 ? "ok" : "fail",
      note: `HTTP ${resp.status}`,
    };
  } catch (err) {
    return { name: "YOUTUBE_API_KEY", status: "fail", note: String(err) };
  }
}

async function checkProductHunt(token: string | undefined): Promise<CheckResult> {
  if (!token) return { name: "PRODUCT_HUNT_TOKEN", status: "missing" };
  try {
    const resp = await abortableFetch("https://api.producthunt.com/v2/api/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: "{ viewer { user { id username } } }" }),
    });
    return {
      name: "PRODUCT_HUNT_TOKEN",
      status: resp.status === 200 ? "ok" : "fail",
      note: `HTTP ${resp.status}`,
    };
  } catch (err) {
    return { name: "PRODUCT_HUNT_TOKEN", status: "fail", note: String(err) };
  }
}

async function checkApify(token: string | undefined): Promise<CheckResult> {
  if (!token) return { name: "APIFY_TOKEN", status: "missing" };
  try {
    const resp = await abortableFetch(
      `https://api.apify.com/v2/users/me?token=${token}`,
    );
    if (resp.status === 200) {
      const data = (await resp.json()) as { data?: { username?: string } };
      return {
        name: "APIFY_TOKEN",
        status: "ok",
        note: `as ${data.data?.username ?? "unknown"}`,
      };
    }
    return { name: "APIFY_TOKEN", status: "fail", note: `HTTP ${resp.status}` };
  } catch (err) {
    return { name: "APIFY_TOKEN", status: "fail", note: String(err) };
  }
}

const e = env();

const results = await Promise.all([
  checkGemini(e.GEMINI_API_KEY),
  checkGithub(e.GITHUB_PAT),
  checkReddit(e.REDDIT_CLIENT_ID, e.REDDIT_CLIENT_SECRET, e.REDDIT_USER_AGENT),
  checkYoutube(e.YOUTUBE_API_KEY),
  checkProductHunt(e.PRODUCT_HUNT_TOKEN),
  checkApify(e.APIFY_TOKEN),
]);

for (const r of results) {
  const icon = r.status === "ok" ? "✓" : r.status === "missing" ? "·" : "✗";
  console.log(`${icon} ${r.name.padEnd(22)} ${r.note ? `— ${r.note}` : ""}`);
}

const fail = results.some((r) => r.status === "fail");
process.exit(fail ? 1 : 0);
