"use client";

import Link from "next/link";
import { useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import {
  addPasskeyAction,
  addPasskeyOptionsAction,
  deleteAccountAction,
  removePasskeyAction,
  signOutAction,
  signOutOthersAction,
  type AccountState,
} from "@/app/actions/account";
import { releaseAccount } from "@/lib/account-sync";
import { deviceName, inputClass, usePasskeyStep } from "./passkey";
import { useAccount } from "./providers/AccountProvider";
import { Button, ErrorNote, Loading, Spinner } from "./ui/controls";

/**
 * The account screen: who's signed in, signing out, and the account's
 * passkeys. Signing in and making an account happen on the login page
 * (LoginPanel) — every other page needs a session to load at all.
 */

const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

export function AccountPanel() {
  const { state } = useAccount();
  if (!state) {
    return <Loading className="rounded-2xl border border-line bg-surface px-4 py-3">Checking…</Loading>;
  }
  // Signed out: AccountProvider is already on its way to the login page.
  if (!state.signedIn) return <Loading className="rounded-2xl border border-line bg-surface px-4 py-3">Signing out…</Loading>;
  return <SignedIn state={state} />;
}

/** Settings' account row: who's signed in, and the way to the account screen. */
export function AccountSummary() {
  const { state } = useAccount();
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
      <p className="min-w-0 flex-1 text-sm">
        {!state ? (
          <span className="inline-flex items-center gap-2 text-muted-dim">
            <Spinner className="h-3.5 w-3.5 text-accent" />
            Checking…
          </span>
        ) : state.signedIn ? (
          <>
            Signed in to Outside as <span className="font-semibold">{state.username}</span>
          </>
        ) : (
          <span className="text-muted">Signed out.</span>
        )}
      </p>
      <Link
        href="/account"
        className="shrink-0 rounded-full border border-line bg-surface-2 px-4 py-2 text-sm font-medium hover:border-muted-dim"
      >
        Manage
      </Link>
    </div>
  );
}

function SignedIn({ state }: { state: Extract<AccountState, { signedIn: true }> }) {
  const { refresh } = useAccount();
  const add = usePasskeyStep();
  const action = usePasskeyStep();
  const [confirming, setConfirming] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const hereCount = state.passkeys.filter((p) => p.rpId === state.host).length;

  function onAdd() {
    add.run(async () => {
      const start = await addPasskeyOptionsAction();
      if (!start.ok) return start.error;
      const result = await addPasskeyAction(await startRegistration({ optionsJSON: start.options }), deviceName());
      if (!result.ok) return result.error;
      await refresh();
      return null;
    }, "This browser couldn't make a passkey.");
  }

  function run(step: () => Promise<{ ok: true } | { ok: false; error: string }>, before?: () => Promise<void>) {
    action.run(async () => {
      await before?.();
      const result = await step();
      if (!result.ok) return result.error;
      await refresh();
      return null;
    }, "Something went wrong. Try again.");
  }

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-line bg-surface px-4 py-3">
        <p className="text-sm">
          Signed in to Outside as <span className="font-semibold">{state.username}</span>
        </p>
        <p className="mt-1 text-xs text-muted-dim">
          Your places, filters and settings are saved to this account, and follow you to every device you sign in on.
          Signing out leaves this browser with the defaults.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => run(() => signOutAction(), releaseAccount)} disabled={action.pending}>
            Sign out
          </Button>
          {state.otherSessions > 0 && (
            <Button variant="ghost" onClick={() => run(signOutOthersAction)} disabled={action.pending}>
              Sign out {state.otherSessions} other {state.otherSessions === 1 ? "browser" : "browsers"}
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-line bg-surface px-4 py-2">
        <ul className="divide-y divide-line-soft">
          {state.passkeys.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{p.name}</p>
                <p className="text-xs text-muted-dim">
                  {p.rpId === state.host ? "Works here" : `For ${p.rpId}`} · added {dateFormat.format(p.createdAt)}
                  {p.lastUsedAt ? ` · last used ${dateFormat.format(p.lastUsedAt)}` : ""}
                </p>
              </div>
              {state.passkeys.length > 1 && (
                <Button variant="ghost" onClick={() => run(() => removePasskeyAction(p.id))} disabled={action.pending}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
        <div className="py-2.5">
          <Button onClick={onAdd} disabled={add.pending}>
            {add.pending ? "Waiting…" : "Add a passkey"}
          </Button>
          <p className="mt-2 text-xs text-muted-dim">
            {hereCount === 0
              ? "None of these passkeys is for this address — add one to sign in here next time."
              : "Passkeys in iCloud Keychain or Google Password Manager reach your other devices on their own. Add one here for a device that doesn't share them, or a security key."}
          </p>
        </div>
        {add.error && <ErrorNote>{add.error}</ErrorNote>}
      </div>

      {action.error && <ErrorNote>{action.error}</ErrorNote>}

      <div className="rounded-2xl border border-line bg-surface px-4 py-3">
        {confirming ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => deleteAccountAction(confirmName), releaseAccount);
            }}
          >
            <label className="block text-sm">
              <span className="mb-1 block text-muted">
                This deletes the account, its passkeys and everything saved to it. Type{" "}
                <span className="font-semibold text-text">{state.username}</span> to confirm.
              </span>
              <input
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                autoCapitalize="none"
                spellCheck={false}
                className={inputClass}
              />
            </label>
            <div className="flex gap-2">
              <Button type="submit" variant="danger" disabled={action.pending || confirmName.trim().toLowerCase() !== state.username}>
                Delete account
              </Button>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button variant="ghost" onClick={() => setConfirming(true)}>
            Delete account…
          </Button>
        )}
      </div>
    </div>
  );
}
