import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { promisify } from "node:util";
import { deflate, inflate } from "node:zlib";
import { parseCcsdsGrib2 } from "../ccsds";
import {
  cropField,
  decodeStep,
  ECMWF_MAX_STEP,
  ECMWF_PARAMS,
  ECMWF_STORE_VERSION,
  ecmwfGrid,
  encodeStep,
  parseEcmwfIndex,
  ptypeCodes,
  recentEcmwfRuns,
  stepsToFetch,
  toMillimetres,
  type EcmwfParam,
  type EcmwfStep,
} from "../ecmwf";
import { fetchEcmwfField, fetchEcmwfIndex } from "./upstream";

/**
 * ECMWF precipitation, fetched by this server and kept on disk, one folder
 * per run: `<run>/<step>.bin`, each a deflated `encodeStep` of the fields cut
 * to the map.
 *
 * Like wind, nothing runs on a timer: each poll calls `refreshIfDue`, which at
 * most every ten minutes looks for a newer run and fetches the steps it still
 * needs, nearest first. Totals have to come from one run, so runs are never
 * mixed: the newest *complete* run (marked by `complete.json`, written last)
 * is the one shown, and a newer run being fetched replaces it only once all
 * its steps are in. Before any run is complete, the one being fetched is
 * shown as it fills in. Older runs are deleted once a newer one is complete.
 */

const DATA_ROOT = join(process.cwd(), ".outside", "ecmwf");
/** Files written by this version of the store; anything else under DATA_ROOT is stale. */
const DATA_DIR = join(DATA_ROOT, `v${ECMWF_STORE_VERSION}`);
/** How often a refresh may go back to ECMWF; polls in between just read the disk. */
const REFRESH_MS = 10 * 60_000;
/** Runs checked per refresh, newest first: a run is published about seven hours after its time. */
const CANDIDATE_RUNS = 3;
const COMPLETE = "complete.json";

const deflateAsync = promisify(deflate);
const inflateAsync = promisify(inflate);

const STEP_FILE = /^(\d{1,3})\.bin$/;
const RUN_DIR = /^\d{10}$/;

interface State {
  running: Promise<void> | null;
  lastStart: number;
  lastError: string | null;
  /** Called whenever a step is stored. */
  listeners: Set<() => void>;
}

// One per process, kept on globalThis so a dev-server reload of this module
// doesn't start a second refresh beside the first.
const g = globalThis as { __outsideEcmwf?: State };
const state: State = (g.__outsideEcmwf ??= { running: null, lastStart: 0, lastError: null, listeners: new Set() });

const runDir = (run: number) => join(DATA_DIR, String(run));

interface RunOnDisk {
  run: number;
  steps: number[];
  complete: boolean;
}

async function runsOnDisk(): Promise<RunOnDisk[]> {
  let names: string[];
  try {
    names = await readdir(DATA_DIR);
  } catch {
    return [];
  }
  const runs = await Promise.all(
    names
      .filter((name) => RUN_DIR.test(name))
      .map(async (name): Promise<RunOnDisk> => {
        const files = await readdir(join(DATA_DIR, name)).catch(() => [] as string[]);
        const steps = files.flatMap((f) => STEP_FILE.exec(f)?.[1] ?? []).map(Number).sort((a, b) => a - b);
        return { run: Number(name), steps, complete: files.includes(COMPLETE) };
      }),
  );
  return runs.sort((a, b) => b.run - a.run);
}

/** The run to show: the newest complete one, or failing that the newest with any steps. Null if there's none. */
export async function currentRun(): Promise<RunOnDisk | null> {
  const runs = await runsOnDisk();
  return runs.find((r) => r.complete) ?? runs.find((r) => r.steps.length > 0) ?? null;
}

/** One stored step, or null if it isn't on disk (never fetched, or its run was replaced). */
export async function readStep(run: number, step: number): Promise<EcmwfStep | null> {
  let bytes: Uint8Array;
  try {
    bytes = await readFile(join(runDir(run), `${step}.bin`));
  } catch {
    return null;
  }
  const { width, height } = ecmwfGrid();
  return decodeStep(new Uint8Array(await inflateAsync(bytes)), width * height);
}

export interface RefreshStatus {
  /** A refresh is running (or was just started): more steps may be on the way. */
  pending: boolean;
  /** Why the last refresh failed, if it did. */
  error: string | null;
}

/** Start a refresh unless one is running or one started within the last ten minutes. */
export function refreshIfDue(nowMs: number): RefreshStatus {
  if (!state.running && nowMs - state.lastStart >= REFRESH_MS) {
    state.lastStart = nowMs;
    state.running = refresh(nowMs)
      .catch((error: unknown) => {
        state.lastError = (error as Error).message;
        console.error(`[outside] ECMWF refresh failed: ${state.lastError}`);
      })
      .finally(() => {
        state.running = null;
        notify();
      });
  }
  return { pending: state.running !== null, error: state.lastError };
}

/** Resolves when the next step is stored or the refresh ends — or after `ms`. */
export function nextStep(ms: number): Promise<void> {
  if (!state.running) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      state.listeners.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    state.listeners.add(done);
  });
}

function notify(): void {
  for (const listener of [...state.listeners]) listener();
}

/**
 * The newest run ECMWF has finished, or null if none of the last few has. The
 * portal publishes a run's steps in order, so the last step's index existing
 * means they all do.
 */
async function newestRun(nowMs: number): Promise<number | null> {
  for (const run of recentEcmwfRuns(nowMs, CANDIDATE_RUNS)) {
    if ((await fetchEcmwfIndex(run, ECMWF_MAX_STEP)) !== null) return run;
  }
  return null;
}

async function refresh(nowMs: number): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  // Files written by an older store would be read as they are, so they go first.
  for (const name of await readdir(DATA_ROOT)) {
    if (join(DATA_ROOT, name) !== DATA_DIR) await rm(join(DATA_ROOT, name), { recursive: true, force: true });
  }

  const run = await newestRun(nowMs);
  const errors: string[] = [];
  if (run !== null) {
    const dir = runDir(run);
    await mkdir(dir, { recursive: true });
    const onDisk = (await runsOnDisk()).find((r) => r.run === run);
    const have = new Set(onDisk?.steps ?? []);
    const wanted = stepsToFetch(run, nowMs);
    for (const step of wanted) {
      if (have.has(step)) continue;
      try {
        await withRetries(() => storeStep(run, step));
        have.add(step);
        notify();
      } catch (error) {
        const message = (error as Error).message;
        errors.push(message);
        console.error(`[outside] ECMWF ${new Date(run * 1000).toISOString()} step ${step} failed: ${message}`);
      }
      await nextTurn();
    }
    if (!onDisk?.complete && wanted.every((step) => have.has(step))) {
      await writeAtomic(dir, COMPLETE, JSON.stringify({ steps: wanted, at: new Date(nowMs).toISOString() }));
    }
  }

  // Runs older than the newest complete one go, and so do unfinished runs older than the one fetched.
  const runs = await runsOnDisk();
  const newestComplete = runs.find((r) => r.complete)?.run ?? 0;
  for (const r of runs) {
    if (r.run < newestComplete || (!r.complete && run !== null && r.run < run)) {
      await rm(runDir(r.run), { recursive: true, force: true });
    }
  }

  if (run === null && runs.every((r) => r.steps.length === 0)) throw new Error("no ECMWF run is published yet");
  state.lastError = errors.length > 0 && (await currentRun()) === null ? errors[0] : null;
}

/** Fetch one step's fields, cut them to the map and write them. */
async function storeStep(run: number, step: number): Promise<void> {
  const index = await fetchEcmwfIndex(run, step);
  if (index === null) throw new Error("its index isn't published");
  const ranges = parseEcmwfIndex(index, step);
  // One field at a time: the portal drops connections when asked for several at once.
  const fields = {} as Record<EcmwfParam, Float32Array>;
  for (const param of ECMWF_PARAMS) fields[param] = cropField(parseCcsdsGrib2(await fetchEcmwfField(run, step, ranges[param])));
  const bytes = encodeStep({ tp: toMillimetres(fields.tp), sf: toMillimetres(fields.sf), ptype: ptypeCodes(fields.ptype) });
  await writeAtomic(runDir(run), `${step}.bin`, await deflateAsync(bytes));
}

/** Waits before each retry of a step: the portal's dropped connections usually clear within seconds. */
const RETRY_WAITS_MS = [2_000, 8_000];

async function withRetries<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= RETRY_WAITS_MS.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_WAITS_MS[attempt]));
    }
  }
}

async function writeAtomic(dir: string, name: string, data: Uint8Array | string): Promise<void> {
  const tmp = join(dir, `.tmp-${name}`);
  await writeFile(tmp, data);
  await rename(tmp, join(dir, name));
}
