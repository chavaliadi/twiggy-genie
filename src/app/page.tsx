import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { getServerCtx } from "@/server/auth/request";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const ctx = await getServerCtx();
  if (!ctx) redirect("/login");

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-6 py-10">
      <header className="flex items-center justify-between border-b border-zinc-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Twiggy Genie</h1>
          <p className="text-sm text-zinc-600">
            {ctx.profile.city} · {ctx.profile.diet} · budget ₹{ctx.profile.budget}
            {ctx.profile.allergens.length > 0
              ? ` · avoiding ${ctx.profile.allergens.join(", ")}`
              : ""}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/profile"
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100"
          >
            Profile
          </Link>
          <LogoutButton />
        </div>
      </header>
      <section className="rounded-lg border border-zinc-200 p-6">
        <p className="text-sm text-zinc-600">
          Commerce API, auth, and profiles are active. The MCP server and Genie
          chat interface will be connected in later phases.
        </p>
      </section>
    </main>
  );
}
