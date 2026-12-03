import type { BlendDay } from "./types";

/**
 * How much fresh snow a ski day gets: what falls from 4 PM the day before,
 * overnight, and on through the lifts' hours until 4 PM. A morning that wakes
 * up to a foot and a day that dumps while the lifts run are both powder days.
 */
export type FreshLevel = "powder" | "coating" | "dusting";

/** Local hour bounding the window: 4 PM the day before, to 4 PM. */
export const WINDOW_HOUR = 16;
/** When the lifts open: snow before it is overnight, after it falls on the ski day. */
export const LIFTS_OPEN_HOUR = 9;

/** Least fresh snow, inches, for each level. */
export const POWDER_IN = 3;
export const COATING_IN = 1;
export const DUSTING_IN = 0.25;

export interface FreshSnow {
  /** Inches from 4 PM the day before to 4 PM, mix left out. */
  inches: number;
  /** Of those, 4 PM the day before to 9 AM, and 9 AM to 4 PM. */
  overnightIn: number;
  duringIn: number;
  level: FreshLevel | null;
}

/**
 * The highlight for fresh snow, shared by the forecast's rows and the list's
 * 24-hour tag: a powder day gets an orange wash and edge, a coating just the
 * edge at half strength. A dusting stays plain, or a snowy week would light
 * up every row.
 */
export function freshHighlight(level: FreshLevel | null): string {
  if (level === "powder") return "bg-powder/10 shadow-[inset_3px_0_0_var(--color-powder)]";
  if (level === "coating") return "shadow-[inset_2px_0_0_color-mix(in_oklab,var(--color-powder)_55%,transparent)]";
  return "";
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function freshLevel(inches: number): FreshLevel | null {
  if (inches >= POWDER_IN) return "powder";
  if (inches >= COATING_IN) return "coating";
  if (inches >= DUSTING_IN) return "dusting";
  return null;
}

/**
 * The fresh snow of `days[i]`'s ski day. Days run 6 AM to 6 AM, so the window
 * is the previous day's hours from 4 PM on plus this day's 6 AM to 4 PM. The
 * first row has no day before it, so it counts only what's still to come;
 * a row that is a night alone has no ski day, and gets null. Snow mixed with
 * rain or ice is left out: it sets up as crust, not powder.
 */
export function freshSnow(days: BlendDay[], i: number): FreshSnow | null {
  const day = days[i];
  if (!day) return null;
  const evening = (days[i - 1]?.hours ?? []).filter((h) => h.hour >= WINDOW_HOUR || h.hour < 6);
  const skiDay = day.hours.filter((h) => h.hour >= 6 && h.hour < WINDOW_HOUR);
  if (skiDay.length === 0) return null;
  const total = (hours: typeof evening) => hours.reduce((sum, h) => sum + (h.kind === "mix" ? 0 : h.snowIn), 0);
  const overnight = total([...evening, ...skiDay.filter((h) => h.hour < LIFTS_OPEN_HOUR)]);
  const during = total(skiDay.filter((h) => h.hour >= LIFTS_OPEN_HOUR));
  const inches = round1(overnight + during);
  return { inches, overnightIn: round1(overnight), duringIn: round1(during), level: freshLevel(inches) };
}

const NAMES: Record<FreshLevel, string> = { powder: "Powder day", coating: "Fresh coating", dusting: "Light dusting" };

const inch = (n: number) => `${n}″`;

/**
 * When the fresh snow comes, for a day that gets any: "Powder day: 5″
 * overnight, then 3″ more while the lifts run". A share too small to matter
 * (under a third of an inch, or under a sixth of the whole) goes unmentioned.
 */
export function freshLine(fresh: FreshSnow | null): string | null {
  if (!fresh?.level) return null;
  const counts = (part: number) => part >= Math.max(0.3, fresh.inches / 6);
  const night = counts(fresh.overnightIn);
  const day = counts(fresh.duringIn);
  const name = NAMES[fresh.level];
  if (night && day) return `${name}: ${inch(fresh.overnightIn)} overnight, then ${inch(fresh.duringIn)} more while the lifts run (9 AM–4 PM)`;
  if (day) return `${name}: about ${inch(fresh.inches)} falling while the lifts run (9 AM–4 PM)`;
  return `${name}: about ${inch(fresh.inches)} overnight, fresh by the 9 AM open`;
}

export const freshName = (level: FreshLevel) => NAMES[level];
