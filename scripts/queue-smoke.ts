#!/usr/bin/env bun
// Smoke-test the marketing-ingest and marketing-process queues.
// Enqueues a no-op job onto each, waits for the worker to ack it,
// asserts a platform_events row appears.
//
// Filled in once platform/queue is wired up (Phase 2).

import { emitEvent } from "../src/lib/events";

console.log("queue-smoke: not yet implemented (Phase 2)");
console.log("Will: enqueue test job → poll for completion → check platform_events");

await emitEvent({
  eventType: "queue-smoke.placeholder",
  actor: "scripts/queue-smoke.ts",
});

console.log("emitEvent works ✓");
