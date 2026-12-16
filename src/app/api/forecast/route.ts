import { connection, type NextRequest } from "next/server";
import { FORECAST_PRODUCTS, isForecastProduct } from "@/lib/forecast";
import { knownTimeZone } from "@/lib/ecmwf-render";
import { getForecast } from "@/lib/sources/cached";
import { badRequest, respond } from "@/lib/sources/respond";

/**
 * One forecast animation's frames: `?product=hrrr-refd`. `tz` (an IANA zone,
 * the browser's) sets which hour the ECMWF daily totals land on; UTC without it.
 */
export async function GET(request: NextRequest) {
  await connection();
  const product = request.nextUrl.searchParams.get("product");
  if (!isForecastProduct(product)) {
    return badRequest(`product must be one of ${FORECAST_PRODUCTS.map((p) => p.id).join(", ")}`);
  }
  const timeZone = knownTimeZone(request.nextUrl.searchParams.get("tz")) ?? "UTC";
  return respond("the forecast", await getForecast(product, Date.now(), timeZone), (data) => data, request);
}
