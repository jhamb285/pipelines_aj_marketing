import { Nav } from "../../components/Nav";
import { fmtNum } from "../../lib/format";
import { topEntities } from "../../lib/queries";

export const dynamic = "force-dynamic";

export default async function ConceptsPage() {
  const [concepts, people, companies, products] = await Promise.all([
    topEntities("concept", 60, 2),
    topEntities("person", 60, 2),
    topEntities("company", 60, 2),
    topEntities("product", 60, 2),
  ]);

  return (
    <>
      <Nav active="concepts" />
      <main className="max-w-7xl mx-auto px-6 py-6 space-y-4">
        <h1 className="text-xl font-semibold text-zinc-100">Top entities (Gemini-extracted)</h1>

        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
          <Column title="Concepts" rows={concepts} />
          <Column title="People" rows={people} />
          <Column title="Companies" rows={companies} />
          <Column title="Products" rows={products} />
        </div>
      </main>
    </>
  );
}

function Column({
  title,
  rows,
}: {
  title: string;
  rows: { entity_value: string; mentions: number }[];
}) {
  return (
    <div className="border border-zinc-800 rounded-md overflow-hidden">
      <div className="px-4 py-2 bg-zinc-900/40 text-sm text-zinc-400 border-b border-zinc-800">
        {title} <span className="text-zinc-600">({rows.length})</span>
      </div>
      <ul className="divide-y divide-zinc-800/60 max-h-[70vh] overflow-y-auto">
        {rows.map((r) => (
          <li key={r.entity_value} className="px-4 py-1.5 flex justify-between text-sm">
            <span className="text-zinc-200">{r.entity_value}</span>
            <span className="text-zinc-500 tabular-nums">{fmtNum(r.mentions)}</span>
          </li>
        ))}
        {rows.length === 0 && (
          <li className="px-4 py-3 text-sm text-zinc-500">no data yet</li>
        )}
      </ul>
    </div>
  );
}
