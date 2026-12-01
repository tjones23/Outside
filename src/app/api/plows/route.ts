import { connection, type NextRequest } from "next/server";
import { getPlows } from "@/lib/sources/cached";
import { respond } from "@/lib/sources/respond";

/** CDOT snowplows out working now (COtrip), for the map. `enabled: false` without a COtrip key. */
export async function GET(request: NextRequest) {
  await connection();
  return respond("snowplows", await getPlows(), (data) => data, request);
}
