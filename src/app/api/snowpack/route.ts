import { connection, type NextRequest } from "next/server";
import { getSnowpack } from "@/lib/sources/cached";
import { respond } from "@/lib/sources/respond";

/** Every SNOTEL station's snow water against its 1991–2020 median, for the map. One shared cache entry. */
export async function GET(request: NextRequest) {
  await connection();
  return respond("snowpack", await getSnowpack(), (data) => data, request);
}
