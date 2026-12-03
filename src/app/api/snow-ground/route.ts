import { connection, type NextRequest } from "next/server";
import { parseCoord, parseFeet } from "@/lib/point-forecast";
import { getSnowGround } from "@/lib/sources/cached";
import { badRequest, respond } from "@/lib/sources/respond";

/**
 * The nearest SNOTEL station's snow depth and new snow:
 * `?lat=39.6&lon=-106.4`, plus `&elev=10200` (feet) to prefer a station near
 * that height.
 */
export async function GET(request: NextRequest) {
  await connection();
  const params = request.nextUrl.searchParams;
  const coord = parseCoord(params.get("lat"), params.get("lon"));
  if (!coord) return badRequest("lat and lon must be valid coordinates.");
  const elev = parseFeet(params.get("elev"));
  if (elev === undefined) return badRequest("elev must be a height in feet.");
  return respond("snow on the ground", await getSnowGround(coord.lat, coord.lon, elev), (data) => data, request);
}
