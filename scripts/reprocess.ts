#!/usr/bin/env bun
// Re-enqueue marketing_raw_items rows onto the marketing-process queue.
// Used when entity-extraction prompts or embedding model change.
//
// Usage:
//   bun run reprocess --since=2026-04-29 --until=2026-04-30 --source=github
//
// Filled in alongside the processor (Phase 3).

console.log("reprocess: not yet implemented (Phase 3)");
console.log("Will: query marketing_raw_items in window → enqueue marketing-process jobs");
