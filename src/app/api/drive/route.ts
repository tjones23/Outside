import { connection, type NextRequest } from "next/server";
import { parseCoord } from "@/lib/point-forecast";
import { getDrive } from "@/lib/sources/cached";
import { badRequest, respond } from "@/lib/sources/respond";

/**
 * The drive to a Colorado resort, stretch by stretch:
 * `?resort=<id>`, plus `&lat=39.6&lon=-106.4` to start from the town nearest
 * there. The page rounds the position to a tenth of a degree before sending
 * it; that's all routing needs. `enabled: false` when the server has no
 * COtrip key, `covered: false` for a resort with no drive.
 */
export async function GET(request: NextRequest) {
  await connection();
  const params = request.nextUrl.searchParams;
  const resort = params.get("resort") ?? "";
  if (!/^[0-9a-f]{40}$/.test(resort)) return badRequest("resort must be a resort id.");
  let you: [number, number] | null = null;
  if (params.has("lat") || params.has("lon")) {
    const coord = parseCoord(params.get("lat"), params.get("lon"));
    if (!coord) return badRequest("lat and lon must be valid coordinates.");
    you = [coord.lat, coord.lon];
  }
  return respond("the drive", await getDrive(resort, you), (data) => data, request);
}
