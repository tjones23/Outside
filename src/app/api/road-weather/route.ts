import { connection, type NextRequest } from "next/server";
import { getRoadWeather } from "@/lib/sources/cached";
import { respond } from "@/lib/sources/respond";

/** CDOT's road weather stations (COtrip), for the map. `enabled: false` without a COtrip key. */
export async function GET(request: NextRequest) {
  await connection();
  return respond("road weather stations", await getRoadWeather(), (data) => data, request);
}
