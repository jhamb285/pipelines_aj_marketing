export function timeAgo(d: Date | null | undefined): string {
  if (!d) return "—";
  const ms = Date.now() - new Date(d).getTime();
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function fmtMoney(n: string | number | null | undefined, places = 4): string {
  if (n == null) return "—";
  const v = typeof n === "string" ? Number(n) : n;
  return `$${v.toFixed(places)}`;
}

export function fmtNum(n: number | string | null | undefined): string {
  if (n == null) return "—";
  const v = typeof n === "string" ? Number(n) : n;
  return v.toLocaleString();
}

export function fmtTier(t: number | null | undefined): string {
  if (t == null) return "—";
  return `T${t}`;
}

export function clip(s: string | null | undefined, n: number): string {
  if (!s) return "";
  return s.length > n ? s.slice(0, n) + "…" : s;
}
