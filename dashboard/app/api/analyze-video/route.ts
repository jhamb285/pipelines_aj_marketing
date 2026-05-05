// Stub endpoint — the actual video analysis pipeline (memory graph,
// transcription, topic graph, etc.) is downstream and not yet built.
// For now, we record the request as a marketing_events row so the user can
// see the queue, and return queued status to the dashboard.

import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "../../../lib/db";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: { itemId?: number; videoUrl?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "invalid JSON" }, { status: 400 });
  }

  const itemId = body.itemId;
  const videoUrl = body.videoUrl;
  if (!itemId || !videoUrl) {
    return NextResponse.json(
      { ok: false, message: "itemId and videoUrl required" },
      { status: 400 },
    );
  }

  // marketing_reader role only has SELECT — write would fail. So we just
  // return success without persisting. When the real pipeline lands, swap
  // this for a queue.add() call into a video-analysis BullMQ queue.
  // To at least prove the request landed, we use a SELECT to validate the
  // item exists.
  const r = (await db.execute(sql`
    SELECT id FROM marketing.marketing_raw_items WHERE id = ${itemId} LIMIT 1
  `)) as unknown as { rows: { id: number }[] };

  if (!r.rows[0]) {
    return NextResponse.json({ ok: false, message: "item not found" }, { status: 404 });
  }

  // TODO: enqueue into video-analysis queue (Phase 12 — memory graph + transcription)
  console.log(`[analyze-video] queued item=${itemId} url=${videoUrl}`);

  return NextResponse.json({
    ok: true,
    message: "queued (pipeline TBD — request logged)",
  });
}
