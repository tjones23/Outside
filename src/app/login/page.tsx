import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginPanel } from "@/components/LoginPanel";
import { Logo } from "@/components/Logo";
import { Loading } from "@/components/ui/controls";
import { safeNext } from "@/lib/access";
import { canSignUp, requestInfo } from "@/server/auth";

export const metadata: Metadata = { title: "Sign in" };

/**
 * The only page a signed-out visitor can open (src/proxy.ts sends every other
 * one here). Outside the (app) group, so none of the app's shell or data
 * loads. Creating an account is offered only where `canSignUp` allows it —
 * the tailnet and this Mac — and the public address doesn't mention it.
 */
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <h1 className="mb-1 flex justify-center text-3xl">
          <Logo markClassName="h-10 w-10" />
        </h1>
        <p className="mb-6 text-center text-sm text-muted">Sign in to continue.</p>
        <Suspense fallback={<Loading className="justify-center py-6">Checking…</Loading>}>
          <Panel searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function Panel({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const [request, params] = await Promise.all([requestInfo(), searchParams]);
  const next = safeNext(typeof params.next === "string" ? params.next : null);
  return <LoginPanel secure={request.secure} canSignUp={canSignUp(request)} next={next} />;
}
