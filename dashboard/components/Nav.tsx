import Link from "next/link";

export function Nav({ active }: { active: "dashboard" | "items" | "kols" | "concepts" | "repos" }) {
  const link = (k: string, href: string, label: string) =>
    `${active === k ? "text-zinc-100 border-zinc-200" : "text-zinc-500 hover:text-zinc-300 border-transparent"} px-3 py-2 border-b-2 text-sm`;

  return (
    <header className="border-b border-zinc-800 bg-zinc-950/50 sticky top-0 z-10 backdrop-blur">
      <div className="max-w-7xl mx-auto px-6 flex items-center gap-1 h-12">
        <Link href="/" className="font-semibold mr-6 text-zinc-100">
          marketing<span className="text-zinc-500">/</span>trend-ideation
        </Link>
        <Link href="/" className={link("dashboard", "/", "Dashboard")}>Dashboard</Link>
        <Link href="/items" className={link("items", "/items", "Items")}>Items</Link>
        <Link href="/kols" className={link("kols", "/kols", "KOLs")}>KOLs</Link>
        <Link href="/concepts" className={link("concepts", "/concepts", "Concepts")}>Concepts</Link>
        <Link href="/repos" className={link("repos", "/repos", "Repos")}>Repos</Link>
      </div>
    </header>
  );
}
