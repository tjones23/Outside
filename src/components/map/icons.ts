import type { Map as GLMap } from "maplibre-gl";
import { aqiCategory } from "@/lib/air-quality";
import { SURFACE_KINDS, type SurfaceKind } from "@/lib/road-weather";
import { bandStyle, SNOWPACK_BANDS, type SnowpackBand } from "@/lib/snowpack";
import { CONTAINMENT_BANDS, type ContainmentBand } from "@/lib/wildfire";

/**
 * Icons the map draws itself: a flame per containment band, an AQI dot
 * per value, a road weather station's temperature pill, a snowplow
 * arrow, a SNOTEL station's snowpack snowflake and a saved place's star.
 * They're painted onto a canvas the first time a layer asks for one
 * (MapLibre's missing-image resolver), which also brings them back after
 * a restyle (theme, tilt) clears the style's images.
 */

/**
 * A flame in the shape of 🔥 — an emoji can't be recolored, so it's drawn:
 * the outer flame takes the containment color, the inner one a lighter tint
 * of it. Drawn on a 24-unit square, its base at the bottom center.
 */
export const FLAME_OUTER =
  "M12 1.5C12.6 5 15.5 6.8 17.3 9.6C18.6 11.6 19.2 13.4 19.2 15.2C19.2 19.4 16 22.5 12 22.5C8 22.5 4.8 19.4 4.8 15.4C4.8 12.9 6 10.9 7.4 9.4C7.5 11 8.2 12.3 9.3 13C9 9.2 10.4 5.2 12 1.5Z";
export const FLAME_INNER =
  "M12 12.2C12.4 14.2 14.6 15.4 14.6 17.8C14.6 19.4 13.4 20.6 12 20.6C10.6 20.6 9.4 19.4 9.4 17.9C9.4 16.2 10.6 15.1 11.2 13.6C11.5 13.1 11.8 12.6 12 12.2Z";
export const FLAME_STROKE = "rgb(0 0 0 / 0.7)";

/** The flame's box in the icon, in CSS pixels, and the margin left for its glow. */
export const FLAME_BOX = 32;
const FLAME_MARGIN = 5;
/**
 * The icon is centered on its point; this moves it up so the flame's base
 * (94% of the way down its box) stands on the point instead.
 */
export const FLAME_OFFSET: [number, number] = [0, -Math.round(FLAME_BOX * (0.94 - 0.5))];

export const flameIcon = (band: ContainmentBand) => `flame:${band}`;
export const aqiIcon = (aqi: number) => `aqi:${aqi}`;

const AQI_DOT = 22;
const AQI_MARGIN = 3;

function canvas(size: number, ratio: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement("canvas");
  el.width = el.height = Math.ceil(size * ratio);
  const ctx = el.getContext("2d")!;
  ctx.scale(ratio, ratio);
  return [el, ctx];
}

function drawFlame(band: ContainmentBand, ratio: number) {
  const color = CONTAINMENT_BANDS.find((b) => b.band === band)!.color;
  const size = FLAME_BOX + FLAME_MARGIN * 2;
  const [el, ctx] = canvas(size, ratio);
  const scale = FLAME_BOX / 24;
  ctx.translate(FLAME_MARGIN, FLAME_MARGIN);
  ctx.scale(scale, scale);
  const outer = new Path2D(FLAME_OUTER);

  // Fires under half contained glow, so the ones still running stand out.
  // (Shadows ignore the transform: they're in device pixels.)
  if (band === "active") {
    ctx.shadowColor = "rgb(255 69 58 / 0.9)";
    ctx.shadowBlur = 5 * ratio;
    ctx.fillStyle = color;
    ctx.fill(outer);
  }
  ctx.shadowColor = "rgb(0 0 0 / 0.55)";
  ctx.shadowBlur = 3 * ratio;
  ctx.shadowOffsetY = 1 * ratio;
  ctx.fillStyle = color;
  ctx.fill(outer);
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = FLAME_STROKE;
  ctx.lineWidth = 1.4;
  ctx.lineJoin = "round";
  ctx.stroke(outer);
  ctx.fillStyle = "rgb(255 255 255 / 0.55)";
  ctx.fill(new Path2D(FLAME_INNER));
  return el;
}

function drawAqi(aqi: number, ratio: number) {
  const { color, text } = aqiCategory(aqi);
  const size = AQI_DOT + AQI_MARGIN * 2;
  const [el, ctx] = canvas(size, ratio);
  const c = size / 2;
  ctx.shadowColor = "rgb(0 0 0 / 0.45)";
  ctx.shadowBlur = 3 * ratio;
  ctx.shadowOffsetY = 1 * ratio;
  ctx.beginPath();
  ctx.arc(c, c, AQI_DOT / 2 - 0.5, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = "rgb(0 0 0 / 0.55)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = text;
  ctx.font = "700 10px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(aqi), c, c + 0.5);
  return el;
}

/** A road weather station's pill, by what the pavement is doing. Shared with the legend. */
export const SURFACE_COLORS: Record<SurfaceKind, { fill: string; text: string }> = {
  dry: { fill: "#475569", text: "#ffffff" },
  wet: { fill: "#2563eb", text: "#ffffff" },
  snow: { fill: "#7c3aed", text: "#ffffff" },
  ice: { fill: "#db2777", text: "#ffffff" },
  unknown: { fill: "#d4d4d8", text: "#18181b" },
};

/**
 * A station: its air temperature (°F) on a pill colored by its pavement. A
 * station with no air sensor shows the pavement's temperature, marked "p".
 */
export const stationIcon = (kind: SurfaceKind, airF: number | null, surfaceF: number | null) =>
  `rws:${kind}:${airF ?? (surfaceF === null ? "na" : `${surfaceF}p`)}`;

const PILL_W = 32;
const PILL_H = 18;
const PILL_MARGIN = 3;

function drawStation(kind: SurfaceKind, temp: string, ratio: number) {
  const { fill, text } = SURFACE_COLORS[kind];
  const [el, ctx] = canvas(PILL_W + PILL_MARGIN * 2, ratio);
  const x = PILL_MARGIN;
  const y = (PILL_W + PILL_MARGIN * 2 - PILL_H) / 2;
  ctx.shadowColor = "rgb(0 0 0 / 0.45)";
  ctx.shadowBlur = 3 * ratio;
  ctx.shadowOffsetY = 1 * ratio;
  ctx.beginPath();
  ctx.roundRect(x, y, PILL_W, PILL_H, PILL_H / 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = "rgb(0 0 0 / 0.55)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = text;
  ctx.font = "700 10px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const label = temp === "na" ? "—" : temp.endsWith("p") ? `${temp.slice(0, -1)}°p` : `${temp}°`;
  ctx.fillText(label, x + PILL_W / 2, y + PILL_H / 2 + 0.5);
  return el;
}

/** CDOT orange, the color of the plows themselves. */
export const PLOW_COLOR = "#f97316";
/** Pointing up (north); the layer turns it to the plow's bearing. Without one, a plain dot. */
export const PLOW_ICON = "plow";
export const PLOW_DOT_ICON = "plow:dot";
const PLOW_SIZE = 22;

function drawPlow(withHeading: boolean, ratio: number) {
  const [el, ctx] = canvas(PLOW_SIZE, ratio);
  const c = PLOW_SIZE / 2;
  ctx.shadowColor = "rgb(0 0 0 / 0.5)";
  ctx.shadowBlur = 3 * ratio;
  ctx.shadowOffsetY = 1 * ratio;
  ctx.beginPath();
  if (withHeading) {
    // An arrowhead with a notched tail, like a navigation arrow.
    ctx.moveTo(c, 2);
    ctx.lineTo(PLOW_SIZE - 4, PLOW_SIZE - 3);
    ctx.lineTo(c, PLOW_SIZE - 7);
    ctx.lineTo(4, PLOW_SIZE - 3);
    ctx.closePath();
  } else {
    ctx.arc(c, c, 6, 0, Math.PI * 2);
  }
  ctx.fillStyle = PLOW_COLOR;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.lineJoin = "round";
  ctx.stroke();
  return el;
}

/**
 * A six-armed snowflake centered on (cx, cy), `r` to each arm's tip, as an
 * SVG path to stroke: each arm with a pair of branches a little past its
 * middle. Shared with the legend so its swatches match the map.
 */
export function snowflakePath(cx: number, cy: number, r: number): string {
  const at = (len: number, deg: number) => {
    const a = (deg * Math.PI) / 180;
    return `${(cx + len * Math.sin(a)).toFixed(2)} ${(cy - len * Math.cos(a)).toFixed(2)}`;
  };
  const parts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const deg = i * 60;
    // A branch leaves the arm at 55% of its length and reaches out about a third of it.
    const fork = at(r * 0.55, deg);
    parts.push(`M${cx} ${cy}L${at(r, deg)}`, `M${fork}L${at(r * 0.82, deg - 22)}`, `M${fork}L${at(r * 0.82, deg + 22)}`);
  }
  return parts.join("");
}

/**
 * A SNOTEL station: a snowflake in NRCS's band color with its share of
 * median on a tag at its heart, or — without a median worth dividing by —
 * its water in inches.
 */
export const snowpackIcon = (band: SnowpackBand, pct: number | null, sweIn: number) =>
  `swe:${band}:${pct === null ? `${Math.round(sweIn)}in` : pct}`;

const SWE_BANDS = new Set<string>(["na", ...SNOWPACK_BANDS.map((b) => b.band)]);
const FLAKE_SIZE = 36;
const FLAKE_RADIUS = 15;

function drawSnowpack(band: SnowpackBand, value: string, ratio: number) {
  const { color, text } = bandStyle(band);
  const [el, ctx] = canvas(FLAKE_SIZE, ratio);
  const c = FLAKE_SIZE / 2;
  const flake = new Path2D(snowflakePath(c, c, FLAKE_RADIUS));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // A dark rim under the colored arms keeps pale bands (yellow, grey) visible on a light map.
  ctx.strokeStyle = "rgb(0 0 0 / 0.6)";
  ctx.lineWidth = 6;
  ctx.stroke(flake);
  ctx.shadowColor = "rgb(0 0 0 / 0.45)";
  ctx.shadowBlur = 3 * ratio;
  ctx.shadowOffsetY = 1 * ratio;
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.stroke(flake);
  ctx.shadowColor = "transparent";

  const label = value.endsWith("in") ? `${value.slice(0, -2)}″` : `${value}%`;
  ctx.font = "700 9px system-ui, sans-serif";
  const w = Math.min(FLAKE_SIZE - 2, ctx.measureText(label).width + 6);
  ctx.beginPath();
  ctx.roundRect(c - w / 2, c - 6.5, w, 13, 4);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = "rgb(0 0 0 / 0.55)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = text;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, c, c + 0.5);
  return el;
}

/** A saved place: a star in --gold (the dark theme’s), like the ★ in the lists. */
export const SAVED_PLACE_ICON = "place";
const STAR_SIZE = 24;
const STAR_MARGIN = 3;

function drawStar(ratio: number) {
  const [el, ctx] = canvas(STAR_SIZE + STAR_MARGIN * 2, ratio);
  const c = STAR_MARGIN + STAR_SIZE / 2;
  const outer = STAR_SIZE / 2 - 1;
  const inner = outer * 0.45;
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const r = k % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    // Nudged down a touch: a star's points leave its top heavier than its base.
    ctx.lineTo(c + r * Math.cos(a), c + 1 + r * Math.sin(a));
  }
  ctx.closePath();
  ctx.shadowColor = "rgb(0 0 0 / 0.5)";
  ctx.shadowBlur = 3 * ratio;
  ctx.shadowOffsetY = 1 * ratio;
  ctx.fillStyle = "#ffc247";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = "#1a1200";
  ctx.lineWidth = 1.5;
  ctx.lineJoin = "round";
  ctx.stroke();
  return el;
}

function draw(id: string, ratio: number): HTMLCanvasElement | null {
  const [kind, value, extra] = id.split(":");
  if (kind === "flame" && CONTAINMENT_BANDS.some((b) => b.band === value)) return drawFlame(value as ContainmentBand, ratio);
  if (kind === "aqi" && /^\d{1,3}$/.test(value)) return drawAqi(Number(value), ratio);
  if (kind === "rws" && SURFACE_KINDS.includes(value as SurfaceKind) && /^(-?\d{1,3}p?|na)$/.test(extra ?? "")) {
    return drawStation(value as SurfaceKind, extra, ratio);
  }
  if (kind === "swe" && SWE_BANDS.has(value) && /^(\d{1,4}|\d{1,3}in)$/.test(extra ?? "")) {
    return drawSnowpack(value as SnowpackBand, extra, ratio);
  }
  if (id === SAVED_PLACE_ICON) return drawStar(ratio);
  if (id === PLOW_ICON) return drawPlow(true, ratio);
  if (id === PLOW_DOT_ICON) return drawPlow(false, ratio);
  return null;
}

/** Draw icons as the map asks for them. Returns the cleanup. */
export function provideIcons(map: GLMap): () => void {
  const ratio = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  map.setMissingStyleImageResolver((id) => {
    if (map.hasImage(id)) return;
    const el = draw(id, ratio);
    if (!el) return;
    const ctx = el.getContext("2d")!;
    map.addImage(id, ctx.getImageData(0, 0, el.width, el.height), { pixelRatio: ratio });
  });
  return () => {
    map.setMissingStyleImageResolver(null);
  };
}
