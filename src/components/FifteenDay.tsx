"use client";

import { useState, type PointerEvent } from "react";
import { useSnowHeight } from "@/lib/client-store";
import { formatDateTime, formatInches, formatSnow, formatSnowRange } from "@/lib/format";
import { BLEND_MODELS, OPEN_METEO_ATTRIBUTION } from "@/lib/openmeteo";
import { dayGlyph } from "@/lib/point-forecast";
import { freshHighlight, freshLine, freshName, freshSnow, POWDER_IN } from "@/lib/powder-day";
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
import { usePoll } from "./providers/usePoll";
import { ErrorNote, Loading, Segmented } from "./ui/controls";

const MINUTE = 60 * 1000;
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

function KindLegend({ powder }: { powder: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-label="Snow types">
      {KIND_ORDER.map((k) => (
        <li key={k} className="flex items-center gap-1.5">
          <span className={`inline-block h-2.5 w-2.5 rounded-sm ${KINDS[k].bg}`} aria-hidden="true" />
          {KINDS[k].label}
        </li>
      ))}
      {powder && (
        <li className="flex items-center gap-1.5 font-medium text-powder" title={`${POWDER_IN}″ or more from 4 PM the day before to 4 PM`}>
          <span className="inline-block h-2.5 w-1 rounded-sm bg-powder" aria-hidden="true" />
          Powder day
        </li>
      )}
    </ul>
  );
}



/**
 * The blend as a bar, its day and night halves each in their snow type's
 * color, and the models' spread as a faint track behind it; all rows on one
 * scale so days compare at a glance.
 */
function SnowBar({ day, max }: { day: BlendDay; max: number }) {
  const pct = (v: number | null) => (v === null || max <= 0 ? 0 : Math.min(100, (v / max) * 100));
  const lo = pct(day.lowIn);
  const hi = pct(day.highIn);
  const halves = [
    { key: "day", inches: day.dayIn, kind: day.dayKind },
    { key: "night", inches: day.nightIn, kind: day.nightKind },
  ].filter((h) => pct(h.inches) > 0);
  const kinds = halves.map((h) => (h.kind ? KINDS[h.kind].label.toLowerCase() : null)).filter(Boolean);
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

function hourLine(h: BlendHour): string {
  const parts = [clock(h.hour)];
  if (h.snowIn >= 0.01) parts.push(`${formatInches(h.snowIn, 2)} snow`, h.kind ? KINDS[h.kind].label.toLowerCase() : "");
  else if (h.precipIn >= 0.01) parts.push(`rain, ${formatInches(h.precipIn, 2)} water`);
  else parts.push("dry");
  if (h.tempF !== null) parts.push(`${h.tempF}°`);
  return parts.filter(Boolean).join(" · ");
}

/**
 * One day's snow hour by hour, 6 AM to 6 AM, each bar in its snow type's
 * color; rain alone shows as a gray tick on the baseline. Tap or hover for an
 * hour's numbers.
 */
function HourlyChart({ day }: { day: BlendDay }) {
  const hours = day.hours ?? [];
  const peakIndex = hours.reduce((best, h, i) => (h.snowIn > (hours[best]?.snowIn ?? -1) ? i : best), 0);
  const [picked, setPicked] = useState<number | null>(null);
  if (hours.length === 0) return null;

  // Slot 0 is 6 AM; the first day starts wherever now is.
  const first = (hours[0].hour - 6 + 24) % 24;
  const slots = Math.max(24, first + hours.length);
  const peak = Math.max(0, ...hours.map((h) => h.snowIn));
  // Never scale below an inch an hour, so a light hour looks light rather than
  // filling the chart just because the rest of the day is lighter still.
  const top = Math.max(1, peak);
  const anySnow = hours.some((h) => h.snowIn >= 0.01);
  const anyRain = hours.some((h) => h.snowIn < 0.01 && h.precipIn >= 0.01);
  const shown = picked ?? (anySnow ? peakIndex : null);
  const slotWidth = 100 / slots;

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const slot = Math.floor(((e.clientX - box.left) / box.width) * slots);
    const i = slot - first;
    setPicked(i >= 0 && i < hours.length ? i : null);
  };

  return (
    <div className="relative rounded-xl border border-line bg-surface-2 px-3 pb-2 pt-2">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-text">Hour by hour</span>
        <span className="truncate tabular-nums text-muted">
          {shown !== null ? hourLine(hours[shown]) : anyRain ? "Rain, no snow" : "No snow"}
        </span>
      </div>
      <div
        className="relative h-20 touch-none select-none"
        role="img"
        aria-label={`Snow each hour, ${hours.filter((h) => h.snowIn >= 0.01).length} snowy hours, peaking at ${formatInches(peak, 2)} an hour`}
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setPicked(null)}
      >
        {/* Night, 6 PM to 6 AM. */}
        <span className="absolute inset-y-0 rounded bg-line/50" style={{ left: `${12 * slotWidth}%`, width: `${12 * slotWidth}%` }} />
        <span className="absolute inset-x-0 top-0 border-t border-dashed border-line" />
        <span className="absolute left-0 top-0.5 text-[10px] leading-none tabular-nums text-muted-dim">
          {formatInches(top, 2)}/hr
        </span>
        <span className="absolute inset-x-0 bottom-0 border-t border-line" />
        {hours.map((h, i) => {
          const left = (first + i) * slotWidth;
          const on = shown === i;
          if (h.snowIn < 0.01) {
            if (h.precipIn < 0.01) return null;
            return (
              <span
                key={h.time}
                className="absolute bottom-0 h-[3px] rounded-t-sm bg-muted-dim"
                style={{ left: `calc(${left}% + 1px)`, width: `calc(${slotWidth}% - 2px)` }}
              />
            );
          }
          return (
            <span
              key={h.time}
              className={`absolute bottom-0 rounded-t-sm ${kindBg(h.kind)} ${on ? "" : picked !== null ? "opacity-60" : ""}`}
              style={{
                left: `calc(${left}% + 1px)`,
                width: `calc(${slotWidth}% - 2px)`,
                height: `max(${(h.snowIn / top) * 100}%, 2px)`,
              }}
            />
          );
        })}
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
      {anyRain && <p className="mt-1 text-[10px] text-muted-dim">Gray ticks: rain without snow.</p>}
      {/* Clip a wrapper, not the table: browsers don't reliably clip a table's caption. */}
      <div className="sr-only">
        <table>
          <caption>Snow each hour</caption>
          <tbody>
            {hours.map((h) => (
              <tr key={h.time}>
                <td>{hourLine(h)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
function DayLine({ day, nws }: { day: BlendDay; nws: ForecastDay | undefined }) {
  const high = nws ? nws.high : day.high;
  const low = nws ? nws.low : day.low;
  return (
    <span className="block truncate text-xs leading-tight">
      {high !== null && <span className="font-medium tabular-nums text-text">{temp(high)}</span>}
      {high !== null && low !== null && <span className="text-muted-dim"> / </span>}
      {low !== null && <span className="tabular-nums text-muted">{temp(low)}</span>}
      {nws?.precipChance ? <span className="text-muted"> · {nws.precipChance}%</span> : null}
      {nws?.summary && <span className="text-muted"> · {nws.summary}</span>}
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
const kindNote = (kind: SnowKind | null) => (kind ? ` (${KINDS[kind].label.toLowerCase()})` : "");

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
 * `baseFt` / `topFt` get their own totals.
 */
export function FifteenDay({
  lat,
  lon,
  elevationFt = null,
  baseFt = null,
  topFt = null,
}: {
  lat: number;
  lon: number;
  elevationFt?: number | null;
  baseFt?: number | null;
  topFt?: number | null;
}) {
  const feed = usePoll<SnowBlendData>(blendUrl(lat, lon, elevationFt, baseFt, topFt), 30 * MINUTE, {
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
  const fresh = days.map((_, i) => freshSnow(days, i));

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

      <div className={`${COLUMNS} pb-1 text-xs text-muted-dim`}>
        <span className="col-span-3">
          <KindLegend powder={fresh.some((f) => f?.level === "powder")} />
        </span>
        <span className="text-right" aria-hidden="true">Snow</span>
        <span className="text-right" aria-hidden="true">Range</span>
      </div>
      <ul className="divide-y divide-line-soft border-y border-line-soft">
        {days.map((day, i) => {
          const nws = nwsByDate.get(day.date);
          return (
          <li key={`${day.date}-${day.nightOnly ? "n" : "d"}`} className={freshHighlight(fresh[i]?.level ?? null)}>
            <details>
              <summary className={`${COLUMNS} cursor-pointer list-none py-1.5 hover:bg-text/5 [&::-webkit-details-marker]:hidden`}>
                <span className="min-w-0 leading-tight">
                  <span className={`block font-medium ${fresh[i]?.level === "powder" ? "text-powder" : ""}`}>{dayLabel(day, i)}</span>
                  <span className="block text-xs text-muted-dim">{shortDate(day.date)}</span>
                  {fresh[i]?.level && fresh[i]?.level !== "dusting" && (
                    <span className="sr-only">, {freshName(fresh[i]!.level!)}</span>
                  )}
                </span>
                <span className="text-center text-base" aria-hidden="true">
                  {nws ? dayGlyph(nws) : blendGlyph(day)}
                </span>
                <span className="min-w-0 space-y-1">
                  <DayLine day={day} nws={nws} />
                  <SnowBar day={day} max={max} />
                </span>
                <span className={`text-right tabular-nums ${day.snowIn ? "font-semibold" : "text-muted-dim"}`}>
                  {snow(day.snowIn)}
                </span>
                <span className="text-right text-xs tabular-nums text-muted">{range(day)}</span>
              </summary>
              <div className="space-y-2 pb-3 pl-2 pt-1">
                {nws && <NwsText day={nws} />}
                {freshLine(fresh[i]) && (
                  <p className={`text-xs font-medium ${fresh[i]?.level === "powder" ? "text-powder" : "text-muted"}`}>{freshLine(fresh[i])}</p>
                )}
                <p className="text-xs text-muted">
                  {!day.nightOnly && <>Day {snow(day.dayIn)}{kindNote(day.dayKind)} · </>}Night {snow(day.nightIn)}
                  {kindNote(day.nightKind)}
                  {day.ratio !== null && <> · {day.ratio}:1 snow ratio</>}
                  {day.precipIn !== null && <> · {formatInches(day.precipIn, 2)} water</>}
                  {(day.high !== null || day.low !== null) && (
                    <> · {day.high !== null ? `${day.high}°` : "—"} / {day.low !== null ? `${day.low}°` : "—"}</>
                  )}
                </p>
                <HourlyChart day={day} />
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
        above this spot{here && ` (${here})`}. An orange row is a powder day: {POWDER_IN}″ or more of fresh snow, not mixed with rain, from 4 PM the day before through 4 PM, overnight or while the lifts run; a faint orange edge, a coating of 1–3″. Snow under 10.5:1 counts as heavy and wet; a quarter or more of the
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
