import { createHash } from "node:crypto";

export function contentHash(text: string): string {
  return createHash("sha256").update(canonical(text)).digest("hex");
}

function canonical(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}
