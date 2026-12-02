import type { Metadata } from "next";
import { AccountPanel } from "@/components/AccountPanel";
import { PageBody, PageHeader } from "@/components/PageHeader";

export const metadata: Metadata = { title: "Account" };

/** The signed-in account: signing out, and its passkeys. Signing in is on /login. */
export default function AccountPage() {
  return (
    <PageBody>
      <div className="mx-auto max-w-lg">
        <PageHeader title="Your Outside account" subtitle="Your places, filters and settings follow this account to every device you sign in on." />
        <AccountPanel />
      </div>
    </PageBody>
  );
}
