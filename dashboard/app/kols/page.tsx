import Link from "next/link";
import { Nav } from "../../components/Nav";
import { fmtNum, fmtTier, timeAgo } from "../../lib/format";
import { listKols } from "../../lib/queries";

export const dynamic = "force-dynamic";

export default async function KolsPage() {
  const kols = await listKols();

  return (
    <>
      <Nav active="kols" />
      <main className="max-w-7xl mx-auto px-6 py-6 space-y-4">
        <h1 className="text-xl font-semibold text-zinc-100">
          KOL Roster <span className="text-zinc-500 text-sm font-normal">— {kols.length} tracked</span>
        </h1>

        <div className="border border-zinc-800 rounded-md overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="text-left text-zinc-500 text-xs uppercase tracking-wide">
              <tr>
                <th className="px-4 py-2 sticky left-0 bg-zinc-950">Name</th>
                <th className="px-3 py-2">Tier</th>
                <th className="px-3 py-2">LinkedIn</th>
                <th className="px-3 py-2">X</th>
                <th className="px-3 py-2">Instagram</th>
                <th className="px-3 py-2">YouTube</th>
                <th className="px-3 py-2 text-right">Items</th>
                <th className="px-3 py-2 text-right">Avg likes</th>
                <th className="px-3 py-2 text-right">Last seen</th>
              </tr>
            </thead>
            <tbody>
              {kols.map((k) => (
                <tr key={k.id} className="border-t border-zinc-800/60 hover:bg-zinc-900/30 group">
                  <td className="px-4 py-2 text-zinc-100 sticky left-0 bg-zinc-950 group-hover:bg-zinc-900/80">
                    {k.items > 0 ? (
                      <Link href={`/items?kol=${k.id}`} className="hover:underline">
                        {k.display_name}
                      </Link>
                    ) : (
                      k.display_name
                    )}
                    {k.notes && k.notes.includes("GUESSED") && (
                      <span className="ml-2 text-[10px] uppercase px-1.5 py-0.5 bg-yellow-900/30 border border-yellow-800/50 text-yellow-300 rounded">
                        unverified
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-zinc-400">{fmtTier(k.tier)}</td>
                  <td className="px-3 py-2 text-zinc-400 font-mono text-xs">
                    {k.linkedin_handle ?? <span className="text-zinc-700">—</span>}
                  </td>
                  <td className="px-3 py-2 text-zinc-400 font-mono text-xs">
                    {k.x_handle ? `@${k.x_handle}` : <span className="text-zinc-700">—</span>}
                  </td>
                  <td className="px-3 py-2 text-zinc-400 font-mono text-xs">
                    {k.instagram_handle ?? <span className="text-zinc-700">—</span>}
                  </td>
                  <td className="px-3 py-2 text-zinc-400 font-mono text-xs">
                    {k.youtube_channel_id ?? <span className="text-zinc-700">—</span>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtNum(k.items)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-zinc-400">
                    {k.items > 0 && k.avg_likes != null ? fmtNum(k.avg_likes) : "—"}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-500 whitespace-nowrap">
                    {timeAgo(k.last_seen_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-zinc-500">
          ⚠ unverified — handle was inferred from display name; the spec did not provide LinkedIn/IG handles.
          Update via SQL: <code className="bg-zinc-900 px-1.5 py-0.5 rounded font-mono">UPDATE marketing.marketing_kols SET linkedin_handle = '...' WHERE display_name = '...';</code>
        </p>
      </main>
    </>
  );
}
