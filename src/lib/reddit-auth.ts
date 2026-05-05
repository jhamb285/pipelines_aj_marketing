// Reddit OAuth — installed_client grant (no user creds, read-only public data).
// Reddit App type: "installed". Returns a 24h(ish) bearer token.

import { env } from "./env";

let cached: { token: string; expiresAt: number } | undefined;

export async function getRedditToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 30_000) {
    return cached.token;
  }

  const e = env();
  const id = e.REDDIT_CLIENT_ID;
  const ua = e.REDDIT_USER_AGENT ?? "eaglytics-trend-ideation/0.1 by aj";
  if (!id) throw new Error("REDDIT_CLIENT_ID is not set");

  const basic = Buffer.from(`${id}:${e.REDDIT_CLIENT_SECRET ?? ""}`).toString("base64");
  const deviceId = "DO_NOT_TRACK_THIS_DEVICE_AAAA"; // 20-30 chars, must be ASCII

  const body = new URLSearchParams({
    grant_type: "https://oauth.reddit.com/grants/installed_client",
    device_id: deviceId,
  });

  const resp = await fetch("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": ua,
    },
    body,
  });
  if (!resp.ok) {
    throw new Error(`reddit auth failed: ${resp.status} ${resp.statusText}`);
  }
  const data = (await resp.json()) as { access_token: string; expires_in: number };
  cached = {
    token: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  return cached.token;
}
