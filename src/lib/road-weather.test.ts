import { describe, expect, it } from "vitest";
import { jsonFixture } from "./__fixtures__/load";
import { compass, parsePlows, parseWeatherStations, surfaceStatus } from "./road-weather";

/**
 * Real COtrip records from 1 Dec 2026, about 17:05 UTC: eight weather
 * stations (Vail Pass, Monarch Pass, one silent since 2023, one in error, one
 * seeing light snow, one with a broken anemometer, two wet ones near
 * Silverthorne and Frisco) and ten vehicles from the fleet feed.
 */
const FIXTURE = jsonFixture("cotrip-road-weather.json") as {
  newestFixSeconds: number;
  weatherStations: unknown;
  snowPlows: unknown;
};
const NOW = FIXTURE.newestFixSeconds * 1000 + 60_000;

describe("road weather stations", () => {
  const stations = parseWeatherStations(FIXTURE.weatherStations, NOW);
  const byName = (part: string) => stations.find((s) => s.name.includes(part));

  it("drops stations that are in error or haven't reported for hours", () => {
    expect(stations).toHaveLength(6);
    expect(byName("3.8 mile West of Eisenhower")).toBeUndefined(); // last heard from in 2023
    expect(byName("West 104th Avenue")).toBeUndefined(); // communication error
  });

  it("converts Celsius and m/s to °F and mph, and reads the pavement", () => {
    expect(byName("Vail Pass Summit")).toMatchObject({
      at: [39.529578, -106.216874],
      airF: 31,
      surfaceF: 26,
      windMph: 3,
      gustMph: 5,
      windFrom: "SE",
      humidity: 60,
      friction: 0.82,
      surface: "Dry",
      surfaceKind: "dry",
      precipitation: null,
    });
  });

  it("reads NTCIP surface codes, including a 'watch' as possible, not present", () => {
    expect(byName("Monarch Pass")).toMatchObject({ airF: 29, surfaceF: null, surface: "Ice possible", surfaceKind: "ice" });
    expect(byName("Main Street Frisco")).toMatchObject({ airF: 24, surface: "Wet", surfaceKind: "wet" });
    expect(byName("US-6/CO-9 Silverthorne")).toMatchObject({ surface: "Damp", surfaceKind: "wet" });
    expect(surfaceStatus("9")).toEqual({ label: "Snow", kind: "snow" });
    expect(surfaceStatus("13")).toEqual({ label: "Frost", kind: "ice" });
    expect(surfaceStatus("2")).toEqual({ label: null, kind: "unknown" });
    expect(surfaceStatus(null)).toEqual({ label: null, kind: "unknown" });
  });

  it("passes on what the precipitation sensor sees", () => {
    expect(byName("West Beavertail Tunnel")?.precipitation).toBe("Snow slight");
  });

  it("throws out an impossible gust but keeps the steady wind", () => {
    expect(byName("Sterling")).toMatchObject({ windMph: 41, gustMph: null });
  });

  it("copes with junk", () => {
    expect(parseWeatherStations(null, NOW)).toEqual([]);
    expect(
      parseWeatherStations(
        {
          features: [
            { geometry: { coordinates: [0, 0] }, properties: { lastUpdated: new Date(NOW).toISOString() } },
            {
              geometry: { coordinates: [-106, 39.5] },
              properties: {
                id: "x",
                lastUpdated: new Date(NOW).toISOString(),
                sensors: [
                  { type: "temperature", currentReading: "" },
                  { type: "humidity", currentReading: "140" },
                ],
              },
            },
          ],
        },
        NOW,
      ),
    ).toMatchObject([{ id: "x", name: "Road weather station", airF: null, humidity: null, surfaceKind: "unknown" }]);
  });
});

describe("snowplows", () => {
  const plows = parsePlows(FIXTURE.snowPlows, NOW);

  it("keeps only snowplows out driving with a fresh fix", () => {
    // Out of ten: four driving plows. Not the parked plows, the one silent
    // for a week, or the pickup and tractor that are also driving.
    expect(plows.map((p) => p.id).sort()).toEqual(["b7A2", "b939", "bD1C", "bDCE"]);
  });

  it("converts km/h to mph and keeps the heading", () => {
    expect(plows.find((p) => p.id === "bD1C")).toMatchObject({ bearing: 150, mph: 8 });
    expect(plows.find((p) => p.id === "b939")).toMatchObject({ bearing: 0, mph: 41 });
  });

  it("forgets a plow whose last fix is too old", () => {
    expect(parsePlows(FIXTURE.snowPlows, NOW + 60 * 60 * 1000)).toEqual([]);
  });

  it("counts a plow as working when it's moving, whatever its status says", () => {
    const record = (info: string, speed: number) => ({
      avl_location: {
        vehicle: { id: info, type: "Snow Plow" },
        position: { latitude: 39.6, longitude: -106, bearing: null, speed },
        current_status: { state: "Active", info },
        source: { collection_timestamp: NOW / 1000 },
      },
    });
    const out = parsePlows({ features: [record("Parked", 30), record("Parked", 0)] }, NOW);
    expect(out).toEqual([{ id: "Parked", at: [39.6, -106], bearing: null, mph: 19, reportedAt: NOW }]);
  });

  it("names a heading", () => {
    expect(compass(0)).toBe("N");
    expect(compass(150)).toBe("SE");
    expect(compass(359)).toBe("N");
    expect(compass(-90)).toBe("W");
  });
});
