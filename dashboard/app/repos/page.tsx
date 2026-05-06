import Link from "next/link";
import { Card } from "../../components/Card";
import { Nav } from "../../components/Nav";
import { clip, fmtNum, timeAgo } from "../../lib/format";
import {
  getGithubGrowingDay,
  getGithubGrowingWeek,
  getGithubMeta,
  getGithubRecentlyCreated,
  getGithubTopCurrent,
  type GithubGrowthRow,
  type GithubRepoRow,
} from "../../lib/queries";

export const dynamic = "force-dynamic";

type Tab = "top" | "recent" | "day" | "week";

export default async function ReposPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  const tab: Tab = ((["top", "recent", "day", "week"] as const).includes(
    sp.tab as Tab,
  )
    ? sp.tab
    : "top") as Tab;

  const meta = await getGithubMeta();

  const tabLink = (t: Tab, label: string, sub?: string) => {
    const active = t === tab;
    return (
      <Link
        href={`/repos?tab=${t}`}
        className={`px-3 py-2 border-b-2 text-sm ${
          active
            ? "text-zinc-100 border-zinc-200"
            : "text-zinc-500 hover:text-zinc-300 border-transparent"
        }`}
      >
        {label}
        {sub && <span className="text-zinc-600 ml-2 text-xs">{sub}</span>}
      </Link>
    );
  };

  return (
    <>
      <Nav active="repos" />
      <main className="max-w-7xl mx-auto px-6 py-6 space-y-4">
        <div className="flex items-baseline justify-between">
          <h1 className="text-xl font-semibold text-zinc-100">
            GitHub repos
            <span className="text-zinc-500 text-sm font-normal ml-2">
              — {fmtNum(meta.total_repos)} tracked · {fmtNum(meta.total_snapshots)} snapshots
            </span>
          </h1>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card label="Tracked repos" value={fmtNum(meta.total_repos)} />
          <Card label="Total snapshots" value={fmtNum(meta.total_snapshots)} />
          <Card
            label="Latest snapshot"
            value={meta.latest_snapshot ?? "—"}
            sub={meta.earliest_snapshot ? `since ${meta.earliest_snapshot}` : undefined}
          />
          <Card
            label="History"
            value={
              meta.has_week_history
                ? "week+"
                : meta.has_day_history
                  ? "day"
                  : "first day"
            }
            sub={
              meta.has_week_history
                ? "all views live"
                : meta.has_day_history
                  ? "week/week needs day 8"
                  : "growth views need day 2"
            }
          />
        </div>

        <div className="border-b border-zinc-800 flex gap-1">
          {tabLink("top", "Top by stars")}
          {tabLink("recent", "Recently created")}
          {tabLink("day", "Day-over-day", "+")}
          {tabLink("week", "Week-over-week", "+")}
        </div>

        {tab === "top" && <TopTable rows={await getGithubTopCurrent(200)} />}
        {tab === "recent" && (
          <RecentTable rows={await getGithubRecentlyCreated(200)} />
        )}
        {tab === "day" && (
          <GrowthTable
            rows={await getGithubGrowingDay(200)}
            ready={meta.has_day_history}
            label="Day-over-day"
            cold="Need at least 2 daily snapshots — view lights up after the next scraper run."
          />
        )}
        {tab === "week" && (
          <GrowthTable
            rows={await getGithubGrowingWeek(200)}
            ready={meta.has_week_history}
            label="Week-over-week"
            cold="Need at least 8 days of snapshots — view lights up automatically once history catches up."
          />
        )}
      </main>
    </>
  );
}

function TopTable({ rows }: { rows: GithubRepoRow[] }) {
  if (rows.length === 0) return <Empty msg="No repos yet — scraper hasn't run." />;
  return (
    <div className="border border-zinc-800 rounded-md overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-zinc-950/40 text-zinc-500">
          <tr>
            <Th className="w-10">#</Th>
            <Th>Repo</Th>
            <Th className="w-24 text-right">Stars</Th>
            <Th className="w-20 text-right">Forks</Th>
            <Th className="w-24">Language</Th>
            <Th className="w-32">Topic</Th>
            <Th className="w-24 text-right">Pushed</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <RepoRow key={r.id} idx={i + 1} r={r} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RecentTable({ rows }: { rows: GithubRepoRow[] }) {
  if (rows.length === 0)
    return <Empty msg="No repos created in the last 30 days yet." />;
  return (
    <div className="border border-zinc-800 rounded-md overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-zinc-950/40 text-zinc-500">
          <tr>
            <Th className="w-10">#</Th>
            <Th>Repo</Th>
            <Th className="w-24 text-right">Stars</Th>
            <Th className="w-24 text-right">Created</Th>
            <Th className="w-24">Language</Th>
            <Th className="w-32">Topic</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id} className="border-t border-zinc-800/60 hover:bg-zinc-950/40">
              <Td className="text-zinc-600">{i + 1}</Td>
              <Td>
                <RepoLink r={r} />
              </Td>
              <Td className="text-right tabular-nums text-zinc-200">{fmtNum(r.stars)}</Td>
              <Td className="text-right text-zinc-500">{timeAgo(r.created_at)}</Td>
              <Td className="text-zinc-400">{r.language ?? "—"}</Td>
              <Td className="text-zinc-500 text-xs">{r.matched_topic ?? "—"}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GrowthTable({
  rows,
  ready,
  label,
  cold,
}: {
  rows: GithubGrowthRow[];
  ready: boolean;
  label: string;
  cold: string;
}) {
  if (!ready) return <Empty msg={cold} />;
  if (rows.length === 0)
    return <Empty msg={`No movement detected (${label.toLowerCase()}).`} />;
  return (
    <div className="border border-zinc-800 rounded-md overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-zinc-950/40 text-zinc-500">
          <tr>
            <Th className="w-10">#</Th>
            <Th>Repo</Th>
            <Th className="w-20 text-right text-green-500">+ stars</Th>
            <Th className="w-20 text-right text-zinc-500">+ %</Th>
            <Th className="w-24 text-right">Total stars</Th>
            <Th className="w-32">Topic</Th>
            <Th className="w-24 text-right">Window</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id} className="border-t border-zinc-800/60 hover:bg-zinc-950/40">
              <Td className="text-zinc-600">{i + 1}</Td>
              <Td>
                <RepoLink r={r} />
              </Td>
              <Td className="text-right tabular-nums text-green-400 font-medium">
                +{fmtNum(r.stars_delta)}
              </Td>
              <Td className="text-right tabular-nums text-zinc-400">
                {r.stars_delta_pct ? `${r.stars_delta_pct}%` : "—"}
              </Td>
              <Td className="text-right tabular-nums text-zinc-200">{fmtNum(r.today_stars)}</Td>
              <Td className="text-zinc-500 text-xs">{r.matched_topic ?? "—"}</Td>
              <Td className="text-right text-zinc-600 text-xs">
                {r.prev_date} → {r.today_date}
              </Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RepoRow({ idx, r }: { idx: number; r: GithubRepoRow }) {
  return (
    <tr className="border-t border-zinc-800/60 hover:bg-zinc-950/40">
      <Td className="text-zinc-600">{idx}</Td>
      <Td>
        <RepoLink r={r} />
      </Td>
      <Td className="text-right tabular-nums text-zinc-200">{fmtNum(r.stars)}</Td>
      <Td className="text-right tabular-nums text-zinc-500">{fmtNum(r.forks)}</Td>
      <Td className="text-zinc-400">{r.language ?? "—"}</Td>
      <Td className="text-zinc-500 text-xs">{r.matched_topic ?? "—"}</Td>
      <Td className="text-right text-zinc-500">{timeAgo(r.pushed_at)}</Td>
    </tr>
  );
}

function RepoLink({ r }: { r: GithubRepoRow | GithubGrowthRow }) {
  const url = "html_url" in r && r.html_url
    ? r.html_url
    : `https://github.com/${r.full_name}`;
  return (
    <div>
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="text-zinc-100 hover:text-blue-400 font-medium"
      >
        {r.full_name}
      </a>
      {r.description && (
        <div className="text-zinc-500 text-xs mt-0.5">{clip(r.description, 140)}</div>
      )}
    </div>
  );
}

function Th({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th className={`px-3 py-2 text-left font-normal text-xs ${className}`}>
      {children}
    </th>
  );
}

function Td({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <td className={`px-3 py-2 align-top ${className}`}>{children}</td>;
}

function Empty({ msg }: { msg: string }) {
  return (
    <div className="border border-zinc-800 rounded-md p-12 text-center text-zinc-500 text-sm">
      {msg}
    </div>
  );
}
