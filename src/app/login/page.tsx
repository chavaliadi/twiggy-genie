import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/LoginForm";
import { getServerCtx } from "@/server/auth/request";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const ctx = await getServerCtx();
  if (ctx) redirect("/");

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
      <div className="rounded-lg border border-zinc-200 p-6 shadow-sm">
        <h1 className="mb-1 text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="mb-6 text-sm text-zinc-600">Access Twiggy Genie ordering.</p>
        <LoginForm />
      </div>
    </main>
  );
}
