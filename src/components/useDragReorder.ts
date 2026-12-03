"use client";

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

/** A row being dragged: where it started, how far it's moved, and where it would land. */
type Drag = {
  id: string;
  from: number;
  over: number;
  startY: number;
  dy: number;
  /** Each row's top and height when the drag began. */
  rows: { top: number; height: number }[];
};

/** Where a row dragged `dy` pixels from `from` would land. */
function dropIndex(rows: Drag["rows"], from: number, dy: number): number {
  const center = rows[from].top + rows[from].height / 2 + dy;
  let index = 0;
  rows.forEach((r, j) => {
    if (j !== from && r.top + r.height / 2 < center) index++;
  });
  return index;
}

/** How far row `j` shifts to make room while another row is dragged. */
function shiftFor(drag: Drag, j: number): number {
  if (j === drag.from) return drag.dy;
  const gap = drag.rows[drag.from].height;
  if (drag.from < j && j <= drag.over) return -gap;
  if (drag.over <= j && j < drag.from) return gap;
  return 0;
}

/** Grip button styles: a big target that never scrolls the page under a finger. */
export const DRAG_HANDLE_CLASS =
  "shrink-0 cursor-grab touch-none rounded-lg px-3 py-3 text-lg leading-none text-muted hover:bg-surface-2 hover:text-text";

/**
 * Drag-to-reorder for a list of rows. A mouse can grab a row anywhere except
 * its other buttons; touch only by the row's grip, so the rest still scrolls
 * the page. The grip's arrow keys move a row one place for the keyboard.
 *
 * `onDrop(id, index)` gets the row's new index in `ids`; `onStep(id, ±1)` a
 * one-place move.
 */
export function useDragReorder(
  ids: string[],
  onDrop: (id: string, index: number) => void,
  onStep: (id: string, delta: -1 | 1) => void,
) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const rowEls = useRef(new Map<string, HTMLLIElement>());

  const start = (e: PointerEvent<HTMLLIElement>, id: string, from: number) => {
    if (e.button !== 0) return;
    const target = e.target as Element;
    const onHandle = target.closest("[data-drag-handle]") !== null;
    if (!onHandle && (e.pointerType !== "mouse" || target.closest("button, a, input, select"))) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rows = ids.map((rowId) => {
      const rect = rowEls.current.get(rowId)?.getBoundingClientRect();
      return { top: rect?.top ?? 0, height: rect?.height ?? 0 };
    });
    setDrag({ id, from, over: from, startY: e.clientY, dy: 0, rows });
  };

  const move = (e: PointerEvent<HTMLLIElement>) => {
    if (!drag) return;
    const dy = e.clientY - drag.startY;
    setDrag({ ...drag, dy, over: dropIndex(drag.rows, drag.from, dy) });
  };

  const end = () => {
    if (!drag) return;
    if (drag.over !== drag.from) onDrop(drag.id, drag.over);
    setDrag(null);
  };

  /** Props for row `index` (whose id is `id`); inert unless `enabled`. */
  const rowProps = (id: string, index: number, enabled: boolean) => {
    const dragging = drag?.id === id;
    const style: CSSProperties | undefined = drag ? { transform: `translateY(${shiftFor(drag, index)}px)` } : undefined;
    return {
      ref: (el: HTMLLIElement | null) => {
        if (el) rowEls.current.set(id, el);
        else rowEls.current.delete(id);
      },
      onPointerDown: enabled ? (e: PointerEvent<HTMLLIElement>) => start(e, id, index) : undefined,
      onPointerMove: enabled ? move : undefined,
      onPointerUp: enabled ? end : undefined,
      onPointerCancel: enabled ? () => setDrag(null) : undefined,
      className: dragging
        ? "relative z-10 cursor-grabbing select-none bg-surface-2 shadow-lg"
        : `relative bg-surface ${enabled ? "cursor-grab select-none" : ""} ${drag ? "transition-transform duration-150" : ""}`,
      style,
    };
  };

  /** Props for the grip button of the row `id`, called `name`, at `index`. */
  const handleProps = (id: string, name: string, index: number) => ({
    type: "button" as const,
    "data-drag-handle": true,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      onStep(id, e.key === "ArrowUp" ? -1 : 1);
    },
    "aria-label": `Reorder ${name}, position ${index + 1} of ${ids.length}. Use the up and down arrow keys to move it.`,
  });

  return { rowProps, handleProps };
}
