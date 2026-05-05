"use client";

import { useState } from "react";

type Props = { itemId: number; videoUrl: string };

type Status = "idle" | "loading" | "queued" | "error";

export function AnalyzeVideoButton({ itemId, videoUrl }: Props) {
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState<string>("");

  async function onClick() {
    setStatus("loading");
    setMessage("");
    try {
      const r = await fetch("/api/analyze-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, videoUrl }),
      });
      const data = (await r.json()) as { ok: boolean; message?: string };
      if (!r.ok || !data.ok) {
        setStatus("error");
        setMessage(data.message ?? `HTTP ${r.status}`);
        return;
      }
      setStatus("queued");
      setMessage(data.message ?? "queued");
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : String(err));
    }
  }

  if (status === "queued") {
    return (
      <span className="text-[10px] text-green-400">✓ queued</span>
    );
  }
  return (
    <>
      <button
        onClick={onClick}
        disabled={status === "loading"}
        className="text-[10px] px-2 py-0.5 bg-zinc-100 text-zinc-900 rounded hover:bg-zinc-200 disabled:opacity-50 disabled:cursor-not-allowed"
        title={`Queue ${videoUrl} for analysis`}
      >
        {status === "loading" ? "…" : "analyze"}
      </button>
      {status === "error" && (
        <span className="text-[10px] text-red-400" title={message}>
          ✗
        </span>
      )}
    </>
  );
}
