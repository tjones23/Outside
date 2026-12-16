"use client";

import { ECMWF_SCALES, ECMWF_STEPS_IN, type EcmwfKind, type EcmwfView } from "@/lib/ecmwf-render";

const LABEL: Record<EcmwfKind, string> = { rain: "Rain", snow: "Snow", mix: "Mix", ice: "Ice" };
/** Ticks under a bar: these steps of the 14. */
const TICKS = [0, 3, 6, 9, 13];
/** Snow totals read better as snow: 10 inches of snow to 1 of water, the usual rule of thumb. */
const SNOW_RATIO = 10;

/** 0.005 → ".005", 0.1 → ".1", 2.5 → "2.5", 10 → "10": as short as the value allows. */
const inches = (n: number) => String(Number(n.toPrecision(3))).replace(/^0\./, ".");

/** What the ECMWF colors mean: a bar per kind, the totals' snow in inches of snow. */
export function EcmwfScales({ view }: { view: EcmwfView }) {
  const kinds: EcmwfKind[] = view === "rate" ? ["rain", "snow", "mix", "ice"] : ["rain", "snow", "mix"];
  const steps = ECMWF_STEPS_IN[view];
  return (
    <div className="flex flex-col gap-1">
      {kinds.map((kind) => {
        const colors = ECMWF_SCALES[kind];
        const scale = view === "total" && kind === "snow" ? SNOW_RATIO : 1;
        const gradient = colors.map((c, i) => `${c} ${(i / (colors.length - 1)) * 100}%`).join(", ");
        return (
          <div key={kind} className="flex items-start gap-2">
            <span className="w-8 shrink-0 leading-[10px] text-muted">{LABEL[kind]}</span>
            <div className="min-w-0 flex-1">
              <div className="h-2.5 rounded-sm" style={{ background: `linear-gradient(to right, ${gradient})` }} />
              {(scale !== 1 || kind === kinds.at(-1)) && (
                <div className="mt-0.5 flex justify-between text-[10px] tabular-nums text-muted-dim">
                  {TICKS.map((t) => (
                    <span key={t}>
                      {inches(steps[t] * scale)}
                      {t === 13 && "+"}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
      <span className="mt-0.5 block text-muted-dim">
        {view === "total"
          ? "Inches of water from now to 9 a.m. each day; snow in inches of snow at 10:1."
          : "Average over the 3 or 6 hours before each time; ice is freezing rain or sleet."}
      </span>
    </div>
  );
}
