import { connection, type NextRequest } from "next/server";
import { ECMWF_ATTRIBUTION, ecmwfGrid } from "@/lib/ecmwf";
import { currentRun, nextStep, refreshIfDue } from "@/lib/sources/ecmwf-store";
import { respond } from "@/lib/sources/respond";
import type { EcmwfManifest } from "@/lib/types";

/** How long a poll waits for the first step when none is stored yet: a step is ~2 MB from ECMWF. */
const FIRST_STEP_WAIT_MS = 20_000;

/**
 * The ECMWF run on hand and its steps. Each poll also lets the server catch
 * up on a newer run; the refresh outlives the request and `pending` says it's
 * still going.
 */
export async function GET(request: NextRequest) {
  await connection();
  let run = await currentRun();
  let status = refreshIfDue(Date.now());
  if (run === null && status.pending) {
    await nextStep(FIRST_STEP_WAIT_MS);
    run = await currentRun();
    status = refreshIfDue(Date.now());
  }

  const result = run === null && status.error ? ({ ok: false, error: status.error } as const) : ({ ok: true, value: null } as const);
  return respond(
    "ECMWF precipitation",
    result,
    (): { manifest: EcmwfManifest } => ({
      manifest: {
        run: run?.run ?? null,
        steps: run?.steps ?? [],
        complete: run?.complete ?? false,
        grid: ecmwfGrid(),
        pending: status.pending,
        attribution: ECMWF_ATTRIBUTION,
      },
    }),
    request,
  );
}
