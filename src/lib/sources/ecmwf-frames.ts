import { promisify } from "node:util";
import { deflate, deflateSync } from "node:zlib";
import { bracketHour, ECMWF_ATTRIBUTION_HTML, interpolateStep, type EcmwfStep } from "../ecmwf";
import { buildFrame, ECMWF_PALETTE, ecmwfFrames, renderEcmwfTile, type EcmwfFrame, type EcmwfView } from "../ecmwf-render";
import { indexedPng, paletteChunks, scanlines, TILE_SIZE } from "../mrms";
import type { ForecastFrames, ForecastProductId } from "../types";
import type { Fetched } from "./cached";
import { currentRun, nextStep, readStep, refreshIfDue } from "./ecmwf-store";

/**
 * ECMWF frames and tiles, from the steps `ecmwf-store` keeps on disk.
 *
 * A frame is the difference of two moments of a run — stored steps, or an
 * hour between two of them (the daily totals' 9 a.m.) — built when a tile first
 * asks for it and kept in memory (≈ 210 KB each) for the tiles that follow;
 * tiles are drawn on request and cached by browsers, since a frame of a run
 * never changes.
 */

const deflateAsync = promisify(deflate);
const PALETTE = paletteChunks(ECMWF_PALETTE);

export const ECMWF_EMPTY_TILE: Uint8Array = indexedPng(1, 1, deflateSync(scanlines(new Uint8Array(1), 1, 1)), PALETTE);

/** Frames kept built: a loop's worth for one view, and a few over. */
const FRAME_CACHE = 64;

const g = globalThis as { __outsideEcmwfFrames?: Map<string, Promise<EcmwfFrame | null>> };
const frames: Map<string, Promise<EcmwfFrame | null>> = (g.__outsideEcmwfFrames ??= new Map());

/** A run's totals at `hour`: a stored step, or interpolated between the two around it. Null if they aren't on disk. */
async function readAt(run: number, hour: number): Promise<EcmwfStep | null> {
  const around = bracketHour(hour);
  if (!around) return null;
  if (around.a === around.b) return readStep(run, hour);
  const [a, b] = await Promise.all([readStep(run, around.a), readStep(run, around.b)]);
  return a && b ? interpolateStep(a, b, around.t) : null;
}

/** A frame of a stored run, or null if either end isn't on disk (its run replaced, or never fetched). */
function frame(view: EcmwfView, run: number, from: number, to: number): Promise<EcmwfFrame | null> {
  const key = `${view}/${run}/${from}-${to}`;
  let built = frames.get(key);
  if (built) {
    // Most recently used goes last.
    frames.delete(key);
  } else {
    built = (async () => {
      const [a, b] = await Promise.all([readAt(run, from), readAt(run, to)]);
      return a && b ? buildFrame(view, a, b, to - from) : null;
    })();
    // A miss isn't kept: the step may land on disk a moment later.
    void built.then((f) => f ?? frames.delete(key), () => frames.delete(key));
  }
  frames.set(key, built);
  while (frames.size > FRAME_CACHE) frames.delete(frames.keys().next().value!);
  return built;
}

/** One tile's PNG, `"empty"` where nothing reaches the first color, or null if the frame doesn't exist. */
export async function ecmwfTile(
  view: EcmwfView,
  run: number,
  from: number,
  to: number,
  z: number,
  x: number,
  y: number,
): Promise<Uint8Array | "empty" | null> {
  const f = await frame(view, run, from, to);
  if (!f) return null;
  const out = new Uint8Array(TILE_SIZE * TILE_SIZE);
  if (!renderEcmwfTile(view, f, z, x, y, out)) return "empty";
  return indexedPng(TILE_SIZE, TILE_SIZE, await deflateAsync(scanlines(out, TILE_SIZE, TILE_SIZE)), PALETTE);
}

/** How long a request waits for the first steps when none are stored yet. */
const FIRST_STEP_WAIT_MS = 20_000;

/**
 * A view's frames from the run on hand, for `/api/forecast`. Each call also
 * lets the store catch up on a newer run; `pending` says it's still going.
 */
export async function ecmwfForecast(
  id: ForecastProductId,
  view: EcmwfView,
  nowMs: number,
  timeZone: string,
): Promise<Fetched<ForecastFrames>> {
  let run = await currentRun();
  let status = refreshIfDue(nowMs);
  // One stored step is no frame at all: wait for a second.
  if ((run?.steps.length ?? 0) < 2 && status.pending) {
    await nextStep(FIRST_STEP_WAIT_MS);
    if (((await currentRun())?.steps.length ?? 0) < 2) await nextStep(FIRST_STEP_WAIT_MS);
    run = await currentRun();
    status = refreshIfDue(Date.now());
  }
  if (!run && status.error) return { ok: false, error: status.error };
  return {
    ok: true,
    value: {
      product: id,
      frames: run ? ecmwfFrames(view, run.run, run.steps, nowMs, timeZone) : [],
      runTime: run?.run ?? null,
      attribution: ECMWF_ATTRIBUTION_HTML,
      pending: status.pending,
    },
  };
}
