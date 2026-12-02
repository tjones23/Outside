"use client";

import { useState, useTransition } from "react";

/** Shared by the login page (LoginPanel) and the account screen (AccountPanel). */

function cancelled(error: unknown) {
  return error instanceof Error && (error.name === "NotAllowedError" || error.name === "AbortError");
}

/** A first guess at what to call a new passkey, so the list says where each one lives. */
export function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows";
  return "Passkey";
}

export const inputClass =
  "w-full min-w-0 rounded-xl border border-line bg-surface-2 px-3 py-2 text-text focus:border-accent/60 focus:outline-none";

/** Runs one passkey step, turning the browser's errors into something to show. */
export function usePasskeyStep() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function run(step: () => Promise<string | null>, failed: string) {
    setError(null);
    startTransition(async () => {
      try {
        setError(await step());
      } catch (e) {
        setError(cancelled(e) ? null : failed);
      }
    });
  }
  return { pending, error, setError, run };
}
