import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { getServerCtx } from "@/server/auth/request";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const ctx = await getServerCtx();
  if (!ctx) redirect("/login");

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-6 py-10">
      <header className="mb-8 flex items-center justify-between border-b border-zinc-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
          <p className="text-sm text-zinc-600">
            These rules are enforced across REST, MCP, and Genie.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/" className="text-sm font-medium text-zinc-700 hover:underline">
            Home
          </Link>
          <LogoutButton />
        </div>
      </header>
      <ProfileForm
        initial={{
          diet: ctx.profile.diet,
          allergens: ctx.profile.allergens,
          budget: ctx.profile.budget,
          city: ctx.profile.city,
          address: ctx.profile.address,
        }}
      />
    </main>
  );
}
