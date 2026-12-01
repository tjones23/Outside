import { connection, type NextRequest } from "next/server";
import { getRoadMap } from "@/lib/sources/cached";
import { respond } from "@/lib/sources/respond";

/**
 * Colorado's state highways colored by reported condition, with incidents and
 * planned closures, from CDOT's COtrip — for the map's roads layer. A few
 * hundred KB of lines, gzipped to about a third. `enabled: false` when the
 * server has no COtrip key.
 */
export async function GET(request: NextRequest) {
  await connection();
  return respond("road conditions", await getRoadMap(), (data) => data, request);
}
