import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { aecDecode, AEC_DATA_3BYTE, AEC_DATA_MSB, AEC_DATA_PREPROCESS, AEC_RESTRICTED, parseCcsdsGrib2, readCcsdsGrib2 } from "./ccsds";

/**
 * Fixtures, both written by ecCodes 2.50 with `packingType = grid_ccsds`
 * (flags 14, blocks of 32, RSIs of 128, as in ECMWF's open data), and the
 * expected values are what ecCodes itself decodes from them:
 *
 * - `ecmwf-tp-colorado.grib2` — ECMWF IFS open data (CC BY 4.0), total
 *   precipitation from the 10 Dec 2026 00z run at step 240 h, cut to
 *   50–30° N, 115–95° W and repacked at its original 12 bits.
 * - `ccsds-synthetic.grib2` — 9191 made-up 16-bit integers chosen to hit every
 *   coding option (zero-block runs, the to-the-segment-end run, second
 *   extension, split, uncompressed), values at both ends of the range, and a
 *   short last RSI that ends mid-block. Between them the two cover every
 *   option, including split with k = 0.
 *
 * The full global fields (tp, sf and ptype, 1440 × 721) were also checked
 * against ecCodes value by value when this was written; they are too big to
 * keep here.
 */
const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url)));

const EXPECTED = {
  "ecmwf-tp-colorado.grib2": {
    points: 6561,
    sha256: "e915b6158846e455063cca76929c5be891cff21cb6518edfca706b00ec218a0d",
    sum: 965616,
    spots: { 0: 0.01806640625, 1: 0.01513671875, 31: 0.00537109375, 32: 0.00439453125, 4095: 0.002685546875, 4096: 0.001953125, 4097: 0.002685546875, 3280: 0.003173828125, 6560: 0.035400390625 },
  },
  "ccsds-synthetic.grib2": {
    points: 9191,
    sha256: "3089b2b3deaf27226b5526b1735a6058a1cc09664e5791a885c5ac3944d6de1a",
    sum: 124382848,
    spots: { 0: 0, 1: 65535, 31: 0, 32: 0, 4095: 30307, 4096: 30293, 4097: 30312, 4595: 30645, 9190: 0 },
  },
} as const;

const sha256 = (ints: Uint32Array) =>
  createHash("sha256").update(new Uint8Array(ints.buffer, ints.byteOffset, ints.byteLength)).digest("hex");

describe("CCSDS GRIB2 fields", () => {
  for (const [name, expected] of Object.entries(EXPECTED)) {
    it(`decodes ${name} exactly as ecCodes does`, () => {
      const message = readCcsdsGrib2(fixture(name));
      expect(message.points).toBe(expected.points);
      expect(message.aec).toEqual({ bitsPerSample: message.aec.bitsPerSample, flags: 14, blockSize: 32, rsi: 128 });

      const packed = aecDecode(message.data, message.points, message.aec);
      expect(packed.reduce((a, b) => a + b, 0)).toBe(expected.sum);
      expect(sha256(packed)).toBe(expected.sha256);

      const { values } = parseCcsdsGrib2(fixture(name));
      for (const [index, value] of Object.entries(expected.spots)) expect(values[Number(index)]).toBe(value);
    });
  }

  it("reads ECMWF's grid with longitudes in −180..180", () => {
    expect(readCcsdsGrib2(fixture("ecmwf-tp-colorado.grib2")).grid).toEqual({ ni: 81, nj: 81, la1: 50, lo1: -115, di: 0.25, dj: 0.25 });
  });

  it("throws on a truncated message rather than returning part of it", () => {
    const bytes = fixture("ccsds-synthetic.grib2");
    expect(() => parseCcsdsGrib2(bytes.subarray(0, bytes.length - 200))).toThrow();
  });

  it("refuses other packings", () => {
    const bytes = fixture("ccsds-synthetic.grib2").slice();
    // Section 5 follows sections 0, 1, 3 and 4; find it and change its template to 5.0.
    let at = 16;
    while (bytes[at + 4] !== 5) at += new DataView(bytes.buffer).getUint32(at);
    bytes[at + 10] = 0;
    expect(() => parseCcsdsGrib2(bytes)).toThrow("packing template 5.0");
  });
});

/** Writes bits most significant first, as AEC does. */
function bitStream(fields: [value: number, bits: number][]): Uint8Array {
  const bits = fields.flatMap(([value, count]) => Array.from({ length: count }, (_, k) => (value >>> (count - 1 - k)) & 1));
  const out = new Uint8Array(Math.ceil(bits.length / 8));
  bits.forEach((bit, k) => (out[k >> 3] |= bit << (7 - (k & 7))));
  return out;
}

describe("aecDecode", () => {
  const params = { bitsPerSample: 8, blockSize: 8, rsi: 1, flags: AEC_DATA_PREPROCESS | AEC_DATA_MSB | AEC_DATA_3BYTE };

  it("undoes the preprocessor's mapping on both sides of the range", () => {
    // One uncompressed block (ID 111): reference 100, then the mapped δs of
    // 101 (+1 → 2), 99 (−2 → 3), 99 (0), 250 (+151, past θ = 99 → 250),
    // 0 (−250, past θ = 5 → 255), 5 (+5, θ = 0 → 5) and 5 (0).
    const data = bitStream([[0b111, 3], [100, 8], [2, 8], [3, 8], [0, 8], [250, 8], [255, 8], [5, 8], [0, 8]]);
    expect([...aecDecode(data, 8, params)]).toEqual([100, 101, 99, 99, 250, 0, 5, 5]);
  });

  it("decodes a split block: unary high parts, then the low bits", () => {
    // ID 010 is split with k = 1. Reference 7, then δs 2, 1, 0, 0, 3, 0, 0:
    // high parts 1, 0, 0, 0, 1, 0, 0 in unary, then the low bits 0, 1, 0, 0, 1, 0, 0.
    const data = bitStream([[0b010, 3], [7, 8], [0b01, 2], [1, 1], [1, 1], [1, 1], [0b01, 2], [1, 1], [1, 1], [0b0100100, 7]]);
    expect([...aecDecode(data, 8, params)]).toEqual([7, 8, 7, 7, 7, 5, 5, 5]);
  });

  it("only supports what GRIB uses", () => {
    expect(() => aecDecode(new Uint8Array(8), 8, { ...params, flags: AEC_DATA_MSB })).toThrow("flags");
    expect(() => aecDecode(new Uint8Array(8), 8, { ...params, flags: params.flags | AEC_RESTRICTED })).toThrow("flags");
    expect(() => aecDecode(new Uint8Array(8), 8, { ...params, blockSize: 12 })).toThrow("block size");
  });
});
