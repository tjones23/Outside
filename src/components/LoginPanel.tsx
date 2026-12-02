"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { signInAction, signInOptionsAction, signUpAction, signUpOptionsAction } from "@/app/actions/account";
import { deviceName, inputClass, usePasskeyStep } from "./passkey";
import { Button, ErrorNote } from "./ui/controls";

/**
 * The login page's half of server/passkeys.ts: sign in with a passkey, and —
 * only when the server says this request came from the tailnet or this Mac —
 * make an account. Signed out, this is all of Outside anyone can reach.
 */

const noop = () => () => {};

/** A full load, not a client navigation: the app's shell and data only load once the session cookie is set. */
function enter(next: string) {
  window.location.replace(next);
}

export function LoginPanel({ secure, canSignUp, next }: { secure: boolean; canSignUp: boolean; next: string }) {
  const supported = useSyncExternalStore(noop, browserSupportsWebAuthn, () => true);

  if (!secure || !supported) {
    return (
      <p className="rounded-xl border border-watch/30 bg-watch/10 px-4 py-3 text-sm text-text">
        {secure
          ? "This browser doesn't support passkeys, which Outside accounts sign in with."
          : "Outside signs in with passkeys, and browsers only allow passkeys over HTTPS. Open Outside at its HTTPS address (https://outside.…ts.net) to sign in."}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <SignIn next={next} />
      {canSignUp && <SignUp next={next} />}
    </div>
  );
}

function SignIn({ next }: { next: string }) {
  const signIn = usePasskeyStep();

  function onSignIn() {
    signIn.run(async () => {
      const start = await signInOptionsAction();
      if (!start.ok) return start.error;
      const response = await startAuthentication({ optionsJSON: start.options });
      const result = await signInAction(start.challengeId, response);
      if (!result.ok) return result.error;
      enter(next);
      return null;
    }, "That passkey didn't work. Try again.");
  }

  return (
    <div className="space-y-3 rounded-2xl border border-line bg-surface px-4 py-4">
      <div>
        <h2 className="text-base font-semibold">Sign in</h2>
        <p className="mt-1 text-sm text-muted">Use the passkey you made for Outside.</p>
      </div>
      <Button onClick={onSignIn} disabled={signIn.pending} variant="primary" className="w-full">
        {signIn.pending ? "Waiting for your passkey…" : "Sign in with a passkey"}
      </Button>
      {signIn.error && <ErrorNote>{signIn.error}</ErrorNote>}
    </div>
  );
}

function SignUp({ next }: { next: string }) {
  const signUp = usePasskeyStep();
  const [username, setUsername] = useState("");

  function onSignUp(event: FormEvent) {
    event.preventDefault();
    signUp.run(async () => {
      const start = await signUpOptionsAction(username);
      if (!start.ok) return start.error;
      const response = await startRegistration({ optionsJSON: start.options });
      const result = await signUpAction(start.challengeId, response, deviceName());
      if (!result.ok) return result.error;
      enter(next);
      return null;
    }, "This browser couldn't make a passkey.");
  }

  return (
    <form onSubmit={onSignUp} className="space-y-3 rounded-2xl border border-line bg-surface px-4 py-4">
      <div>
        <h2 className="text-base font-semibold">New here? Create an account</h2>
        <p className="mt-1 text-sm text-muted">
          Only offered on the tailnet. It&apos;s Outside&apos;s own account — separate from any other
          app — and keeps your places, filters and settings the same on every device you sign in on.
        </p>
      </div>
      <label className="block text-sm">
        <span className="mb-1 block text-muted">Pick a name</span>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={32}
          placeholder="e.g. alex"
          className={inputClass}
        />
        <span className="mt-1 block text-xs text-muted-dim">3–32 letters, numbers, dots, dashes or underscores.</span>
      </label>
      <Button type="submit" disabled={signUp.pending || username.trim().length < 3} className="w-full">
        {signUp.pending ? "Waiting for your passkey…" : "Create account"}
      </Button>
      {signUp.error && <ErrorNote>{signUp.error}</ErrorNote>}
      <p className="text-xs text-muted-dim">
        No password: your device makes a new passkey for Outside, unlocked with Face ID, Touch ID or its passcode.
      </p>
    </form>
  );
}
