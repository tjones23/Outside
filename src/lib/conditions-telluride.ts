/**
 * Telluride's snow report page, rendered on the server by its WordPress
 * snow-report plugin (`tsr-report-*` classes): snow figures, a lift table,
 * and trails grouped under the lift that serves them. There's no feed
 * behind it, so this reads the markup — kept to the plugin's own class
 * names, which have held since 2022.
 */
import {
  hour24,
  htmlText,
  monthIndex,
  num,
  zonedTime,
  type Difficulty,
  type Lift,
  type LiftStatus,
  type SnowReport,
  type TerrainStatus,
  type Trail,
} from "./resort-conditions";

export const TELLURIDE_URL = "https://tellurideskiresort.com/snow-report/";

/** The plugin's block, or a throw when the page doesn't have it. */
function reportBlock(html: string): string {
  const start = html.indexOf('id="tsr-report-app"');
  if (start < 0) throw new Error("no snow report on the page");
  return html.slice(start);
}

/** The number in the <strong> after a label: `<span>Snow depth</span> <span><strong>20"</strong>`. */
function figure(block: string, label: string): number | null {
  const re = new RegExp(`<span>\\s*${label}\\s*</span>\\s*<span>\\s*<strong>([^<]*)</strong>`, "i");
  const m = re.exec(block);
  return m ? num(m[1]) : null;
}

/** "Last Updated: December 1, 2026 at 9:17am" in the resort's zone → epoch ms. */
export function parseTellurideUpdated(html: string, timeZone: string): number | null {
  const m = /Last Updated:\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s+at\s+(\d{1,2}):(\d{2})\s*([ap])\.?m/i.exec(html);
  if (!m || monthIndex(m[1]) < 0) return null;
  const [hour, minute] = hour24(m[4], m[5], m[6]);
  return zonedTime(Number(m[3]), monthIndex(m[1]), Number(m[2]), hour, minute, timeZone);
}

export function parseTellurideSnow(html: string, timeZone: string): SnowReport {
  const block = reportBlock(html);
  const condition = /<strong>\s*Current snow condition\s*<\/strong>\s*<\/span>\s*(?:<br\s*\/?>)?\s*<span>([^<]*)<\/span>/i.exec(block);
  return {
    conditions: condition ? htmlText(condition[1]) || null : null,
    overnightIn: figure(block, "Snow overnight"),
    day1In: figure(block, "Last 24 hours"),
    day2In: figure(block, "Last 48 hours"),
    day7In: figure(block, "Last 7 days"),
    baseIn: figure(block, "Snow depth"),
    baseHighIn: null,
    seasonIn: figure(block, "Season total"),
    updatedAt: parseTellurideUpdated(html, timeZone),
  };
}

const LIFT_ICON: Record<string, LiftStatus> = { open: "open", hold: "hold", closed: "closed" };

const DIFFICULTY: Record<string, Difficulty> = {
  novice: "green",
  advanced_novice: "green",
  intermediate: "blue",
  advanced_intermediate: "blue-black",
  expert: "black",
  extreme: "double-black",
};

/** "9:00am - 4:00pm" → "9:00 AM–4:00 PM". */
function hours(text: string): string | null {
  const m = /(\d{1,2}):(\d{2})\s*([ap])m?\s*-\s*(\d{1,2}):(\d{2})\s*([ap])m?/i.exec(text);
  if (!m) return text || null;
  return `${Number(m[1])}:${m[2]} ${m[3].toUpperCase()}M–${Number(m[4])}:${m[5]} ${m[6].toUpperCase()}M`;
}

export function parseTellurideTerrain(html: string, timeZone: string): TerrainStatus {
  const block = reportBlock(html);

  const table = /<table id="tsr-report-app-lift-table">([\s\S]*?)<\/table>/.exec(block);
  if (!table) throw new Error("no lift table on the page");
  const lifts: Lift[] = [];
  for (const row of table[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => c[1]);
    if (cells.length < 3) continue;
    const icon = /tsr-report-app-icon-([a-z]+)/.exec(cells[0]);
    const name = htmlText(cells[1]);
    if (!name) continue;
    lifts.push({
      name,
      status: (icon && LIFT_ICON[icon[1]]) ?? "closed",
      type: null,
      area: htmlText(cells[2]) || null,
      hours: cells[3] ? hours(htmlText(cells[3])) : null,
      waitMinutes: null,
    });
  }

  // Trails sit under the lift that serves them; a run served by two lifts is
  // listed twice, so keep its first.
  const trails: Trail[] = [];
  const seen = new Set<string>();
  const groups = block.split('<div class="tsr-report-app-trail-list-lift">').slice(1);
  for (const group of groups) {
    const lift = /<h4>([\s\S]*?)<span/.exec(group);
    const area = lift ? htmlText(lift[1]) : "";
    const runs = group.matchAll(
      // The plugin breaks these attributes over lines; allow any whitespace between them.
      /<p\s+class="tsr-report-app-trail-list-trail"\s+data-level="([^"]*)"\s+data-groomed="(\d)"\s+data-hold="(\d)"\s+data-closed="(\d)"\s*>\s*<span[^>]*><\/span>\s*<span>([\s\S]*?)<\/span>/g,
    );
    for (const [, level, groomed, hold, closed, rawName] of runs) {
      const name = htmlText(rawName);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      trails.push({
        name,
        area,
        difficulty: DIFFICULTY[level] ?? "other",
        open: closed === "0" && hold === "0",
        groomed: groomed === "1",
      });
    }
  }

  const count = (label: string) => {
    // The totals sit in the page's summary tiles, outside the report block.
    const m = new RegExp(`<span>(\\d+)<span>/(\\d+)</span>\\s*<p>${label}</p>`).exec(html);
    return m ? [Number(m[1]), Number(m[2])] : null;
  };
  const l = count("lifts open");
  const t = count("trails open");
  const reported = l && t ? { liftsOpen: l[0], lifts: l[1], trailsOpen: t[0], trails: t[1] } : null;

  return { asOf: parseTellurideUpdated(html, timeZone), lifts, trails, reported };
}
