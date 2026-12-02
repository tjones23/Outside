import { connection, type NextRequest } from "next/server";
import { getWebcams } from "@/lib/sources/cached";
import { badRequest, respond } from "@/lib/sources/respond";
import { webcamFeed } from "@/lib/webcams";

/**
 * A resort's webcams' newest images: `?id=<resort id>`. Only resorts in
 * `WEBCAM_FEEDS` have them; the id picks from that list, so a request can
 * never send the server somewhere else.
 */
export async function GET(request: NextRequest) {
  await connection();
  const feed = webcamFeed(request.nextUrl.searchParams.get("id") ?? "");
  if (!feed) return badRequest("No webcams for that resort.");
  return respond(`${feed.name}'s webcams`, await getWebcams(feed), (data) => data, request);
}
