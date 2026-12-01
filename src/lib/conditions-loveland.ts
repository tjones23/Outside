/**
 * Loveland's two server-rendered pages: the snow report (the morning's
 * figures and its own open counts) and the trail and lift report (a
 * TablePress table per lift, "Chet's Dream - OPEN", with icon images for
 * each run's difficulty, status and grooming). No feed sits behind either,
 * so this reads the markup — kept to the report's own class names and
 * icon file names.
 *
 * Loveland notes on the trail report that it "is not updated for daily
 * closures/holds", so the open counts come from the snow report.
 */
import {
  hour24,
  htmlText,
  monthIndex,
  num,
  zonedTime,
  type Difficulty,
  type Lift,
  type SnowReport,
  type TerrainStatus,
  type Trail,
} from "./resort-conditions";

export const LOVELAND_SNOW_URL = "https://skiloveland.com/snow-report/";
export const LOVELAND_TERRAIN_URL = "https://skiloveland.com/trail-lift-report/";

/** The figure in the `<h1>` above a label: `<h1><span …>19" </span></h1> <h5><strong>TOTAL</strong></h5>`. */
function figure(html: string, label: string): number | null {
  const re = new RegExp(`<h1>\\s*<span[^>]*>([^<]*)</span>\\s*</h1>\\s*<h5>\\s*<strong>\\s*${label}\\s*</strong>`, "i");
  const m = re.exec(html);
  return m ? num(m[1]) : null;
}

/** "6:00 AM REPORT – December 1, 2026" in the resort's zone → epoch ms. */
export function parseLovelandStamp(html: string, timeZone: string): number | null {
  const m = /(\d{1,2}):(\d{2})\s*([AP])M\s+REPORT\s*(?:&#8211;|–|-)\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/i.exec(html);
  if (!m || monthIndex(m[4]) < 0) return null;
  const [hour, minute] = hour24(m[1], m[2], m[3]);
  return zonedTime(Number(m[6]), monthIndex(m[4]), Number(m[5]), hour, minute, timeZone);
}

export function parseLovelandSnow(html: string, timeZone: string): SnowReport {
  if (!/class="report-8am"/.test(html)) throw new Error("no snow report on the page");
  return {
    // Loveland reports no surface summary, overnight or 7-day figure.
    conditions: null,
    overnightIn: null,
    day1In: figure(html, "24 HOUR"),
    day2In: figure(html, "48 HOUR"),
    day7In: null,
    baseIn: figure(html, "MID-MTN"),
    baseHighIn: null,
    seasonIn: figure(html, "TOTAL"),
    updatedAt: parseLovelandStamp(html, timeZone),
  };
}

const DIFFICULTY: Record<string, Difficulty> = {
  icon_beginner: "green",
  icon_more_difficult: "blue",
  icon_most_difficult: "black",
  icon_expert: "double-black",
  icon_terrainpark: "park",
};

/** The image file named in a cell, without its extension: "icon_open". */
const icon = (cell: string) => /\/([a-z_]+)\.png"/.exec(cell)?.[1] ?? null;

/** The trail report's lifts and runs, with the snow report's own open counts. */
export function parseLovelandTerrain(terrainHtml: string, snowHtml: string, timeZone: string): TerrainStatus {
  const lifts: Lift[] = [];
  const trails: Trail[] = [];
  const sections = terrainHtml.split(/<h2 id="tablepress-\d+-name"[^>]*>/).slice(1);
  if (sections.length === 0) throw new Error("no lift tables on the page");

  for (const section of sections) {
    const heading = htmlText(section.slice(0, section.indexOf("</h2>")));
    // "Lift 7 -OPEN", "PTARMIGAN LIFT - CLOSED"
    const m = /^(.*?)\s*-\s*(OPEN|CLOSED|ON HOLD|HOLD)\s*$/i.exec(heading);
    const raw = (m ? m[1] : heading).trim();
    // One heading is in capitals ("PTARMIGAN LIFT"); match the others.
    const name = raw === raw.toUpperCase() ? raw.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : raw;
    if (!name) continue;
    const status = m && /open/i.test(m[2]) ? "open" : m && /hold/i.test(m[2]) ? "hold" : "closed";
    lifts.push({ name, status, type: null, area: null, hours: null, waitMinutes: null });

    const table = section.slice(0, section.indexOf("</table>"));
    for (const row of table.matchAll(/<tr class="row-\d+">([\s\S]*?)<\/tr>/g)) {
      const cells = [...row[1].matchAll(/<td class="column-(\d)">([\s\S]*?)<\/td>/g)].map((c) => c[2]);
      const trailName = cells[2] ? htmlText(cells[2]) : "";
      if (!trailName) continue; // the spacer row each table ends with
      trails.push({
        name: trailName,
        area: name,
        difficulty: DIFFICULTY[icon(cells[0]) ?? ""] ?? "other",
        open: icon(cells[1]) === "icon_open",
        groomed: icon(cells[3] ?? "") === "grooming",
      });
    }
  }

  const count = (cls: string, label: string) => {
    const m = new RegExp(`class="${cls}"[^>]*>\\s*(\\d+)\\s*</span>\\s*</h1>\\s*<h5>\\s*<strong>\\s*of\\s+([\\d,]+)\\s+${label}`, "i").exec(snowHtml);
    return m ? [Number(m[1]), Number(m[2].replace(/,/g, ""))] : null;
  };
  const l = count("lifts-total", "LIFTS");
  const t = count("trails-total", "TRAILS");
  const reported = l && t ? { liftsOpen: l[0], lifts: l[1], trailsOpen: t[0], trails: t[1] } : null;

  return { asOf: parseLovelandStamp(snowHtml, timeZone), lifts, trails, reported };
}
