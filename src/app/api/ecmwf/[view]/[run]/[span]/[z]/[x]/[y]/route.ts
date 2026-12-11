import { connection } from "next/server";
import { ECMWF_MAX_NATIVE_ZOOM, ECMWF_VIEWS, parseSpan, type EcmwfView } from "@/lib/ecmwf-render";
import { ECMWF_EMPTY_TILE, ecmwfTile } from "@/lib/sources/ecmwf-frames";

/**
 * One ECMWF precipitation tile: `/api/ecmwf/total/1796947200/18-240/5/8/11.png`
 * — a view, a run, the two steps it spans, and the tile.
 *
 * A run's frames never change, so tiles are cached hard. Spots where nothing
 * falls get an empty tile rather than a 404, so the browser has nothing to log.
 */

const INT = /^\d{1,10}$/;

function png(body: Uint8Array): Response {
  return new Response(new Uint8Array(body), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400, immutable" },
  });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ view: string; run: string; span: string; z: string; x: string; y: string }> },
) {
  await connection();
  const { view, run, span, z, x, y } = await params;
  const yNum = y.replace(/\.png$/, "");
  const steps = parseSpan(span);
  if (!ECMWF_VIEWS.includes(view as EcmwfView) || !steps || ![run, z, x, yNum].every((part) => INT.test(part))) {
    return new Response(null, { status: 404 });
  }
  const zoom = Number(z);
  if (zoom > ECMWF_MAX_NATIVE_ZOOM) return png(ECMWF_EMPTY_TILE);

  const tile = await ecmwfTile(view as EcmwfView, Number(run), steps.from, steps.to, zoom, Number(x), Number(yNum));
  if (tile === null) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return png(tile === "empty" ? ECMWF_EMPTY_TILE : tile);
}
