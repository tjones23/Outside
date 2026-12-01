import { connection, type NextRequest } from "next/server";
import { getRoads } from "@/lib/sources/cached";
import { respond } from "@/lib/sources/respond";

/**
 * Road conditions on the drive to each Colorado ski resort, from CDOT's
 * COtrip. `enabled: false` when the server has no COtrip key.
 */
export async function GET(request: NextRequest) {
  await connection();
  return respond("road conditions", await getRoads(), (data) => data, request);
}
