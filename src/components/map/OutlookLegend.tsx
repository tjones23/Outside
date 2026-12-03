"use client";

import { useLegendOpen } from "@/lib/client-store";
import { availableDays, featureColors } from "@/lib/outlook";
import type { Theme } from "@/lib/theme";
import type { OutlookData, OutlookProduct } from "@/lib/types";
import { Spinner } from "../ui/controls";

/**
 * The active outlook: a day picker, then its distinct risk areas in the
 * order the center lists them (lowest risk first).
 *
 * `data` is null while the picked day loads, so the picker stays put rather
 * than vanishing between days.
 */
export function OutlookLegend({
  product,
  data,
  theme,
  onSelectDay,
}: {
  product: OutlookProduct;
  data: OutlookData | null;
  theme: Theme;
  onSelectDay: (day: number) => void;
}) {
  const { open, toggle } = useLegendOpen("outlook", true);
  const seen = new Set<string>();
  const items = (data?.features ?? []).filter((f) => {
    const key = f.label + f.detail;
    if (!f.label || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return (
    <div className="rounded-xl border border-line bg-ink/85 px-3 py-2 text-xs shadow-lg backdrop-blur-md">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 font-medium text-text"
      >
        {product.center} {product.title}
        <span className="ml-auto text-muted-dim">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <>
          <div role="group" aria-label="Outlook day" className="mt-1.5 flex flex-wrap gap-1">
            {availableDays(product.kind).map((d) => {
              const on = d === product.day;
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onSelectDay(d)}
                  className={`rounded-full border px-2 py-0.5 transition-colors ${
                    on
                      ? "border-accent/70 bg-accent/15 text-text"
                      : "border-line bg-surface text-muted hover:border-muted-dim hover:text-text"
                  }`}
                >
                  Day {d}
                </button>
              );
            })}
          </div>
          <ul className="mt-1.5 space-y-1">
            {items.slice(0, 8).map((f) => {
              const { fill, stroke } = featureColors(f, theme);
              return (
                <li key={f.label + f.detail} className="flex items-center gap-2 text-muted">
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 shrink-0 rounded-sm border"
                    style={
                      f.isHatched
                        ? {
                            borderColor: stroke,
                            backgroundImage: `repeating-linear-gradient(45deg, ${stroke} 0 1px, transparent 1px 4px)`,
                          }
                        : { background: fill, borderColor: stroke }
                    }
                  />
                  {f.detail || f.label}
                </li>
              );
            })}
            {data && items.length === 0 && <li className="text-muted-dim">No risk areas</li>}
            {!data && (
              <li className="flex items-center gap-1.5 text-muted-dim">
                <Spinner className="h-3 w-3" />
                Loading…
              </li>
            )}
          </ul>
        </>
      )}
    </div>
  );
}
