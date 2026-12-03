import { describe, expect, it } from "vitest";
import { parseMapCamera } from "./client-store";

describe("parseMapCamera", () => {
  const camera = { lat: 39.6, lon: -106.1, zoom: 8.5, bearing: -20, pitch: 45 };

  it("keeps a whole camera", () => {
    expect(parseMapCamera(camera)).toEqual(camera);
  });

  it("drops a camera with a part missing, not a number, or off the globe", () => {
    expect(parseMapCamera({ ...camera, pitch: undefined })).toBeNull();
    expect(parseMapCamera({ ...camera, zoom: "8" })).toBeNull();
    expect(parseMapCamera({ ...camera, lat: Number.NaN })).toBeNull();
    expect(parseMapCamera({ ...camera, lat: 91 })).toBeNull();
    expect(parseMapCamera({ ...camera, lon: -181 })).toBeNull();
    expect(parseMapCamera(null)).toBeNull();
    expect(parseMapCamera("garbage")).toBeNull();
  });
});
