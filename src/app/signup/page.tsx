import { redirect } from "next/navigation";
import { SignupForm } from "@/components/auth/SignupForm";
import { getServerCtx } from "@/server/auth/request";

export const dynamic = "force-dynamic";

export default async function SignupPage() {
  const ctx = await getServerCtx();
  if (ctx) redirect("/");

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="rounded-lg border border-zinc-200 p-6 shadow-sm">
        <h1 className="mb-1 text-2xl font-semibold tracking-tight">Create account</h1>
        <p className="mb-6 text-sm text-zinc-600">
          Set your diet, allergens, city, and budget to enforce safe ordering.
        </p>
        <SignupForm />
      </div>
    </main>
  );
}
