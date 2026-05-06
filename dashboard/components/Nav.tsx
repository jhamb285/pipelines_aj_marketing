import Link from "next/link";

type ActiveKey =
  | "brief"
  | "topics"
  | "map"
  | "items"
  | "kols"
  | "concepts"
  | "repos"
  | "costs"
  | "system";

export function Nav({ active }: { active: ActiveKey }) {
  const link = (k: ActiveKey) =>
    `${active === k ? "text-zinc-100 border-zinc-200" : "text-zinc-500 hover:text-zinc-300 border-transparent"} px-3 py-2 border-b-2 text-sm`;

  return (
    <header className="border-b border-zinc-800 bg-zinc-950/50 sticky top-0 z-10 backdrop-blur">
      <div className="max-w-7xl mx-auto px-6 flex items-center gap-1 h-12">
        <Link href="/" className="font-semibold mr-6 text-zinc-100">
          marketing<span className="text-zinc-500">/</span>trend-ideation
        </Link>
        <Link href="/" className={link("brief")}>Daily Brief</Link>
        <Link href="/topics" className={link("topics")}>Topics</Link>
        <Link href="/topics/map" className={link("map")}>Map</Link>
        <Link href="/items" className={link("items")}>Items</Link>
        <Link href="/kols" className={link("kols")}>KOLs</Link>
        <Link href="/concepts" className={link("concepts")}>Concepts</Link>
        <Link href="/repos" className={link("repos")}>Repos</Link>
        <Link href="/costs" className={link("costs")}>Costs</Link>
        <Link href="/system" className={link("system") + " ml-auto text-zinc-600"}>System</Link>
      </div>
    </header>
  );
}
