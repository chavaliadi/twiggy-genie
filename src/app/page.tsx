import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { GenieWorkspace } from "@/components/genie/GenieWorkspace";
import { getServerCtx } from "@/server/auth/request";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const ctx = await getServerCtx();
  if (!ctx) redirect("/login");

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-4 sm:px-6">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-1 text-xl font-semibold tracking-tight text-zinc-900">
            Twiggy Genie
          </h1>
          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700">
            {ctx.profile.city}
          </span>
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
            {ctx.profile.diet}
          </span>
          {ctx.profile.allergens.map((allergen) => (
            <span
              key={allergen}
              className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200"
            >
              no {allergen.replace("_", " ")}
            </span>
          ))}
          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700">
            ₹{ctx.profile.budget}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/profile"
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100"
          >
            Profile
          </Link>
          <Link
            href="/orders"
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100"
          >
            Orders
          </Link>
          <LogoutButton />
        </div>
      </header>
      <GenieWorkspace />
    </main>
  );
}
