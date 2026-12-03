import { deflateSync, inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  blendCells,
  dbzTable,
  DBZ_STEPS,
  emptyCellGrid,
  indexedPng,
  kindTable,
  latToPixel,
  mrmsFileUrl,
  packRows,
  PALETTE_SIZE,
  paletteIndex,
  parseGrib2,
  pixelToLat,
  readPng,
  recentFrameTimes,
  renderTile,
  samplesOf,
  scanlines,
  TILE_SIZE,
  tileRange,
  unfilterRows,
  WET_BULB_MIX_MAX_C,
  WET_BULB_SNOW_MAX_C,
  wetBulbKinds,
  wetBulbTimes,
  type LatLonGrid,
} from "./mrms";

// --- Builders: just enough GRIB2 and PNG to look like an MRMS file -----------

/** PNG-filter `rows` (big-endian samples) with `filters[y]` on row y, as an encoder would. */
function filterRows(rows: Uint8Array[], bpp: number, filters: number[]): Uint8Array {
  const stride = rows[0].length;
  const out = new Uint8Array((stride + 1) * rows.length);
  rows.forEach((row, y) => {
    const prev = y > 0 ? rows[y - 1] : new Uint8Array(stride);
    const f = filters[y % filters.length];
    out[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? row[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predictor = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      out[y * (stride + 1) + 1 + x] = (row[x] - predictor) & 255;
    }
  });
  return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length); // CRC left zero: the reader doesn't check it
  new DataView(out.buffer).setUint32(0, data.length);
  out.set(Buffer.from(type, "latin1"), 4);
  out.set(data, 8);
  return out;
}

/**
 * A PNG of integer samples, rows filtered with each filter type in turn:
 * grayscale at 8 or 16 bits, or 8-bit RGB holding 24-bit samples.
 */
function grayPng(values: number[][], bitDepth: 8 | 16 | 24, filters = [0, 1, 2, 3, 4]): Uint8Array {
  const bpp = bitDepth / 8;
  const rows = values.map((r) => {
    const row = new Uint8Array(r.length * bpp);
    r.forEach((v, x) => {
      for (let k = 0; k < bpp; k++) row[x * bpp + k] = (v >> (8 * (bpp - 1 - k))) & 255;
    });
    return row;
  });
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, values[0].length);
  new DataView(ihdr.buffer).setUint32(4, values.length);
  ihdr[8] = bitDepth === 24 ? 8 : bitDepth;
  ihdr[9] = bitDepth === 24 ? 2 : 0;
  return Buffer.concat([
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(filterRows(rows, bpp, filters))),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

function section(num: number, length: number, fill: (dv: DataView, bytes: Uint8Array) => void = () => {}): Uint8Array {
  const bytes = new Uint8Array(length);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(0, length);
  bytes[4] = num;
  fill(dv, bytes);
  return bytes;
}

const signMagnitude16 = (v: number) => (v < 0 ? 0x8000 | -v : v);

/** A one-field GRIB2 file on a lat/lon grid, values stored as (R + X) / 10^D. */
function grib2(opts: { grid: LatLonGrid; reference: number; decimalScale: number; png: Uint8Array; packing?: number }): Uint8Array {
  const { grid } = opts;
  const micro = (deg: number) => Math.round(deg * 1e6);
  const parts = [
    section(1, 21),
    section(3, 72, (dv, b) => {
      dv.setUint32(30, grid.ni);
      dv.setUint32(34, grid.nj);
      dv.setUint32(46, micro(grid.la1));
      dv.setUint32(50, micro(grid.lo1 < 0 ? grid.lo1 + 360 : grid.lo1));
      dv.setUint32(63, micro(grid.di));
      dv.setUint32(67, micro(grid.dj));
      b[71] = 0;
    }),
    section(4, 34),
    section(5, 21, (dv, b) => {
      dv.setUint16(9, opts.packing ?? 41);
      dv.setFloat32(11, opts.reference);
      dv.setUint16(15, 0);
      dv.setUint16(17, signMagnitude16(opts.decimalScale));
      b[19] = 16;
    }),
    section(6, 6, (_, b) => (b[5] = 255)),
    (() => {
      const s = section(7, 5 + opts.png.length);
      s.set(opts.png, 5);
      return s;
    })(),
  ];
  const body = Buffer.concat(parts);
  const head = new Uint8Array(16);
  head.set(Buffer.from("GRIB", "latin1"));
  head[6] = 209; // MRMS's local discipline
  head[7] = 2;
  new DataView(head.buffer).setBigUint64(8, BigInt(16 + body.length + 4));
  return Buffer.concat([head, body, Buffer.from("7777", "latin1")]);
}

/** Kinds as `paletteIndex` takes them: their place in `PRECIP_KINDS`. */
const RAIN = 0, SNOW = 1, MIX = 2;

const GRID: LatLonGrid = { ni: 4, nj: 3, la1: 40, lo1: -100, di: 0.01, dj: 0.01 };

/** Decode a field the way the store does, minus the yielding. */
function decode(file: Uint8Array) {
  const field = parseGrib2(file);
  const png = readPng(field.png);
  const samples = unfilterRows(samplesOf(png, inflateSync(png.idat)));
  return { field, png, samples };
}

// --- Tests -------------------------------------------------------------------

describe("mrmsFileUrl / recentFrameTimes", () => {
  it("names the wet-bulb analysis at its 0.5 km level", () => {
    expect(mrmsFileUrl("Model_WetBulbTemp", 1796302800)).toBe(
      "https://mrms.ncep.noaa.gov/2D/Model_WetBulbTemp/MRMS_Model_WetBulbTemp_00.50_20261203-130000.grib2.gz",
    );
  });

  it("looks for the wet-bulb analysis from the frame's hour back", () => {
    // 15:04 UTC → 15:00, 14:00, 13:00, 12:00.
    const t = 1796302800 + 2 * 3600 + 240;
    expect(wetBulbTimes(t)).toEqual([0, 1, 2, 3].map((k) => 1796302800 + (2 - k) * 3600));
  });

  it("names NCEP's file for a frame time", () => {
    expect(mrmsFileUrl("PrecipFlag", Date.UTC(2026, 9, 8, 1, 40) / 1000)).toBe(
      "https://mrms.ncep.noaa.gov/2D/PrecipFlag/MRMS_PrecipFlag_00.00_20261008-014000.grib2.gz",
    );
  });

  it("steps back from the last four-minute mark, newest first", () => {
    const times = recentFrameTimes(Date.UTC(2026, 9, 8, 1, 47, 52), 3);
    expect(times.map((t) => new Date(t * 1000).toISOString().slice(11, 16))).toEqual(["01:44", "01:40", "01:36"]);
  });
});

describe("parseGrib2", () => {
  it("reads the grid, with longitude brought into −180..180", () => {
    const file = grib2({ grid: GRID, reference: 0, decimalScale: 0, png: grayPng([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 8) });
    const field = parseGrib2(file);
    expect(field.grid).toEqual(GRID);
    expect(field.decimalScale).toBe(0);
  });

  it("refuses what it can't decode", () => {
    expect(() => parseGrib2(new Uint8Array(32))).toThrow(/not a GRIB2/);
    const simple = grib2({ grid: GRID, reference: 0, decimalScale: 0, png: new Uint8Array(0), packing: 0 });
    expect(() => parseGrib2(simple)).toThrow(/packing template 5\.0/);
  });
});

describe("unfilterRows", () => {
  it.each([8, 16, 24] as const)("undoes every PNG filter at %i bits", (bitDepth) => {
    const max = 2 ** bitDepth;
    const values = Array.from({ length: 10 }, (_, y) => Array.from({ length: 7 }, (_, x) => (x * 977 + y * 131 + x * y * 61) % max));
    const png = readPng(grayPng(values, bitDepth));
    const samples = samplesOf(png, inflateSync(png.idat));
    // In bands, as the store does it.
    unfilterRows(samples, 0, 4);
    unfilterRows(samples, 4, 10);
    const read = (x: number, y: number) => {
      const at = y * (samples.stride + 1) + 1 + x * (bitDepth / 8);
      let v = 0;
      for (let k = 0; k < bitDepth / 8; k++) v = v * 256 + samples.data[at + k];
      return v;
    };
    expect(values.map((row, y) => row.map((_, x) => read(x, y)))).toEqual(values);
  });
});

describe("classification", () => {
  // PrecipFlag codes stored as code + 3 (R = −3); reflectivity as dBZ·10 + 999 (R = −999, D = 1);
  // wet-bulb °C as (X − 99900) / 100, in 24-bit RGB, as MRMS stores it.
  const codes = [
    [3, 3, 1, 0],
    [6, -3, 10, 7],
    [91, 96, 3, 10],
  ];
  const dbz = [
    [30, 4, 30, 50],
    [72, 30, 5, 80],
    [10, 20, 9.9, 25],
  ];
  // Only the code-10 cells' wet bulbs matter: 1.5 °C (mix) and −0.4 °C (snow).
  const wetBulbC = [
    [-5, -5, 8, 8],
    [8, 8, 1.5, 8],
    [8, 8, -5, -0.4],
  ];
  const flagFile = grib2({ grid: GRID, reference: -3, decimalScale: 0, png: grayPng(codes.map((r) => r.map((c) => c + 3)), 8) });
  const reflFile = grib2({
    grid: GRID,
    reference: -999,
    decimalScale: 1,
    png: grayPng(dbz.map((r) => r.map((d) => Math.round(d * 10) + 999)), 16),
  });
  const wetBulbFile = grib2({
    grid: GRID,
    reference: -99900,
    decimalScale: 2,
    png: grayPng(wetBulbC.map((r) => r.map((c) => Math.round(c * 100) + 99900)), 24),
  });

  const rain = (dbz: number) => Math.round(dbz + 10);
  const snow = (dbz: number) => 85 + Math.round(dbz + 10);
  const mix = (dbz: number) => 170 + Math.round(dbz + 10);

  function pack(wetBulb: Uint8Array | null) {
    const flag = decode(flagFile);
    const refl = decode(reflFile);
    const frame = emptyCellGrid(GRID);
    packRows(
      flag.samples,
      kindTable(flag.field, flag.png.bitDepth),
      refl.samples,
      dbzTable(refl.field, refl.png.bitDepth),
      wetBulb,
      frame,
      0,
      GRID.nj,
    );
    return frame;
  }

  it("reads 24-bit wet-bulb temperatures as snow, mix or rain", () => {
    const wb = decode(wetBulbFile);
    expect(wb.png.bitDepth).toBe(24);
    const kinds = wetBulbKinds(wb.field, wb.samples, new Uint8Array(GRID.ni * GRID.nj));
    // 2 snow, 3 mix, 1 rain.
    expect([...kinds]).toEqual([2, 2, 1, 1, 1, 1, 3, 1, 1, 1, 2, 2]);
  });

  it("puts the snow line just above freezing, with a mix band above it", () => {
    const at = (c: number) => {
      const file = grib2({ grid: { ...GRID, ni: 1, nj: 1 }, reference: -99900, decimalScale: 2, png: grayPng([[Math.round(c * 100) + 99900]], 24) });
      const wb = decode(file);
      return wetBulbKinds(wb.field, wb.samples, new Uint8Array(1))[0];
    };
    // 3 Dec 2026, 15:00 UTC: Denver (0.0 °C air) and Cheyenne (0.6 °C air, 0.55 °C wet
    // bulb) reported light snow under MRMS code 10, which this app had drawn as rain.
    expect(at(0)).toBe(2);
    expect(at(0.55)).toBe(2);
    expect(at(WET_BULB_SNOW_MAX_C)).toBe(2);
    expect(at(WET_BULB_SNOW_MAX_C + 0.01)).toBe(3);
    expect(at(WET_BULB_MIX_MAX_C)).toBe(3);
    expect(at(WET_BULB_MIX_MAX_C + 0.01)).toBe(1);
    // MRMS's missing value is no temperature at all.
    expect(at(-999)).toBe(0);
  });

  it("packs dBZ and kind per cell, settling cool stratiform rain by the wet bulb", () => {
    const wb = decode(wetBulbFile);
    const frame = pack(wetBulbKinds(wb.field, wb.samples, new Uint8Array(GRID.ni * GRID.nj)));
    expect([...frame.cells]).toEqual([
      // snow 30 · snow 4 (kept, for blending edges) · rain 30 · no precipitation
      snow(30), snow(4), rain(30), 0,
      // convective 72 · no coverage · cool stratiform 5 at 1.5 °C · hail 80, capped at 75
      rain(72), 0, mix(5), rain(75),
      // tropical mixes 10 and 20 · snow 9.9 · cool stratiform 25 at −0.4 °C
      rain(10), rain(20), snow(9.9), snow(25),
    ]);
    expect([...frame.blocks]).toEqual([1]);
  });

  it("draws cool stratiform rain as a mix without a wet-bulb field", () => {
    const cells = [...pack(null).cells];
    expect([cells[6], cells[11]]).toEqual([mix(5), mix(25)]);
    // Everything MRMS is sure of is unchanged.
    expect(cells[0]).toBe(snow(30));
    expect(cells[4]).toBe(rain(72));
  });
});

describe("paletteIndex / blendCells", () => {
  const rain = (dbz: number) => dbz + 10;
  const snow = (dbz: number) => 85 + dbz + 10;
  const mix = (dbz: number) => 170 + dbz + 10;

  it("steps every 5 dBZ from 5: rain, then snow, then mix", () => {
    expect(paletteIndex(5, MIX)).toBe(2 * DBZ_STEPS + 1);
    expect(paletteIndex(90, MIX)).toBe(PALETTE_SIZE - 1);
    expect(paletteIndex(4.9, RAIN)).toBe(0);
    expect(paletteIndex(5, RAIN)).toBe(1);
    expect(paletteIndex(30, SNOW)).toBe(DBZ_STEPS + 6);
    expect(paletteIndex(90, RAIN)).toBe(DBZ_STEPS);
    expect(paletteIndex(NaN, RAIN)).toBe(0);
  });

  it("blends reflectivity between cells", () => {
    // Halfway between 10 and 40 dBZ is 25: step 5.
    expect(blendCells(rain(10), rain(40), rain(10), rain(40), 0.5, 0.5)).toBe(5);
    // At a cell's center, that cell alone.
    expect(blendCells(rain(40), rain(10), rain(10), rain(10), 0, 0)).toBe(paletteIndex(40, RAIN));
  });

  it("fades into empty neighbors, so storm edges are contours rather than squares", () => {
    // A lone 30 dBZ cell against empty ones (−20): its 5 dBZ edge falls halfway.
    expect(blendCells(rain(30), 0, 0, 0, 0, 0)).toBe(paletteIndex(30, RAIN));
    expect(blendCells(rain(30), 0, 0, 0, 0.4, 0)).toBe(paletteIndex(10, RAIN));
    expect(blendCells(rain(30), 0, 0, 0, 0.6, 0)).toBe(0);
    expect(blendCells(rain(30), 0, 0, 0, 0.5, 0.5)).toBe(0);
  });

  it("calls rain or snow by whichever has more weight", () => {
    expect(blendCells(snow(20), rain(20), snow(20), rain(20), 0.3, 0.5)).toBe(paletteIndex(20, SNOW));
    expect(blendCells(snow(20), rain(20), snow(20), rain(20), 0.7, 0.5)).toBe(paletteIndex(20, RAIN));
    // Empty neighbors don't vote.
    expect(blendCells(snow(40), 0, 0, 0, 0.3, 0.3)).toBeGreaterThan(DBZ_STEPS);
  });

  it("calls a mix by weight too, and keeps each cell's own dBZ", () => {
    expect(blendCells(mix(20), mix(20), snow(20), rain(20), 0.5, 0.4)).toBe(paletteIndex(20, MIX));
    expect(blendCells(mix(40), snow(10), snow(10), snow(10), 0, 0)).toBe(paletteIndex(40, MIX));
    // A tie goes to the surer kind: snow over mix.
    expect(blendCells(mix(10), snow(40), mix(10), snow(40), 0.5, 0.5)).toBe(paletteIndex(25, SNOW));
  });
});

describe("tiles", () => {
  const CONUS: LatLonGrid = { ni: 7000, nj: 3500, la1: 54.995, lo1: -129.995, di: 0.01, dj: 0.01 };

  it("round-trips latitude through Mercator", () => {
    for (const lat of [-60, 0, 20.005, 54.995]) expect(pixelToLat(latToPixel(lat, 7), 7)).toBeCloseTo(lat, 9);
  });

  it("finds the tiles covering MRMS's CONUS grid", () => {
    expect(tileRange(CONUS, 3)).toEqual({ x0: 1, x1: 2, y0: 2, y1: 3 });
  });

  it("draws tiles over precipitation and skips clear ones", () => {
    const grid: LatLonGrid = { ni: 200, nj: 200, la1: 40, lo1: -100, di: 0.1, dj: 0.1 };
    const frame = emptyCellGrid(grid);
    // Rain at 30 dBZ over the western half only, with its blocks marked as packRows would.
    for (let j = 0; j < grid.nj; j++) frame.cells.fill(40, j * grid.ni, j * grid.ni + 100);
    for (let bj = 0; bj * 16 < grid.nj; bj++) frame.blocks.fill(1, bj * frame.blocksWide, bj * frame.blocksWide + 7);
    const out = new Uint8Array(TILE_SIZE * TILE_SIZE);
    const tileAt = (lon: number, lat: number, z: number): [number, number] => [
      Math.floor(((lon + 180) / 360) * 2 ** z),
      Math.floor(latToPixel(lat, z) / TILE_SIZE),
    ];

    // A zoom-8 tile around (30 N, 97 W), well inside the rain.
    const [tx, ty] = tileAt(-97, 30, 8);
    expect(renderTile(frame, 8, tx, ty, out)).toBe(true);
    expect(out.every((v) => v === paletteIndex(30, RAIN))).toBe(true);
    // One in the dry eastern half, and one off the grid altogether.
    const [dx, dy] = tileAt(-83, 30, 8);
    expect(renderTile(frame, 8, dx, dy, out)).toBe(false);
    const [ox, oy] = tileAt(-60, 30, 8);
    expect(renderTile(frame, 8, ox, oy, out)).toBe(false);
  });

  it("writes a palette PNG: clear, then rain, snow and mix", () => {
    const indices = Uint8Array.from([0, 1, 14, 42]);
    const png = indexedPng(2, 2, deflateSync(scanlines(indices, 2, 2)));
    const chunks: Record<string, Uint8Array> = {};
    for (let at = 8; at < png.length; ) {
      const length = new DataView(png.buffer, png.byteOffset).getUint32(at);
      chunks[Buffer.from(png.subarray(at + 4, at + 8)).toString("latin1")] = png.subarray(at + 8, at + 8 + length);
      at += 12 + length;
    }
    expect(chunks.PLTE.length).toBe(PALETTE_SIZE * 3);
    expect([...chunks.tRNS.subarray(0, 2)]).toEqual([0, 255]);
    expect([...inflateSync(chunks.IDAT)]).toEqual([0, 0, 1, 0, 14, 42]);
  });
});
