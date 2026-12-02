import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Resort } from "./resorts";
import { WEBCAM_FEEDS, webcamFeed } from "./webcams";
import { brownriceSnapshotUrl, brownriceWatchUrl } from "./webcams-brownrice";
import { hdrelayFrameUrl, hdrelayPosterUrl, hdrelayWatchUrl, parseHttpDate } from "./webcams-hdrelay";
import { parseRoundshotLocation, roundshotLatestUrl } from "./webcams-roundshot";
import { snowcomStillUrl } from "./webcams-snowcom";
import { camstreamerEmbedUrl, parseCamstreamerLocation, youtubeThumbUrl } from "./webcams-youtube";

describe("Roundshot", () => {
  it("asks for the newest capture at the default size", () => {
    expect(roundshotLatestUrl("792")).toBe("https://backend.roundshot.com/cams/792/default");
  });

  it("reads the capture time from the image's path, in the camera's own zone", () => {
    const location =
      "https://storage2.roundshot.com/5b3ab5d9e595c0.07657788/2026-12-02/11-30-00/2026-12-02-11-30-00_default.jpg";
    expect(parseRoundshotLocation(location, "America/Los_Angeles")).toEqual({
      imageUrl: location,
      takenAt: Date.parse("2026-12-02T19:30:00Z"),
    });
  });

  it("follows daylight time", () => {
    const location = "https://storage4.roundshot.com/x/2026-07-04/12-30-00/2026-07-04-12-30-00_default.jpg";
    expect(parseRoundshotLocation(location, "America/Denver").takenAt).toBe(Date.parse("2026-07-04T18:30:00Z"));
  });

  it("won't pass on an image from anywhere else", () => {
    expect(() => parseRoundshotLocation("https://example.com/2026-12-02/11-30-00/a.jpg", "UTC")).toThrow(/off Roundshot/);
    expect(() => parseRoundshotLocation("http://storage2.roundshot.com/2026-12-02/11-30-00/a.jpg", "UTC")).toThrow();
  });

  it("throws when the path has no capture time", () => {
    expect(() => parseRoundshotLocation("https://storage2.roundshot.com/offline.jpg", "UTC")).toThrow(/capture time/);
  });
});

describe("HDRelay", () => {
  it("builds poster, player and frame URLs", () => {
    const cam = "cam_arapahoe_basin_pali_cam_1790623627806";
    expect(hdrelayPosterUrl(cam)).toBe(`https://watch.hdrelay.io/api/public/poster/${cam}`);
    expect(hdrelayWatchUrl(cam)).toBe(`https://watch.hdrelay.io/player.html?cam=${cam}`);
    expect(hdrelayFrameUrl("8611e276-7ee5-42c0-b8cd-d9e1890e1cd4")).toBe(
      "https://img.hdrelay.com/frames/8611e276-7ee5-42c0-b8cd-d9e1890e1cd4/default/last.jpg",
    );
    expect(hdrelayFrameUrl("f5145304-44dc-475f-a654-8a7bacee1e81", "sugar")).toMatch(/\/sugar\/last\.jpg$/);
  });

  it("reads Last-Modified", () => {
    expect(parseHttpDate("Wed, 02 Dec 2026 19:40:24 GMT")).toBe(Date.parse("2026-12-02T19:40:24Z"));
    expect(parseHttpDate(null)).toBeNull();
    expect(parseHttpDate("yesterday")).toBeNull();
  });
});

describe("YouTube and CamStreamer", () => {
  it("builds a live thumbnail URL", () => {
    expect(youtubeThumbUrl("gAftCYziGW4", "maxresdefault_live")).toBe(
      "https://i.ytimg.com/vi/gAftCYziGW4/maxresdefault_live.jpg",
    );
  });

  it("builds a CamStreamer embed URL, old style and new", () => {
    expect(camstreamerEmbedUrl("embed/7WfyGuaHvti06WYRCx5L1XdgpKWyxHqN0iaDpKR4")).toBe(
      "https://camstreamer.com/embed/7WfyGuaHvti06WYRCx5L1XdgpKWyxHqN0iaDpKR4",
    );
    expect(camstreamerEmbedUrl("yt-embed/27319755785400e/S-362")).toBe("https://camstreamer.com/yt-embed/27319755785400e/S-362");
  });

  it("reads the video a CamStreamer embed redirects to", () => {
    expect(parseCamstreamerLocation("https://www.youtube.com/embed/gAftCYziGW4?autoplay=1&mute=1")).toBe("gAftCYziGW4");
    expect(parseCamstreamerLocation("https://www.youtube-nocookie.com/embed/-8keQPZV3rw")).toBe("-8keQPZV3rw");
  });

  it("throws on a redirect to anything but a YouTube video", () => {
    expect(() => parseCamstreamerLocation("https://camstreamer.com/offline")).toThrow(/YouTube/);
    expect(() => parseCamstreamerLocation("https://www.youtube.com/embed/live_stream?channel=x")).toThrow(/YouTube/);
    expect(() => parseCamstreamerLocation("https://evil.example/embed/gAftCYziGW4")).toThrow(/YouTube/);
  });
});

describe("Brownrice and snow.com", () => {
  it("builds a Brownrice snapshot and player URL", () => {
    expect(brownriceSnapshotUrl("keystonedercum")).toBe("https://player.brownrice.com/snapshot/keystonedercum");
    expect(brownriceWatchUrl("keystonedercum")).toBe("https://player.brownrice.com/embed/keystonedercum");
  });

  it("builds a snow.com still URL", () => {
    expect(snowcomStillUrl("KeySnowStake.jpg")).toBe("https://cache.snow.com/Mtncams/KeySnowStake.jpg");
  });
});

describe("WEBCAM_FEEDS", () => {
  const { resorts } = JSON.parse(readFileSync("public/resorts.json", "utf8")) as { resorts: Resort[] };
  const byId = new Map(resorts.map((r) => [r.id, r]));

  it("names each resort once, by an id in resorts.json that has a webcam page", () => {
    const ids = WEBCAM_FEEDS.map((f) => f.resortId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(byId.get(id)?.webcams, id).toBeTruthy();
  });

  it("gives every feed a real time zone and cams with distinct names", () => {
    for (const feed of WEBCAM_FEEDS) {
      expect(() => new Intl.DateTimeFormat("en-US", { timeZone: feed.timeZone }), feed.name).not.toThrow();
      expect(feed.cams.length, feed.name).toBeGreaterThan(0);
      const names = feed.cams.map((c) => c.name);
      expect(new Set(names).size, feed.name).toBe(names.length);
    }
  });

  it("keeps ids in the shape each provider uses", () => {
    for (const { cams } of WEBCAM_FEEDS) {
      for (const { name, source } of cams) {
        const id =
          source.kind === "roundshot" ? source.cam
          : source.kind === "hdrelay" ? source.cam
          : source.kind === "hdrelay-frames" ? source.camera
          : source.kind === "youtube" ? source.video
          : source.kind === "brownrice" ? source.cam
          : source.kind === "snowcom" ? source.file
          : source.embed;
        const shape = {
          roundshot: /^(\d+|[0-9a-f]{32})$/,
          hdrelay: /^cam_[a-z0-9_]+$/,
          "hdrelay-frames": /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
          youtube: /^[\w-]{11}$/,
          camstreamer: /^(embed\/[A-Za-z0-9]+(\/S-\d+)?|yt-embed\/[0-9a-f]+\/S-\d+)$/,
          brownrice: /^[a-z0-9]+$/,
          snowcom: /^[A-Za-z0-9_-]+\.jpg$/,
        }[source.kind];
        expect(id, name).toMatch(shape);
      }
    }
  });

  it("finds a resort's feed", () => {
    expect(webcamFeed("1e281ff389476a82150ad7ef7be5f1ea48edd5e5")?.name).toBe("Arapahoe Basin");
    expect(webcamFeed("nope")).toBeNull();
  });
});
