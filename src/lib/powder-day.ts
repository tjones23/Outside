import { hourPhase, TRACE_IN } from "./precip-tier";
import type { BlendDay, BlendHour } from "./types";

/**
 * How much fresh snow a ski day gets: what falls from 4 PM the day before,
 * overnight, and on through the lifts' hours until 4 PM. A morning that wakes
 * up to a foot and a day that dumps while the lifts run are both powder days.
 */
export type FreshLevel = "powder" | "coating" | "dusting";

/**
 * What the snow will ski like, which inches alone don't say:
 * - `powder`: light, dry snow, the real money: deep turns in the trees.
 * - `heavy`: wet, dense snow: grooms up great, but too thick for deep turns.
 * - `crust`: rain since the day before, with too little snow over it: firm and icy.
 * - `rain`: rain while the lifts run: wet, sticky, getting worse by the hour.
 */
export type SnowQuality = "powder" | "heavy" | "crust" | "rain";

/** Local hour bounding the window: 4 PM the day before, to 4 PM. */
export const WINDOW_HOUR = 16;
/** When the lifts open: snow before it is overnight, after it falls on the ski day. */
export const LIFTS_OPEN_HOUR = 9;
/** When the day before starts counting for rain: its own lifts' morning. */
const DAY_START_HOUR = 6;

/** Least fresh snow, inches, for each level. */
export const POWDER_IN = 3;
export const COATING_IN = 1;
export const DUSTING_IN = 0.25;

/** Rain, inches of water, that changes the day: a few hours of drizzle or more. */
export const RAIN_IN = 0.05;
/** Fresh snow over a rain crust, inches, that buries it: you ski the new snow, not the ice. */
export const BURY_IN = 6;

/** The hours a ski day's verdict looks at, in three stretches. */
export interface FreshWindow {
  /** The day before, 6 AM–4 PM: rain here freezes into the base. Empty for the forecast's first day. */
  before: BlendHour[];
  /** 4 PM the day before to the 9 AM open. */
  overnight: BlendHour[];
  /** While the lifts run, 9 AM–4 PM. */
  during: BlendHour[];
}

export interface FreshSnow {
  /** Inches from 4 PM the day before to 4 PM, mix left out. */
  inches: number;
  /** Of those, 4 PM the day before to 9 AM, and 9 AM to 4 PM. */
  overnightIn: number;
  duringIn: number;
  /** Of those, light dry snow and heavy wet snow. */
  powderIn: number;
  heavyIn: number;
  /** Rain (and the rain in a mix), inches of water: the day before through the open, and while the lifts run. */
  rainBeforeIn: number;
  rainDuringIn: number;
  /** Snow since the last rain before the open, through 4 PM, inches: what covers a crust. Equals `inches` with no rain. */
  coverIn: number;
  /** Whether it freezes, 32 °F or colder, from the last rain to the open: ice rather than slush. */
  refreezes: boolean;
  /** Whether the rain while the lifts run falls at 32 °F or colder: sleet and freezing rain, not rain. */
  rainFreezes: boolean;
  /** Heavy snow that fell first, under powder: right side up, not upside down. Null without both. */
  rightSideUp: boolean | null;
  level: FreshLevel | null;
  quality: SnowQuality | null;
  window: FreshWindow;
}

/**
 * The highlight for a ski day, shared by the forecast's rows and the list's
 * 24-hour tag. A powder day gets an orange wash and edge, a coating of
 * powder the edge at half strength. Heavy snow gets the heavy-snow blue
 * edge, rain a rain edge and a crust a dim one, so a deep day of the wrong
 * snow doesn't look like the real thing. A dusting stays plain, or a snowy
 * week would light up every row.
 */
export function freshHighlight(level: FreshLevel | null, quality: SnowQuality | null = "powder"): string {
  if (quality === "rain") return "shadow-[inset_3px_0_0_var(--color-rain)]";
  if (quality === "crust") return "shadow-[inset_3px_0_0_var(--color-muted-dim)]";
  if (quality === "heavy") {
    if (level === "powder") return "bg-snow-heavy/10 shadow-[inset_3px_0_0_var(--color-snow-heavy)]";
    if (level === "coating") return "shadow-[inset_2px_0_0_color-mix(in_oklab,var(--color-snow-heavy)_55%,transparent)]";
    return "";
  }
  if (level === "powder") return "bg-powder/10 shadow-[inset_3px_0_0_var(--color-powder)]";
  if (level === "coating") return "shadow-[inset_2px_0_0_color-mix(in_oklab,var(--color-powder)_55%,transparent)]";
  return "";
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

export function freshLevel(inches: number): FreshLevel | null {
  if (inches >= POWDER_IN) return "powder";
  if (inches >= COATING_IN) return "coating";
  if (inches >= DUSTING_IN) return "dusting";
  return null;
}

/** Snow that counts as fresh: anything but a mix, which sets up as crust. */
const freshIn = (h: BlendHour) => (h.kind === "mix" ? 0 : h.snowIn);
/**
 * Rain that counts: an hour that's rain, or a mix. A snowy hour with a little
 * water left over (under the blend's mix share) is still snow on the hill.
 */
const rainIn = (h: BlendHour) => (hourPhase(h) === "snow" ? 0 : h.rainIn >= TRACE_IN ? h.rainIn : 0);
const sum = (hours: BlendHour[], f: (h: BlendHour) => number) => hours.reduce((s, h) => s + f(h), 0);

/** The real money: a powder day's depth of light, dry snow, with no rain to spoil it. */
export const isPowderDay = (fresh: FreshSnow | null) => fresh?.level === "powder" && fresh.quality === "powder";

/**
 * The fresh snow of `days[i]`'s ski day, and what it'll ski like. Days run
 * 6 AM to 6 AM, so the window is the previous day's hours from 4 PM on plus
 * this day's 6 AM to 4 PM; the previous day's 6 AM–4 PM counts too, for rain.
 * The first row has no day before it, so it counts only what's still to come;
 * a row that is a night alone has no ski day, and gets null.
 *
 * Rain while the lifts run makes it a rain day, whatever fell overnight.
 * Rain the day before or overnight leaves a crust, unless a good depth of
 * snow (`BURY_IN`) has fallen since. Otherwise fresh snow is powder or heavy
 * by which there's more of.
 */
export function freshSnow(days: BlendDay[], i: number): FreshSnow | null {
  const day = days[i];
  if (!day) return null;
  const prev = days[i - 1]?.hours ?? [];
  const before = prev.filter((h) => h.hour >= DAY_START_HOUR && h.hour < WINDOW_HOUR);
  const evening = prev.filter((h) => h.hour >= WINDOW_HOUR || h.hour < DAY_START_HOUR);
  const skiDay = day.hours.filter((h) => h.hour >= DAY_START_HOUR && h.hour < WINDOW_HOUR);
  if (skiDay.length === 0) return null;
  const overnight = [...evening, ...skiDay.filter((h) => h.hour < LIFTS_OPEN_HOUR)];
  const during = skiDay.filter((h) => h.hour >= LIFTS_OPEN_HOUR);
  const fresh = [...overnight, ...during];

  const overnightIn = sum(overnight, freshIn);
  const duringIn = sum(during, freshIn);
  const inches = round1(overnightIn + duringIn);
  const powderIn = sum(fresh, (h) => (h.kind === "heavy" ? 0 : freshIn(h)));
  const heavyIn = sum(fresh, (h) => (h.kind === "heavy" ? h.snowIn : 0));

  // Rain from the day before's morning to the open, and what's fallen on it since.
  const leadUp = [...before, ...overnight];
  const rainBeforeIn = sum(leadUp, rainIn);
  const lastRain = leadUp.findLastIndex((h) => rainIn(h) > 0);
  const since = lastRain < 0 ? fresh : [...leadUp.slice(lastRain + 1), ...during];
  const coverIn = round1(sum(since, freshIn));
  const freezing = (h: BlendHour) => h.tempF !== null && h.tempF <= 32;
  const refreezes = lastRain >= 0 && leadUp.slice(lastRain).some(freezing);
  const rainDuringIn = sum(during, rainIn);
  const rainyHours = during.filter((h) => rainIn(h) > 0);
  const rainFreezes = rainyHours.length > 0 && rainyHours.every(freezing);

  // Heavy first and powder on top skis right side up; the other way round, upside down.
  const meanHour = (kind: "powder" | "heavy") => {
    let w = 0;
    let t = 0;
    fresh.forEach((h, k) => {
      const v = kind === "heavy" ? (h.kind === "heavy" ? h.snowIn : 0) : h.kind === "heavy" ? 0 : freshIn(h);
      w += v;
      t += v * k;
    });
    return t / w;
  };
  const both = powderIn >= COATING_IN && heavyIn >= COATING_IN;
  const rightSideUp = both ? meanHour("heavy") < meanHour("powder") : null;

  const level = freshLevel(inches);
  let quality: SnowQuality | null = null;
  if (rainDuringIn >= RAIN_IN) quality = "rain";
  else if (rainBeforeIn >= RAIN_IN && coverIn < BURY_IN) quality = "crust";
  else if (level) quality = heavyIn > powderIn ? "heavy" : "powder";

  return {
    inches,
    overnightIn: round1(overnightIn),
    duringIn: round1(duringIn),
    powderIn: round1(powderIn),
    heavyIn: round1(heavyIn),
    rainBeforeIn: round2(rainBeforeIn),
    rainDuringIn: round2(rainDuringIn),
    coverIn,
    refreezes,
    rainFreezes,
    rightSideUp,
    level,
    quality,
    window: { before, overnight, during },
  };
}

const NAMES: Record<FreshLevel, string> = { powder: "Powder day", coating: "Fresh coating", dusting: "Light dusting" };

/** A short tag for a row, where the day's snow is worth calling out. */
export function qualityBadge(fresh: FreshSnow | null): { label: string; quality: SnowQuality } | null {
  if (!fresh?.quality) return null;
  if (fresh.quality === "rain") return { label: fresh.rainFreezes ? "Sleet" : "Rain", quality: "rain" };
  if (fresh.quality === "crust") return { label: "Icy", quality: "crust" };
  if (fresh.level !== "powder") return null;
  return fresh.quality === "heavy" ? { label: "Groomers", quality: "heavy" } : { label: "Powder", quality: "powder" };
}

const inch = (n: number) => `${n}″`;
const water = (n: number) => `${n.toFixed(2).replace(/^0/, "")}″`;

/** The name a day goes by: its level for powder, or what's wrong with it. */
export function freshTitle(fresh: FreshSnow): string | null {
  if (fresh.quality === "rain") return fresh.rainFreezes ? "Sleet and freezing rain" : "Rain on the hill";
  if (fresh.quality === "crust") return fresh.refreezes ? "Icy rain crust" : "Rain-soaked";
  if (!fresh.level) return null;
  if (fresh.quality === "heavy") return fresh.level === "powder" ? "Heavy, wet snow" : "Wet coating";
  return NAMES[fresh.level];
}

/** When the fresh snow comes: "5″ overnight, then 3″ more while the lifts run (9 AM–4 PM)". */
function when(fresh: FreshSnow): string {
  const counts = (part: number) => part >= Math.max(0.3, fresh.inches / 6);
  const night = counts(fresh.overnightIn);
  const day = counts(fresh.duringIn);
  if (night && day) return `${inch(fresh.overnightIn)} overnight, then ${inch(fresh.duringIn)} more while the lifts run (9 AM–4 PM)`;
  if (day) return `about ${inch(fresh.inches)} falling while the lifts run (9 AM–4 PM)`;
  return `about ${inch(fresh.inches)} overnight, fresh by the 9 AM open`;
}

/**
 * The headline for a day with fresh snow or rain that matters: "Powder day:
 * 5″ overnight, then 3″ more while the lifts run (9 AM–4 PM)". A share too
 * small to matter (under a third of an inch, or under a sixth of the whole)
 * goes unmentioned.
 */
export function freshLine(fresh: FreshSnow | null): string | null {
  if (!fresh) return null;
  const title = freshTitle(fresh);
  if (!title) return null;
  if (fresh.quality === "rain") {
    return `${title}: ${water(fresh.rainDuringIn)} of ${fresh.rainFreezes ? "ice" : "rain"} while the lifts run (9 AM–4 PM)`;
  }
  if (fresh.quality === "crust") {
    const snowOnTop = fresh.coverIn >= DUSTING_IN ? `, then only ${inch(fresh.coverIn)} of snow on top` : " and no new snow to cover it";
    return `${title}: ${water(fresh.rainBeforeIn)} of rain since yesterday morning${snowOnTop}`;
  }
  return `${title}: ${when(fresh)}`;
}

/** What the day will ski like, in a sentence: the reason behind the headline. */
export function qualityNote(fresh: FreshSnow | null): string | null {
  if (!fresh?.quality) return null;
  switch (fresh.quality) {
    case "rain":
      if (fresh.rainFreezes) return `Sleet and freezing rain glaze the snow: icy, crusty and miserable.`;
      return fresh.inches >= COATING_IN
        ? `Whatever snow there is will be soaked and sticky by the afternoon; get it early or stay home.`
        : `Wet, heavy and slushy all over, with flat light. Not much worth skiing.`;
    case "crust":
      return fresh.refreezes
        ? `Rain then a freeze sets the snow up as a hard, icy crust: edges, not powder skis.`
        : `It stays above freezing after the rain, so the snow is wet and slushy rather than frozen.`;
    case "heavy":
      return fresh.level === "powder"
        ? `Dense, wet snow (under 10.5:1). Grooms up great and fills in the base, but it's too thick for knee-deep turns in the trees.`
        : `Dense, wet snow: freshens the groomers, not much more.`;
    case "powder": {
      const crust = fresh.rainBeforeIn >= RAIN_IN ? ` It buries yesterday's rain crust, ${inch(fresh.coverIn)} deep.` : "";
      const stack =
        fresh.rightSideUp === null
          ? ""
          : fresh.rightSideUp
            ? ` Heavy snow first, then ${inch(fresh.powderIn)} of light snow on top: right side up, the best kind.`
            : ` Light snow first, then ${inch(fresh.heavyIn)} of heavy snow on top: upside down, so it skis thicker than it looks.`;
      if (fresh.level !== "powder") return `Light, dry snow.${crust}${stack}`;
      const deep = fresh.powderIn >= 8 ? "Deep, light, dry snow: the real money. Head for the trees." : "Light, dry snow: the real money.";
      return `${deep}${crust}${stack}`;
    }
  }
}

export const freshName = (level: FreshLevel) => NAMES[level];
