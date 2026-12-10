"use client";

import { useState, type PointerEvent } from "react";
import { useSnowHeight } from "@/lib/client-store";
import { formatDateTime, formatInches, formatSnow, formatSnowRange } from "@/lib/format";
import { BLEND_MODELS, OPEN_METEO_ATTRIBUTION } from "@/lib/openmeteo";
import { dayGlyph } from "@/lib/point-forecast";
import { blizzardHours, hourPhase, hourTier, RAIN_TIERS, SNOW_TIERS, snowTier, TRACE_IN, windLevel, type PrecipTier } from "@/lib/precip-tier";
import {
  BURY_IN,
  freshHighlight,
  freshLine,
  freshSnow,
  freshTitle,
  isPowderDay,
  POWDER_IN,
  qualityBadge,
  qualityNote,
  type FreshSnow,
  type SnowQuality,
} from "@/lib/powder-day";
import type {
  BlendDay,
  BlendHour,
  BlendModelTotal,
  BlendPeriod,
  BlendVerification,
  ForecastDay,
  SnowBlend as SnowBlendData,
  SnowKind,
  TypeVerification,
} from "@/lib/types";
import { PlaceForecast, usePointForecast } from "./PlaceForecast";
import { FEED_POLICIES } from "@/lib/feed-policies";
import { usePoll } from "./providers/usePoll";
import { ErrorNote, Loading, Segmented } from "./ui/controls";

const NAMES = new Map(BLEND_MODELS.map((m) => [m.key, m]));

function dayLabel(day: BlendDay, index: number): string {
  if (index === 0) return day.nightOnly ? "Tonight" : "Today";
  return new Date(`${day.date}T12:00:00`).toLocaleDateString([], { weekday: "short" });
}

const shortDate = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString([], { month: "short", day: "numeric" });

const range = formatSnowRange;
const snow = formatSnow;

/** Each snow type's color and name. Powder keeps the blend's own blue. */
const KINDS: Record<SnowKind, { label: string; bg: string }> = {
  powder: { label: "Powder", bg: "bg-snow" },
  heavy: { label: "Heavy, wet", bg: "bg-snow-heavy" },
  mix: { label: "Mix", bg: "bg-snow-mix" },
};
const KIND_ORDER: SnowKind[] = ["powder", "heavy", "mix"];
const kindBg = (kind: SnowKind | null) => KINDS[kind ?? "powder"].bg;
/**
 * A snow type's name. "Powder" is a skier's word, so anywhere that isn't a
 * place to ski calls the same light, dry snow just that.
 */
const kindLabel = (kind: SnowKind, ski: boolean) => (kind === "powder" && !ski ? "Light, dry" : KINDS[kind].label);

/** Each snow quality's tag: what a day will ski like. */
const QUALITY_TAG: Record<SnowQuality, { chip: string; dot: string; text: string; title: string }> = {
  powder: { chip: "border-powder/60 bg-powder/15 text-powder", dot: "bg-powder", text: "text-powder", title: `${POWDER_IN}″ or more of light, dry snow from 4 PM the day before to 4 PM, with no rain to spoil it` },
  heavy: { chip: "border-snow-heavy/60 bg-snow-heavy/15 text-text", dot: "bg-snow-heavy", text: "text-text", title: "Mostly heavy, wet snow: good for groomers, too dense for deep turns" },
  crust: { chip: "border-muted-dim/60 bg-muted-dim/15 text-muted", dot: "bg-muted-dim", text: "text-muted", title: `Rain since the day before, with under ${BURY_IN}″ of snow on top: icy or slushy` },
  rain: { chip: "border-rain/60 bg-rain/15 text-rain", dot: "bg-rain", text: "text-rain", title: "Rain, sleet or freezing rain while the lifts run" },
};
const QUALITY_ORDER: SnowQuality[] = ["powder", "heavy", "crust", "rain"];
const QUALITY_LEGEND: Record<SnowQuality, string> = { powder: "Powder day", heavy: "Groomers", crust: "Icy", rain: "Rain or sleet" };

function QualityChip({ fresh }: { fresh: FreshSnow | null }) {
  const badge = qualityBadge(fresh);
  if (!badge) return null;
  const tag = QUALITY_TAG[badge.quality];
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-1.5 text-[10px] font-semibold leading-4 ${tag.chip}`}
      title={tag.title}
    >
      {badge.label}
    </span>
  );
}

function KindLegend({ qualities, ski }: { qualities: Set<SnowQuality>; ski: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-label="Snow types">
      {KIND_ORDER.map((k) => (
        <li key={k} className="flex items-center gap-1.5">
          <span className={`inline-block h-2.5 w-2.5 rounded-sm ${KINDS[k].bg}`} aria-hidden="true" />
          {kindLabel(k, ski)}
        </li>
      ))}
      {QUALITY_ORDER.filter((q) => qualities.has(q)).map((q) => (
        <li key={q} className={`flex items-center gap-1.5 font-medium ${QUALITY_TAG[q].text}`} title={QUALITY_TAG[q].title}>
          <span className={`inline-block h-2.5 w-1 rounded-sm ${QUALITY_TAG[q].dot}`} aria-hidden="true" />
          {QUALITY_LEGEND[q]}
        </li>
      ))}
    </ul>
  );
}



/**
 * The blend as a bar, its day and night halves each in their snow type's
 * color, and the models' spread as a faint track behind it; all rows on one
 * scale so days compare at a glance.
 */
function SnowBar({ day, max, ski }: { day: BlendDay; max: number; ski: boolean }) {
  const pct = (v: number | null) => (v === null || max <= 0 ? 0 : Math.min(100, (v / max) * 100));
  const lo = pct(day.lowIn);
  const hi = pct(day.highIn);
  const halves = [
    { key: "day", inches: day.dayIn, kind: day.dayKind },
    { key: "night", inches: day.nightIn, kind: day.nightKind },
  ].filter((h) => pct(h.inches) > 0);
  const kinds = halves.map((h) => (h.kind ? kindLabel(h.kind, ski).toLowerCase() : null)).filter(Boolean);
  return (
    <span
      className="relative block h-3"
      title={`Blend ${snow(day.snowIn)}${kinds.length ? ` (${[...new Set(kinds)].join(", then ")})` : ""} · models ${range(day)}`}
      aria-hidden="true"
    >
      <span className="absolute inset-y-[5px] left-0 right-0 rounded-full bg-line-soft" />
      {hi > lo && (
        <span className="absolute inset-y-1 rounded-full bg-snow/30" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />
      )}
      {halves.length > 0 && (
        <span className="absolute inset-0 flex gap-[2px] overflow-hidden">
          {halves.map((h, i) => (
            <span
              key={h.key}
              className={`block h-full shrink-0 ${kindBg(h.kind)} ${i === halves.length - 1 ? "rounded-r" : ""}`}
              style={{ width: `max(${pct(h.inches)}%, 3px)` }}
            />
          ))}
        </span>
      )}
    </span>
  );
}

const clock = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;
const shortClock = (hour: number) => `${hour % 12 || 12}${hour < 12 ? "a" : "p"}`;

const TIER_WORD: Record<PrecipTier, string> = { light: "light", moderate: "moderate", heavy: "heavy" };

function windWords(h: BlendHour): string {
  const wind = h.windMph;
  const gust = h.gustMph;
  if (wind === null || (wind < 10 && (gust ?? 0) < 20)) return "";
  return gust !== null && gust >= wind + 5 ? `wind ${wind}, gusts ${gust} mph` : `wind ${wind} mph`;
}

function hourLine(h: BlendHour, blizzard: boolean, ski: boolean): string {
  const parts = [clock(h.hour)];
  const phase = hourPhase(h);
  const tier = hourTier(h);
  const word = tier ? `${TIER_WORD[tier]} ` : "";
  if (blizzard) parts.push("blizzard");
  if (phase === "snow") parts.push(`${formatInches(h.snowIn, 2)} ${word}snow`, h.kind ? kindLabel(h.kind, ski).toLowerCase() : "");
  else if (phase === "mix") parts.push(`${formatInches(h.snowIn, 2)} snow + ${formatInches(h.rainIn, 2)} rain`, `${word}mix`);
  else if (phase === "rain") parts.push(`${formatInches(h.rainIn, 2)} ${word}rain`);
  else parts.push("dry");
  if (h.tempF !== null) parts.push(`${h.tempF}°`);
  parts.push(windWords(h));
  return parts.filter(Boolean).join(" · ");
}

/** The snow area's height, px, and the room a scale label needs. */
const SNOW_AREA_PX = 64;
const LABEL_GAP_PX = 11;

const WIND_BG = ["", "bg-muted-dim/50", "bg-muted", "bg-text/80"] as const;

/**
 * One day's weather hour by hour, 6 AM to 6 AM. Snow rises above the
 * baseline in its type's color, against lines at the moderate and heavy
 * rates; the water that falls as rain hangs below it, so a mix shows both.
 * A strip along the top shows the wind, red where it's a blizzard. Tap or
 * hover for an hour's numbers.
 */
function HourlyChart({ day, index, ski }: { day: BlendDay; index: number; ski: boolean }) {
  const hours = day.hours ?? [];
  const peakIndex = hours.reduce((best, h, i) => (h.snowIn > (hours[best]?.snowIn ?? -1) ? i : best), 0);
  const [picked, setPicked] = useState<number | null>(null);
  if (hours.length === 0) return null;

  // Slot 0 is 6 AM; the first day starts wherever now is.
  const first = (hours[0].hour - 6 + 24) % 24;
  const slots = Math.max(24, first + hours.length);
  const peak = Math.max(0, ...hours.map((h) => h.snowIn));
  // Never scale below an inch an hour, the heavy line, so a light hour looks
  // light rather than filling the chart just because the rest is lighter still.
  const top = Math.max(SNOW_TIERS.heavy, peak);
  const rainPeak = Math.max(0, ...hours.map((h) => h.rainIn));
  // Rain on its own scale, topping out no lower than heavy rain.
  const rainTop = Math.max(RAIN_TIERS.heavy, rainPeak);
  const blizzard = blizzardHours(hours);
  const wind = hours.map(windLevel);
  const anySnow = hours.some((h) => h.snowIn >= TRACE_IN);
  const anyRain = rainPeak >= TRACE_IN;
  const anyWind = wind.some((w) => w > 0);
  const anyBlizzard = blizzard.some(Boolean);
  const shown = picked ?? (anySnow ? peakIndex : anyRain ? hours.findIndex((h) => h.rainIn === rainPeak) : null);
  const slotWidth = 100 / slots;
  const snowy = hours.filter((h) => h.snowIn >= TRACE_IN).length;
  const rainy = hours.filter((h) => h.rainIn >= TRACE_IN).length;
  const bar = (i: number) => ({ left: `calc(${(first + i) * slotWidth}% + 1px)`, width: `calc(${slotWidth}% - 2px)` });
  const dim = (i: number) => (picked !== null && shown !== i ? "opacity-60" : "");

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const slot = Math.floor(((e.clientX - box.left) / box.width) * slots);
    const i = slot - first;
    setPicked(i >= 0 && i < hours.length ? i : null);
  };

  const label = [
    `${snowy} snowy hours${snowy ? `, peaking at ${formatInches(peak, 2)} an hour, ${snowTier(peak)}` : ""}`,
    rainy ? `${rainy} hours with rain, peaking at ${formatInches(rainPeak, 2)} an hour` : "",
    anyBlizzard ? `${blizzard.filter(Boolean).length} blizzard hours` : "",
  ].filter(Boolean);

  // Where the moderate and heavy lines sit, as a share of the snow area's height.
  const at = (inches: number) => `${(inches / top) * 100}%`;
  // The scale's labels sit in a gutter beside the bars, centered on their
  // lines; one that would crowd a label already placed is left out, heavy first.
  const scaleLabels: { y: number; text: string }[] = [];
  for (const l of [
    { inches: SNOW_TIERS.heavy, text: "heavy" },
    { inches: top, text: `${formatInches(top, 1)}/hr`, only: peak > SNOW_TIERS.heavy },
    { inches: SNOW_TIERS.moderate, text: "mod." },
  ]) {
    const y = (l.inches / top) * SNOW_AREA_PX;
    if (l.only !== false && scaleLabels.every((p) => Math.abs(p.y - y) >= LABEL_GAP_PX)) scaleLabels.push({ y, text: l.text });
  }

  return (
    <div className="relative rounded-xl border border-line bg-surface-2 px-3 pb-2 pt-2">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="shrink-0 font-medium text-text">Hour by hour</span>
        <span className={`truncate tabular-nums ${shown !== null && blizzard[shown] ? "text-blizzard" : "text-muted"}`}>
          {shown !== null ? hourLine(hours[shown], blizzard[shown], ski) : "Dry"}
        </span>
      </div>
      <div className="flex gap-1.5">
        {/* The scale, beside the bars rather than over them. */}
        <div className="w-9 shrink-0 text-right text-[10px] leading-none tabular-nums text-muted-dim" aria-hidden="true">
          {anyWind && <div className="mb-1 h-1" />}
          <div className="relative" style={{ height: SNOW_AREA_PX }}>
            {scaleLabels.map((l) => (
              <span key={l.text} className="absolute right-0" style={{ bottom: l.y - 5 }}>
                {l.text}
              </span>
            ))}
          </div>
          <span className="block border-t border-transparent" />
          {anyRain && (
            <div className="relative h-5">
              <span className="absolute right-0 top-1.5 text-rain">rain</span>
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="relative touch-none select-none"
            role="img"
            aria-label={`Each hour: ${label.join("; ")}`}
            onPointerMove={pick}
            onPointerDown={pick}
            onPointerLeave={() => setPicked(null)}
          >
            {/* Night, 6 PM to 6 AM, behind every row. */}
            <span className="absolute inset-y-0 rounded bg-line/50" style={{ left: `${12 * slotWidth}%`, width: `${12 * slotWidth}%` }} />

            {anyWind && (
              <div className="relative mb-1 h-1" aria-hidden="true">
                {hours.map((h, i) =>
                  wind[i] === 0 ? null : (
                    <span
                      key={h.time}
                      className={`absolute inset-y-0 rounded-sm ${blizzard[i] ? "bg-blizzard" : WIND_BG[wind[i]]} ${dim(i)}`}
                      style={bar(i)}
                    />
                  ),
                )}
              </div>
            )}

            <div className="relative" style={{ height: SNOW_AREA_PX }} aria-hidden="true">
              <span className="absolute inset-x-0 border-t border-dashed border-line" style={{ bottom: at(SNOW_TIERS.heavy) }} />
              <span className="absolute inset-x-0 border-t border-dotted border-line" style={{ bottom: at(SNOW_TIERS.moderate) }} />
              {hours.map((h, i) =>
                h.snowIn < TRACE_IN ? null : (
                  <span
                    key={h.time}
                    className={`absolute bottom-0 rounded-t-sm ${kindBg(h.kind)} ${dim(i)}`}
                    style={{ ...bar(i), height: `max(${(h.snowIn / top) * 100}%, 2px)` }}
                  />
                ),
              )}
            </div>

            <span className="relative block border-t border-line" aria-hidden="true" />

            {anyRain && (
              <div className="relative h-5" aria-hidden="true">
                <span
                  className="absolute inset-x-0 border-t border-dotted border-line"
                  style={{ top: `${(RAIN_TIERS.moderate / rainTop) * 100}%` }}
                />
                {hours.map((h, i) =>
                  h.rainIn < TRACE_IN ? null : (
                    <span
                      key={h.time}
                      className={`absolute top-0 rounded-b-sm bg-rain ${dim(i)}`}
                      style={{ ...bar(i), height: `max(${Math.min(100, (h.rainIn / rainTop) * 100)}%, 2px)` }}
                    />
                  ),
                )}
              </div>
            )}

            {shown !== null && (
              <span
                className="pointer-events-none absolute inset-y-0 border-l border-text/40"
                style={{ left: `${(first + shown + 0.5) * slotWidth}%` }}
              />
            )}
          </div>
          <div className="relative mt-1 h-3 text-[10px] leading-none text-muted-dim" aria-hidden="true">
            {[0, 6, 12, 18].map((slot) => (
              <span key={slot} className="absolute" style={{ left: `${slot * slotWidth}%` }}>
                {shortClock((slot + 6) % 24)}
              </span>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-1 text-[10px] text-muted-dim">
        {[
          `Dashed: heavy, ${formatInches(SNOW_TIERS.heavy, 0)} an hour or more; dotted: moderate, from ½″.`,
          anyRain && "Snow above the line, rain below it (its own scale, dotted at moderate).",
          anyWind && (anyBlizzard ? "Top strip: wind, red for blizzard." : "Top strip: wind."),
          index >= 2 && "This far out most models step every 3–6 hours, so bursts are smoothed: the heaviest hours may be heavier.",
        ]
          .filter(Boolean)
          .join(" ")}
      </p>
      {/* Clip a wrapper, not the table: browsers don't reliably clip a table's caption. */}
      <div className="sr-only">
        <table>
          <caption>Snow, rain and wind each hour</caption>
          <tbody>
            {hours.map((h, i) => (
              <tr key={h.time}>
                <td>{hourLine(h, blizzard[i], ski)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The ski window's slots: the day before 6 AM–4 PM, overnight 4 PM–9 AM, the lifts 9 AM–4 PM. */
const WINDOW_SEGMENTS = [
  { key: "before", label: "Day before", from: 0, hours: 10, slot: (h: number) => h - 6 },
  { key: "overnight", label: "Overnight", from: 10, hours: 17, slot: (h: number) => 10 + ((h - 16 + 24) % 24) },
  { key: "during", label: "Lifts 9–4", from: 27, hours: 7, slot: (h: number) => 27 + (h - 9) },
] as const;
const WINDOW_SLOTS = 34;

/**
 * What the ski day's verdict rests on, as one strip: the day before's rain,
 * the overnight snow and what falls while the lifts run, each hour's snow
 * above the line in its type's color and rain below it. Rain before the
 * open freezes into a crust; rain after it soaks the day; light snow over
 * the top is the real money.
 */
function SkiWindow({ fresh }: { fresh: FreshSnow }) {
  const title = freshTitle(fresh);
  const line = freshLine(fresh);
  const note = qualityNote(fresh);
  const all = WINDOW_SEGMENTS.flatMap((seg) => fresh.window[seg.key].map((h) => ({ h, slot: seg.slot(h.hour) })));
  const anySnow = all.some(({ h }) => h.snowIn >= TRACE_IN);
  const anyRain = all.some(({ h }) => h.rainIn >= TRACE_IN);
  if (!line && !anySnow && !anyRain) return null;

  const snowTop = Math.max(SNOW_TIERS.heavy, ...all.map(({ h }) => h.snowIn));
  const rainTop = Math.max(RAIN_TIERS.heavy, ...all.map(({ h }) => h.rainIn));
  const w = 100 / WINDOW_SLOTS;
  const bar = (slot: number) => ({ left: `calc(${slot * w}% + 1px)`, width: `calc(${w}% - 2px)` });
  const tag = fresh.quality ? QUALITY_TAG[fresh.quality] : null;
  const powderDay = isPowderDay(fresh);

  return (
    <div className={`rounded-xl border px-3 pb-2 pt-2 ${powderDay ? "border-powder/50 bg-powder/5" : "border-line bg-surface-2"}`}>
      <div className="mb-1 text-xs">
        <p className={`font-semibold ${tag ? tag.text : "text-text"}`}>{line ?? title ?? "The ski day"}</p>
        {note && <p className="mt-0.5 text-muted">{note}</p>}
      </div>
      <div
        className="relative"
        role="img"
        aria-label={`From the day before to 4 PM: ${[
          fresh.rainBeforeIn > 0 && `${formatInches(fresh.rainBeforeIn, 2)} of rain before the open`,
          fresh.powderIn > 0 && `${formatInches(fresh.powderIn, 1)} of powder`,
          fresh.heavyIn > 0 && `${formatInches(fresh.heavyIn, 1)} of heavy snow`,
          fresh.rainDuringIn > 0 && `${formatInches(fresh.rainDuringIn, 2)} of rain while the lifts run`,
        ]
          .filter(Boolean)
          .join(", ") || "dry"}`}
      >
        {/* Night behind the overnight stretch; the lifts' hours lit faintly. */}
        <span className="absolute inset-y-0 rounded bg-line/50" style={{ left: `${(10 + 2) * w}%`, width: `${12 * w}%` }} />
        <span
          className={`absolute inset-y-0 rounded ${powderDay ? "bg-powder/10" : "bg-text/5"}`}
          style={{ left: `${27 * w}%`, width: `${7 * w}%` }}
        />
        <div className="relative h-10" aria-hidden="true">
          <span className="absolute inset-x-0 border-t border-dashed border-line" style={{ bottom: `${(SNOW_TIERS.heavy / snowTop) * 100}%` }} />
          {all.map(({ h, slot }) =>
            h.snowIn < TRACE_IN ? null : (
              <span
                key={h.time}
                className={`absolute bottom-0 rounded-t-sm ${kindBg(h.kind)} ${slot < 10 ? "opacity-50" : ""}`}
                style={{ ...bar(slot), height: `max(${(h.snowIn / snowTop) * 100}%, 2px)` }}
              />
            ),
          )}
        </div>
        <span className="relative block border-t border-line" aria-hidden="true" />
        <div className="relative h-4" aria-hidden="true">
          {all.map(({ h, slot }) =>
            h.rainIn < TRACE_IN ? null : (
              <span
                key={h.time}
                className="absolute top-0 rounded-b-sm bg-rain"
                style={{ ...bar(slot), height: `max(${Math.min(100, (h.rainIn / rainTop) * 100)}%, 2px)` }}
              />
            ),
          )}
        </div>
        {/* The open: what's before it is the morning's snow (or crust), what's after is the day's. */}
        <span className="pointer-events-none absolute inset-y-0 border-l-2 border-text/50" style={{ left: `${27 * w}%` }} aria-hidden="true" />
        <span className="pointer-events-none absolute inset-y-0 border-l border-dotted border-line" style={{ left: `${10 * w}%` }} aria-hidden="true" />
      </div>
      <div className="relative mt-1 h-3 text-[10px] leading-none text-muted-dim" aria-hidden="true">
        {WINDOW_SEGMENTS.map((seg) => (
          <span
            key={seg.key}
            className={`absolute truncate ${seg.key === "during" ? "font-medium text-text" : ""}`}
            style={{ left: `${seg.from * w}%`, width: `${seg.hours * w}%` }}
          >
            {seg.label}
          </span>
        ))}
      </div>
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] tabular-nums text-muted">
        {fresh.powderIn > 0 && <span><span className="font-medium text-text">{formatInches(fresh.powderIn, 1)}</span> powder</span>}
        {fresh.heavyIn > 0 && <span><span className="font-medium text-text">{formatInches(fresh.heavyIn, 1)}</span> heavy, wet</span>}
        {fresh.rainBeforeIn > 0 && <span><span className="font-medium text-rain">{formatInches(fresh.rainBeforeIn, 2)}</span> rain before the open</span>}
        {fresh.rainDuringIn > 0 && <span><span className="font-medium text-rain">{formatInches(fresh.rainDuringIn, 2)}</span> rain on the lifts</span>}
        {fresh.window.before.length === 0 && <span className="text-muted-dim">Day before not in the forecast</span>}
      </p>
    </div>
  );
}

/**
 * The days ahead worth knowing about before tapping into any: every powder
 * day, or, with none, the deep days that come in heavy or wet, so a big
 * number doesn't pass for the real thing.
 */
function PowderOutlook({ days, fresh }: { days: BlendDay[]; fresh: (FreshSnow | null)[] }) {
  const name = (i: number) => (i === 0 ? dayLabel(days[i], 0) : `${dayLabel(days[i], i)} ${shortDate(days[i].date)}`);
  const powder = fresh.flatMap((f, i) => (isPowderDay(f) ? [{ f: f!, i }] : []));
  if (powder.length > 0) {
    return (
      <div className="mb-3 rounded-xl border border-powder/50 bg-powder/10 px-3 py-2 text-xs">
        <p className="font-semibold text-powder">
          {powder.length === 1 ? "Powder day ahead" : `${powder.length} powder days ahead`}
        </p>
        <ul className="mt-1 space-y-0.5">
          {powder.map(({ f, i }) => (
            <li key={days[i].date} className="tabular-nums text-text">
              <span className="font-medium">{name(i)}</span>
              <span className="text-muted">
                {" "}
                · {formatInches(f.powderIn, 1)} of light, dry snow
                {f.overnightIn >= f.duringIn ? " overnight" : " while the lifts run"}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const deep = fresh.flatMap((f, i) => (f?.level === "powder" && f.quality !== "powder" ? [{ f: f!, i }] : []));
  if (deep.length === 0) return null;
  return (
    <div className="mb-3 rounded-xl border border-line bg-surface-2 px-3 py-2 text-xs">
      <p className="font-medium text-text">No true powder in sight</p>
      <ul className="mt-1 space-y-0.5">
        {deep.map(({ f, i }) => (
          <li key={days[i].date} className="tabular-nums text-muted">
            <span className="font-medium text-text">{name(i)}</span> · {formatInches(f.inches, 1)},{" "}
            {f.quality === "heavy" ? "heavy and wet: groomers" : f.quality === "rain" ? "but rain while the lifts run" : "over a rain crust"}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ModelLine({ total }: { total: BlendModelTotal }) {
  const model = NAMES.get(total.key);
  return (
    <li className="flex items-baseline gap-2">
      <span className="min-w-0 flex-1 truncate">
        {model?.name ?? total.key}
        <span className="text-muted-dim"> · {model?.maker}</span>
      </span>
      {total.p10In !== undefined && total.p90In !== undefined && (
        <span className="text-xs text-muted-dim">
          {total.members} runs, {snow(total.p10In)}–{snow(total.p90In)} · mean
        </span>
      )}
      <span className="w-12 text-right tabular-nums">{snow(total.snowIn)}</span>
    </li>
  );
}

const COLUMNS = "grid grid-cols-[3.25rem_1.5rem_minmax(0,1fr)_2.75rem_3.5rem] items-center gap-x-2 pl-2";

/** A row's glyph past NWS's seven days, from the blend: snow, mix, rain or dry. */
function blendGlyph(day: BlendDay): string {
  if ((day.snowIn ?? 0) >= 0.5) return day.dayKind === "mix" || day.nightKind === "mix" ? "🌨️" : "❄️";
  if ((day.precipIn ?? 0) >= 0.05) return "🌧️";
  return "·";
}

const temp = (t: number | null) => (t === null ? "—" : `${t}°`);

/** Highs and lows, chance of precipitation and NWS's words for the row; the blend's temperatures past day 7. */
function DayLine({ day, nws, fresh }: { day: BlendDay; nws: ForecastDay | undefined; fresh: FreshSnow | null }) {
  const high = nws ? nws.high : day.high;
  const low = nws ? nws.low : day.low;
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs leading-tight">
      <QualityChip fresh={fresh} />
      <span className="min-w-0 truncate">
      {high !== null && <span className="font-medium tabular-nums text-text">{temp(high)}</span>}
      {high !== null && low !== null && <span className="text-muted-dim"> / </span>}
      {low !== null && <span className="tabular-nums text-muted">{temp(low)}</span>}
      {nws?.precipChance ? <span className="text-muted"> · {nws.precipChance}%</span> : null}
      {nws?.summary && <span className="text-muted"> · {nws.summary}</span>}
      </span>
    </span>
  );
}

/** NWS's forecasters' wording for the row's day and night, and their amounts. */
function NwsText({ day }: { day: ForecastDay }) {
  return (
    <div className="space-y-1.5 text-xs">
      {day.periods.map((p) => (
        <p key={p.start}>
          <span className="font-medium text-text">{p.name}.</span> <span className="text-muted">{p.detail || p.short}</span>
        </p>
      ))}
      {(day.snowIn !== null || day.precipIn !== null) && (
        <p className="text-muted-dim">
          NWS: snow {formatInches(day.snowIn, 1)} · precip {formatInches(day.precipIn, 2)}
        </p>
      )}
    </div>
  );
}

const feet = (ft: number) => `${Math.round(ft).toLocaleString()} ft`;
const times = (factor: number) => `×${factor.toFixed(2)}`;

/** The models' recent record against nearby gauges, and what the blend does about it. */
function Verification({ v }: { v: BlendVerification }) {
  const scored = v.models.filter((m) => m.wetDays > 0 && m.measuredIn > 0);
  const perThousand = Math.round((Math.exp(v.gradient) - 1) * 100);
  const borrowed = BLEND_MODELS.filter((m) => m.verifiedBy && scored.some((s) => s.key === m.verifiedBy));
  return (
    <details className="mt-3 rounded-xl border border-line bg-surface-2 px-3 py-2 text-xs">
      <summary className="cursor-pointer font-medium text-text">How the models have done here</summary>
      <p className="mt-2 text-muted">
        Each model&rsquo;s forecasts from one, three and five days ahead over the last {v.days} days, against the
        water {v.stations.length === 1 ? "this SNOTEL gauge" : `these ${v.stations.length} SNOTEL gauges`} measured:{" "}
        {v.stations.map((s) => `${s.name} (${feet(s.elevationFt)}, ${s.miles} mi)`).join(", ")}.
        {scored.length > 0 && (
          <>
            {" "}
            Each model&rsquo;s precipitation is corrected for {feet(v.targetFt)} here, and higher up gets about{" "}
            {perThousand}% {perThousand >= 0 ? "more" : "less"} per 1,000 ft than the models show.
          </>
        )}
      </p>
      {scored.length === 0 ? (
        <p className="mt-2 text-muted-dim">Too little has fallen lately to learn from; the starting weights stand.</p>
      ) : (
        <ul className="mt-2 space-y-0.5">
          <li className="flex gap-2 text-muted-dim" aria-hidden="true">
            <span className="flex-1" />
            <span className="w-24 text-right">Forecast of measured</span>
            <span className="w-12 text-right">Fix</span>
            <span className="w-12 text-right">Weight</span>
          </li>
          {scored.map((m) => (
            <li key={m.key} className="flex items-baseline gap-2 tabular-nums">
              <span className="min-w-0 flex-1 truncate">{NAMES.get(m.key)?.name ?? m.key}</span>
              <span className="w-24 text-right" title={`${formatInches(m.forecastIn, 1)} forecast, ${formatInches(m.measuredIn, 1)} measured`}>
                {Math.round((m.forecastIn / m.measuredIn) * 100)}%
              </span>
              <span className="w-12 text-right">{times(Math.exp(m.logCorrection))}</span>
              <span className="w-12 text-right">{m.weights.length > 0 ? times(m.weights[0][1]) : "—"}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-muted-dim">
        Fix multiplies a model&rsquo;s precipitation; weight scales its say in the blend at its shortest range,
        from how far its daily totals missed next to the other models&rsquo;.
        {borrowed.length > 0 &&
          ` ${borrowed.map((m) => `${m.name} uses ${NAMES.get(m.verifiedBy!)?.name}’s fix`).join("; ")}, having no past runs to check.`}
      </p>
      {v.type && <TypeRecord t={v.type} />}
    </details>
  );
}

/** What the gauges said about rain against snow, and what the blend does about it. */
function TypeRecord({ t }: { t: TypeVerification }) {
  const model = NAMES.get(t.model)?.name ?? t.model;
  const shift = Math.abs(t.phaseShiftC);
  return (
    <div className="mt-3 border-t border-line-soft pt-2">
      <p className="font-medium text-text">Rain or snow</p>
      <p className="mt-1 text-muted">
        On {t.wetDays} wet {t.wetDays === 1 ? "day" : "days"} at the gauges, {t.rainDays} {t.rainDays === 1 ? "was" : "were"} rain: water in
        the gauge and no new depth on the snow.{" "}
        {shift === 0
          ? `${model}’s temperatures, run through the blend’s rain/snow split, matched that as it stands, so the line stays put.`
          : `To match, the rain/snow line moves ${shift.toFixed(1)} °C ${t.phaseShiftC > 0 ? "warmer: snow has kept falling in warmer air here than usual" : "colder: rain has come in at colder temperatures here than usual"}.`}{" "}
        Rain, snow or mix matched on {t.matchedAfter} of {t.wetDays} {t.wetDays === 1 ? "day" : "days"}
        {t.matchedAfter !== t.matchedBefore && `, up from ${t.matchedBefore}`}.
      </p>
      {t.snowDays > 0 && t.measuredRatio !== null && t.modelRatio !== null && (
        <p className="mt-1 text-muted-dim">
          On {t.snowDays} snowy {t.snowDays === 1 ? "day" : "days"} the gauges measured {t.measuredRatio}:1 (new depth over new water) where
          the blend worked out {t.modelRatio}:1. That&rsquo;s shown, not applied: a depth sensor reads new snow pressed into the pack, so it
          runs denser than the snowboards resorts report from.
        </p>
      )}
    </div>
  );
}

/** One height's blend: mid-mountain, or a resort's base or summit. */
interface Height {
  key: string;
  name: string;
  elevation: string | null;
  days: BlendDay[];
  periods: BlendPeriod[];
}

const order = (key: string) => ["Base", "Mid", "Summit"].indexOf(key);

/** " (powder)" after a half's total, when it has a type. */
const kindNote = (kind: SnowKind | null, ski: boolean) => (kind ? ` (${kindLabel(kind, ski).toLowerCase()})` : "");

/** Query string for a spot, with a resort's heights when known. */
function blendUrl(lat: number, lon: number, elevationFt: number | null, baseFt: number | null, topFt: number | null): string {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  if (elevationFt !== null) {
    params.set("elev", String(elevationFt));
    if (baseFt !== null) params.set("base", String(baseFt));
    if (topFt !== null) params.set("top", String(topFt));
  }
  return `/api/snow-blend?${params}`;
}

/**
 * A place's next 15 days in one list: NWS's forecast for the first seven
 * (highs and lows, chance of precipitation, the forecasters' words) on each
 * day of the snow blend from every model Outside reads, which runs on past
 * NWS's week. While the blend loads, or if it can't be had, NWS's 7-day
 * table stands in. For a resort, `elevationFt` is its mid-mountain and
 * `baseFt` / `topFt` get their own totals. Only a place to ski (`ski`) gets
 * the skier's read of the snow: powder days, the ski window and each day's
 * quality; anywhere else gets the weather alone.
 */
export function FifteenDay({
  lat,
  lon,
  elevationFt = null,
  baseFt = null,
  topFt = null,
  ski = false,
}: {
  lat: number;
  lon: number;
  elevationFt?: number | null;
  baseFt?: number | null;
  topFt?: number | null;
  /** A resort, or a saved place marked for skiing. */
  ski?: boolean;
}) {
  const feed = usePoll<SnowBlendData>(blendUrl(lat, lon, elevationFt, baseFt, topFt), FEED_POLICIES.snowBlend, {
    whenHidden: false,
    refreshToken: 0,
  });
  const nwsFeed = usePointForecast(lat, lon);
  const blend = feed.data;
  const { height, setHeight } = useSnowHeight();

  if (!blend) {
    return (
      <>
        {feed.error ? (
          <ErrorNote>Days 8–15 and the snow blend couldn&rsquo;t be loaded: {feed.error}</ErrorNote>
        ) : (
          <Loading>Blending the snow models for 15 days…</Loading>
        )}
        <div className="mt-3">
          <PlaceForecast feed={nwsFeed} />
        </div>
      </>
    );
  }
  const nwsByDate = new Map((nwsFeed.data?.days ?? []).map((d) => [d.date, d]));
  const nwsUpdated = nwsFeed.data?.updated ?? null;

  const here = blend.elevationM !== null ? feet(blend.elevationM * 3.2808) : null;
  // Mid-mountain and, for a resort, its base and summit, low to high.
  const heights: Height[] = [
    { key: "Mid", name: "Mid-mountain", elevation: here, days: blend.days, periods: blend.periods },
    ...blend.bands.map((b) => ({ key: b.label, name: b.label, elevation: feet(b.elevationFt), days: b.days, periods: b.periods })),
  ].sort((a, b) => order(a.key) - order(b.key));
  const view = heights.find((h) => h.key === height) ?? heights.find((h) => h.key === "Mid")!;
  const others = heights.filter((h) => h !== view);
  const days = view.days;

  const max = Math.max(1, ...days.map((d) => Math.max(d.highIn ?? 0, d.snowIn ?? 0)));
  const failed = blend.failed.map((k) => NAMES.get(k)?.name ?? k);
  // The ski read of each day; none at all for a place that isn't for skiing.
  const fresh = days.map((_, i) => (ski ? freshSnow(days, i) : null));

  return (
    <div className="text-sm">
      {heights.length > 1 && (
        <div className="mb-2">
          <Segmented
            label="Height on the mountain"
            value={view.key}
            options={heights.map((h) => ({ value: h.key, label: h.key }))}
            onChange={setHeight}
          />
          <p className="mt-1.5 text-xs text-muted">
            {view.name}
            {view.elevation && `, ${view.elevation}`}. Snow can differ by feet between base and summit, so each is
            worked out at its own height.
          </p>
        </div>
      )}
      {view.periods.length > 0 && (
        <div className="mb-3 grid grid-cols-3 gap-2">
          {view.periods.map((p, i) => (
            <div key={p.label} className="rounded-xl border border-line bg-surface-2 px-3 py-2">
              <span className="block text-xs text-muted">{p.label}</span>
              <span className="block text-xl font-semibold tabular-nums">{snow(p.snowIn)}</span>
              <span className="block text-xs text-muted-dim tabular-nums">{range(p)}</span>
              {others.map((o) => (
                <span key={o.key} className="block text-xs text-muted tabular-nums">
                  {o.key} {snow(o.periods[i]?.snowIn ?? null)}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}

      {ski && <PowderOutlook days={days} fresh={fresh} />}

      <div className={`${COLUMNS} pb-1 text-xs text-muted-dim`}>
        <span className="col-span-3">
          <KindLegend qualities={new Set(fresh.flatMap((f) => (qualityBadge(f) ? [qualityBadge(f)!.quality] : [])))} ski={ski} />
        </span>
        <span className="text-right" aria-hidden="true">Snow</span>
        <span className="text-right" aria-hidden="true">Range</span>
      </div>
      <ul className="divide-y divide-line-soft border-y border-line-soft">
        {days.map((day, i) => {
          const nws = nwsByDate.get(day.date);
          return (
          <li key={`${day.date}-${day.nightOnly ? "n" : "d"}`} className={freshHighlight(fresh[i]?.level ?? null, fresh[i]?.quality ?? null)}>
            <details>
              <summary className={`${COLUMNS} cursor-pointer list-none py-1.5 hover:bg-text/5 [&::-webkit-details-marker]:hidden`}>
                <span className="min-w-0 leading-tight">
                  <span className={`block font-medium ${isPowderDay(fresh[i]) ? "text-powder" : ""}`}>{dayLabel(day, i)}</span>
                  <span className="block text-xs text-muted-dim">{shortDate(day.date)}</span>
                  {fresh[i] && freshTitle(fresh[i]!) && (fresh[i]?.level !== "dusting" || fresh[i]?.quality === "rain" || fresh[i]?.quality === "crust") && (
                    <span className="sr-only">, {freshTitle(fresh[i]!)}</span>
                  )}
                </span>
                <span className="text-center text-base" aria-hidden="true">
                  {nws ? dayGlyph(nws) : blendGlyph(day)}
                </span>
                <span className="min-w-0 space-y-1">
                  <DayLine day={day} nws={nws} fresh={fresh[i]} />
                  <SnowBar day={day} max={max} ski={ski} />
                </span>
                <span className={`text-right tabular-nums ${day.snowIn ? "font-semibold" : "text-muted-dim"}`}>
                  {snow(day.snowIn)}
                </span>
                <span className="text-right text-xs tabular-nums text-muted">{range(day)}</span>
              </summary>
              <div className="space-y-2 pb-3 pl-2 pt-1">
                {nws && <NwsText day={nws} />}
                {fresh[i] && <SkiWindow fresh={fresh[i]!} />}
                <p className="text-xs text-muted">
                  {!day.nightOnly && <>Day {snow(day.dayIn)}{kindNote(day.dayKind, ski)} · </>}Night {snow(day.nightIn)}
                  {kindNote(day.nightKind, ski)}
                  {day.ratio !== null && <> · {day.ratio}:1 snow ratio</>}
                  {day.precipIn !== null && <> · {formatInches(day.precipIn, 2)} water</>}
                  {(day.high !== null || day.low !== null) && (
                    <> · {day.high !== null ? `${day.high}°` : "—"} / {day.low !== null ? `${day.low}°` : "—"}</>
                  )}
                </p>
                <HourlyChart day={day} index={i} ski={ski} />
                <ul className="space-y-0.5 text-xs">
                  {day.models.map((m) => (
                    <ModelLine key={m.key} total={m} />
                  ))}
                </ul>
              </div>
            </details>
          </li>
          );
        })}
      </ul>

      {blend.verification && <Verification v={blend.verification} />}

      <p className="mt-2 text-xs text-muted-dim">
        {nwsByDate.size > 0 ? (
          <>
            Temperatures, chances and words for the first {nwsByDate.size} days are the National Weather Service&rsquo;s
            {nwsUpdated ? `, issued ${formatDateTime(nwsUpdated)}` : ""}; after that, the blend&rsquo;s. Snow is the blend
            throughout: {" "}
          </>
        ) : (
          nwsFeed.error && <>NWS&rsquo;s forecast couldn&rsquo;t be loaded, so temperatures are the blend&rsquo;s. </>
        )}
        {blend.loaded.length} models blended, weighted by how well each does at each range
        {blend.verification ? " and by how its recent forecasts here compared with what fell" : ""}{blend.verification?.type ? ", with the rain/snow line tuned to what nearby gauges measured" : ""}; each
        one&rsquo;s rain and snow is split and its snow ratio worked out from its own temperatures through the air
        above this spot{here && ` (${here})`}.{" "}
        {ski && (
          <>
            An orange row is a powder day: {POWDER_IN}″ or more of light, dry snow, not mixed with rain, from 4 PM the day before through 4 PM, overnight or while the lifts run; a faint orange edge, a coating of 1–3″. A blue row is as deep but mostly heavy and wet: groomers, not trees. Rain while the lifts run makes it a rain day, and rain since the day before&rsquo;s morning leaves an icy crust (or slush, if it doesn&rsquo;t freeze) unless {BURY_IN}″ or more of snow has covered it.{" "}
          </>
        )}
        Snow under 10.5:1 counts as heavy and wet; a quarter or more of the
        water as rain, or a tenth as sleet or freezing rain, makes it a mix. The range runs from the lowest to the highest model. Tap a day for
        each model.
        {failed.length > 0 && ` Missing this time: ${failed.join(", ")}.`}{" "}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
          {OPEN_METEO_ATTRIBUTION}
        </a>
        .{feed.error && ` Couldn’t refresh: ${feed.error}`}
      </p>
    </div>
  );
}
