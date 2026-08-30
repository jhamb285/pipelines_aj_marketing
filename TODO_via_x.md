# Sources to integrate via X (Twitter) — RSS unavailable

These accounts had no working RSS feed during the AI News audit (PR #8) but
are still high-signal for AJ's content pipeline. Once the X KOL scraper is
re-enabled (Phase B in the redesign plan), add their X handles to
`marketing.marketing_kols` so their posts flow through `x_kols → topics`.

## Companies / labs

| Source | Why we wanted it | X handle |
|---|---|---|
| **Anthropic** | Lab announcements (Claude releases, MCP, safety research) | `@AnthropicAI` |
| **a16z** | VC takes on AI infra + apps | `@a16z` |
| **Cohere** | Enterprise LLM lab announcements | `@cohere` |
| **Stability AI** | Image / video model releases | `@StabilityAI` |
| **Neptune.ai** | MLOps perspective | `@neptune_ai` |
| **ServiceTitan** | Home-services vertical anchor | `@ServiceTitan` |

## Aggregators / newsletters

| Source | Why we wanted it | X handle |
|---|---|---|
| **Ben's Bites** | Daily AI roundup with founder POV | `@bensbites` |
| **The Rundown AI** | Daily AI digest | `@TheRundownAI` |
| **The Hustle** | Operator-economy newsletter | `@TheHustle` |
| **Morning Brew / Marketing Brew** | B2B marketing operator content | `@MorningBrew` · `@MarketingBrew` |
| **Starter Story** | Bootstrapped-founder stories | `@starter_story` |

## Individuals (already on KOL roster — verify coverage)

These are KOLs who showed up as RSS feeds we tried; they should also be in
`marketing_kols` for X scraping. Check for overlap before re-adding.

- Liam Ottley — `@LiamOttley`
- Sebastian Raschka — `@rasbt`
- Chip Huyen — `@chipro`
- Greg Isenberg — `@gregisenberg`
- Lenny Rachitsky — `@lennysan`
- Andrew Wilkinson — `@awilkinson`

## Integration steps (when x_kols pipeline is alive)

1. Insert each handle from "Companies / labs" + "Aggregators" rows into
   `marketing.marketing_kols` with `tier = 2` (adjacent / industry-shaper)
2. Verify the existing 28 KOL set already covers the "Individuals" rows
3. Re-run X KOL scraper, confirm tweets land in `marketing_raw_items` with
   the right `kol_id`
4. Topic clusterer pulls `is_relevant=true` automatically — no extra wiring
5. Once data flows, delete this file (it's only a backlog marker)

## Why X-only

Each of these has been verified to have either:
- No RSS feed at all (Anthropic, a16z removed their feeds; Cohere redirects
  the RSS path to HTML)
- Cloudflare-style bot blocks that defeat normal scrapers (Neptune.ai,
  Marketing Brew, The Hustle return 403/406 even with browser headers)
- Email-only distribution (Ben's Bites is a Substack newsletter that returns
  HTML for `/feed` regardless of Accept headers)
- Malformed XML the parser can't recover from (Stability AI, ServiceTitan)

In every case, the same content also appears on the company's X account, so
following them via `x_kols` is the cleanest fallback.
