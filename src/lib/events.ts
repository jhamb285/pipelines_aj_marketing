import { db, schema } from "./db";

type EventInput = {
  eventType: string;
  actor?: string;
  payload?: Record<string, unknown>;
  costUsd?: number;
};

export async function emitEvent(input: EventInput): Promise<void> {
  await db.insert(schema.marketingEvents).values({
    eventType: input.eventType,
    actor: input.actor ?? null,
    payload: input.payload ?? null,
    costUsd: input.costUsd != null ? String(input.costUsd) : null,
  });
}
