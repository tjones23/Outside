/**
 * Wolf Creek's snow report page: each day's report as label/value rows
 * (`snow-report-left-text` / `snow-report-right-text`), newest first.
 * Wolf Creek reports how many lifts run and what share of the mountain is
 * open, not lift by lift or run by run, so its terrain is those figures.
 */
import {
  hour24,
  htmlText,
  monthIndex,
  num,
  zonedTime,
  type SnowReport,
  type TerrainStatus,
} from "./resort-conditions";

export const WOLF_CREEK_URL = "https://wolfcreekski.com/wcs-snow-report/";

/** The newest report's rows, label → value text. Throws when the page has none. */
export function wolfCreekRows(html: string): Map<string, string> {
  const start = html.indexOf("snow-report-parent");
  if (start < 0) throw new Error("no snow report on the page");
  const next = html.indexOf("snow-report-parent", start + 1);
  const block = html.slice(start, next > 0 ? next : undefined);
  const rows = new Map<string, string>();
  const re =
    // A label is plain text, so a section heading with no value beside it
    // ("Current Conditions:") can't run on into the next row's label.
    /class="[^"]*snow-report-left-text[^"]*"[^>]*>((?:[^<]|<br\s*\/?>)*)<\/div>\s*<div[^>]*class="[^"]*snow-report-right-text[^"]*"[^>]*>([\s\S]*?)<\/div>/g;
  for (const m of block.matchAll(re)) {
    const label = htmlText(m[1]).replace(/:$/, "");
    if (label && !rows.has(label)) rows.set(label, htmlText(m[2]));
  }
  const updated = /Updated:\s*(?:&nbsp;|\s)*<span[^>]*>([^<]*)<\/span>/.exec(block);
  if (updated) rows.set("Updated", htmlText(updated[1]));
  return rows;
}

/** "Dec 01, 2026 - 07:12" in the resort's zone → epoch ms. */
export function parseWolfCreekTime(v: string | undefined, timeZone: string): number | null {
  const m = v ? /([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s*-\s*(\d{1,2}):(\d{2})\s*([ap]m)?/i.exec(v) : null;
  if (!m || monthIndex(m[1]) < 0) return null;
  const [hour, minute] = m[6] ? hour24(m[4], m[5], m[6]) : [Number(m[4]), Number(m[5])];
  return zonedTime(Number(m[3]), monthIndex(m[1]), Number(m[2]), hour, minute, timeZone);
}

const get = (rows: Map<string, string>, label: string) => num(rows.get(label));

export function parseWolfCreekSnow(html: string, timeZone: string): SnowReport {
  const rows = wolfCreekRows(html);
  // "Packed Powder/Powder with excellent early season conditions. Expect …" → its first sentence.
  const surface = rows.get("Surface Conditions")?.split(/\.\s/)[0]?.replace(/\.$/, "") || null;
  const mid = get(rows, "Midway Snow Depth");
  const summit = get(rows, "Summit Snow Depth");
  return {
    conditions: surface,
    overnightIn: null,
    day1In: get(rows, "24 hours"),
    day2In: get(rows, "48 hours"),
    day7In: get(rows, "7 days"),
    // Wolf Creek gives midway and summit depths; shown as a range, like a base-to-summit one.
    baseIn: mid ?? summit,
    baseHighIn: mid !== null && summit !== null && summit !== mid ? summit : null,
    seasonIn: get(rows, "Snowfall YTD"),
    updatedAt: parseWolfCreekTime(rows.get("Updated"), timeZone),
  };
}

export function parseWolfCreekTerrain(html: string, timeZone: string): TerrainStatus {
  const rows = wolfCreekRows(html);
  const percent = get(rows, "Percentage Open");
  // "Number of Lifts" is the lifts running today (the page's "lifts open"
  // tile shows the same figure); Wolf Creek gives no total beside it.
  const liftsOpen = get(rows, "Number of Lifts");
  if (percent === null && liftsOpen === null) throw new Error("no terrain figures on the page");
  return {
    asOf: parseWolfCreekTime(rows.get("Updated"), timeZone),
    lifts: [],
    trails: [],
    reported: liftsOpen !== null ? { liftsOpen, lifts: null, trailsOpen: null, trails: null } : null,
    openPercent: percent,
  };
}
