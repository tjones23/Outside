/**
 * Powderhorn's conditions page, rendered on the server by its site plugin
 * (`pgri-*` classes): snow figures, a lift list by area, and a grooming
 * report with every run's difficulty and status. There's no public feed
 * behind it, so this reads the markup, kept to the plugin's class names.
 *
 * Before the season's first report the snow figures read "—"; those come
 * through as missing, and the lists fall back to the nearest SNOTEL.
 */
import {
  htmlText,
  liftStatus,
  num,
  type Difficulty,
  type Lift,
  type SnowReport,
  type TerrainStatus,
  type Trail,
} from "./resort-conditions";

export const POWDERHORN_URL = "https://www.powderhorn.com/conditions/";

/** The figure above a label: `<p class="pgri-stat-n …">18"</p> <p class="pgri-stat-l …">Base Depth</p>`. */
function figure(html: string, label: string): number | null {
  const re = new RegExp(`class="pgri-stat-n[^"]*"[^>]*>([^<]*)</p>\\s*<p class="pgri-stat-l[^"]*"[^>]*>\\s*${label}\\s*<`, "i");
  const m = re.exec(html);
  return m ? num(m[1]) : null;
}

export function parsePowderhornSnow(html: string): SnowReport {
  if (!/class="pgri-stat-l/.test(html)) throw new Error("no snow figures on the page");
  return {
    conditions: null,
    overnightIn: null,
    day1In: figure(html, "24 Hours"),
    day2In: figure(html, "48 Hours"),
    day7In: figure(html, "7 Days"),
    baseIn: figure(html, "Base Depth"),
    baseHighIn: null,
    seasonIn: figure(html, "Season Total"),
    // The page's only time stamp is the weather's.
    updatedAt: null,
  };
}

const GLYPH: Record<string, Difficulty> = { "●": "green", "■": "blue", "◆": "black", "◆◆": "double-black" };

export function parsePowderhornTerrain(html: string): TerrainStatus {
  // Lifts: area headings and rows, in order.
  const liftsStart = html.indexOf("pgri-clist--lifts");
  if (liftsStart < 0) throw new Error("no lift list on the page");
  const liftsBlock = html.slice(liftsStart, html.indexOf("</div> </div>", liftsStart) + 1 || undefined);
  const lifts: Lift[] = [];
  let area: string | null = null;
  for (const m of liftsBlock.matchAll(
    /<p class="pgri-clist__area">([^<]*)<\/p>|<span class="pgri-clist__name">([\s\S]*?)<\/span>\s*<span class="pgri-clist__pill pgri-clist__pill--([a-z-]+)"/g,
  )) {
    if (m[1] !== undefined) {
      area = htmlText(m[1]) || null;
      continue;
    }
    const name = htmlText(m[2]);
    if (name) lifts.push({ name, status: liftStatus(m[3]), type: null, area, hours: null, waitMinutes: null });
  }

  // Runs: the grooming report, area by area.
  const trails: Trail[] = [];
  const groom = html.indexOf('class="pgri-groom ');
  if (groom >= 0) {
    for (const section of html.slice(groom).split('<div class="pgri-groom__area">').slice(1)) {
      const areaName = htmlText(/<h3 class="pgri-groom__area-name">([^<]*)<\/h3>/.exec(section)?.[1] ?? "");
      for (const run of section.split('<div class="pgri-groom__run">').slice(1)) {
        const nameBlock = /<span class="pgri-groom__name">([\s\S]*?)<\/span>\s*<span class="pgri-groom__status/.exec(run)?.[1] ?? "";
        const glyph = /<span class="pgri-groom__dg"[^>]*>([^<]*)<\/span>/.exec(nameBlock)?.[1]?.trim() ?? "";
        // The name is what's left once the glyph and feature tags are gone.
        const name = htmlText(
          nameBlock.replace(/<span class="pgri-groom__dg"[\s\S]*?<\/span>/, "").replace(/<span class="pgri-groom__(feats|km)[\s\S]*$/, ""),
        );
        const status = /pgri-groom__status--([a-z-]+)/.exec(run)?.[1] ?? "closed";
        if (!name) continue;
        trails.push({
          name,
          area: areaName,
          difficulty: /pgri-groom__park/.test(nameBlock) ? "park" : (GLYPH[glyph] ?? "other"),
          open: status === "open" || status === "groomed",
          groomed: status === "groomed",
        });
      }
    }
  }

  // "0 of 56 runs open"
  const runs = /<strong>(\d+)<\/strong>\s*of\s*<strong>(\d+)<\/strong>\s*runs open/.exec(html);
  const reported = runs
    ? {
        liftsOpen: lifts.filter((l) => l.status === "open").length,
        lifts: lifts.length,
        trailsOpen: Number(runs[1]),
        trails: Number(runs[2]),
      }
    : null;

  return { asOf: null, lifts, trails, reported };
}
