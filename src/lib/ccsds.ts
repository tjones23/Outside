import type { LatLonGrid } from "./mrms";

/**
 * CCSDS packing (GRIB2 data template 5.42) — how ECMWF packs its open data.
 *
 * The packed values are compressed with Adaptive Entropy Coding, the lossless
 * Rice-coding scheme of CCSDS 121.0-B (the one `libaec` implements, and which
 * ecCodes uses to write these files). This is a decoder for it in plain
 * TypeScript, with no zlib and no native code, so it runs anywhere and tests
 * easily, like the PNG decoding in `mrms.ts`.
 *
 * In brief: samples come in blocks of J (32 in ECMWF's files), and blocks in
 * reference sample intervals (RSIs) of r blocks (128). With preprocessing on,
 * as it always is in GRIB, each RSI starts with one sample stored as is (the
 * reference), and every sample after it is stored as a mapped difference δ
 * from the one before. Each block starts with an option ID saying how its
 * δs are coded:
 *
 * - **zero block**: all zero, and a run of such blocks is coded as one count;
 * - **second extension**: pairs of small δs, each pair as one number;
 * - **split k**: each δ's high part in unary, then its low k bits as is;
 * - **uncompressed**: each sample in n bits.
 *
 * Only what GRIB files use is supported: unsigned samples, preprocessing on,
 * no restricted ID set and no padding at RSI ends. Anything else throws
 * rather than decoding nonsense.
 */

/** `ccsdsFlags` bits, as libaec defines them. */
export const AEC_DATA_SIGNED = 1;
export const AEC_DATA_3BYTE = 2;
export const AEC_DATA_MSB = 4;
export const AEC_DATA_PREPROCESS = 8;
export const AEC_RESTRICTED = 16;
export const AEC_PAD_RSI = 32;
/** Flags in GRIB files that don't change how the bit stream is read: they only set how libaec lays out its output bytes. */
const LAYOUT_FLAGS = AEC_DATA_3BYTE | AEC_DATA_MSB;

export interface AecParams {
  /** Bits per sample, n: 1–32. */
  bitsPerSample: number;
  /** Samples per block, J: 8, 16, 32 or 64. */
  blockSize: number;
  /** Blocks per reference sample interval, r: 1–4096. */
  rsi: number;
  flags: number;
}

/** Second-extension codes: a pair (a, b) is sent as m = (a + b)(a + b + 1)/2 + b. */
const SE_MAX = 90; // the largest m whose a + b fits the 13-row table (12 · 13 / 2 + 12)
const SE_SUM = new Uint8Array(SE_MAX + 1);
const SE_SECOND = new Uint8Array(SE_MAX + 1);
for (let sum = 0, m = 0; sum <= 12; sum++) {
  for (let b = 0; b <= sum; b++, m++) {
    SE_SUM[m] = sum;
    SE_SECOND[m] = b;
  }
}

/** A run of zero blocks coded with this count means "to the end of the 64-block segment or of the RSI". */
const ROS = 5;

/** Reads a big-endian bit stream: AEC writes the most significant bit first. */
class BitReader {
  private bit = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  private fail(): never {
    throw new Error("CCSDS data ends early");
  }

  /** `count` bits (0–32) as an unsigned number. */
  read(count: number): number {
    let value = 0;
    while (count > 0) {
      const index = this.bit >>> 3;
      if (index >= this.bytes.length) this.fail();
      const used = this.bit & 7;
      const take = Math.min(8 - used, count);
      const bits = (this.bytes[index] >>> (8 - used - take)) & ((1 << take) - 1);
      value = value * (1 << take) + bits;
      this.bit += take;
      count -= take;
    }
    return value;
  }

  /** A fundamental-sequence (unary) code: the number of 0 bits before the next 1. */
  unary(): number {
    let zeros = 0;
    for (;;) {
      const index = this.bit >>> 3;
      if (index >= this.bytes.length) this.fail();
      const used = this.bit & 7;
      const rest = (this.bytes[index] << used) & 0xff;
      if (rest === 0) {
        zeros += 8 - used;
        this.bit += 8 - used;
        continue;
      }
      const lead = Math.clz32(rest) - 24;
      zeros += lead;
      this.bit += lead + 1;
      return zeros;
    }
  }
}

/**
 * Decodes `count` samples. With preprocessing, the values returned are the
 * samples themselves (the packed integers X of the GRIB field), not the δs.
 */
export function aecDecode(data: Uint8Array, count: number, params: AecParams): Uint32Array {
  const { bitsPerSample: n, blockSize: J, rsi: r, flags } = params;
  if (!Number.isInteger(n) || n < 1 || n > 32) throw new Error(`CCSDS bits per sample ${n} isn't supported`);
  if (![8, 16, 32, 64].includes(J)) throw new Error(`CCSDS block size ${J} isn't supported`);
  if (!Number.isInteger(r) || r < 1 || r > 4096) throw new Error(`CCSDS RSI ${r} isn't supported`);
  const unsupported = flags & ~LAYOUT_FLAGS & ~AEC_DATA_PREPROCESS;
  if (unsupported || !(flags & AEC_DATA_PREPROCESS)) throw new Error(`CCSDS flags ${flags} aren't supported`);

  const idLength = n > 16 ? 5 : n > 8 ? 4 : 3;
  const uncompressedId = 2 ** idLength - 1;
  const xmax = 2 ** n - 1;
  const rsiSamples = r * J;

  const out = new Uint32Array(count);
  const bits = new BitReader(data);
  const deltas = new Float64Array(J);

  // Undoes the preprocessor's mapping: δ back to the sample, given the one before.
  const unmap = (previous: number, delta: number): number => {
    const below = previous;
    const above = xmax - previous;
    const theta = Math.min(below, above);
    if (delta <= 2 * theta) return delta % 2 === 0 ? previous + delta / 2 : previous - (delta + 1) / 2;
    return below <= above ? delta : xmax - delta;
  };

  let i = 0; // samples written
  let previous = 0;
  let zeroBlocksLeft = 0;

  while (i < count) {
    const inRsi = i % rsiSamples;
    const hasReference = inRsi === 0;
    let first = 0; // where the δs start in this block: 1 after a reference

    if (zeroBlocksLeft > 0) {
      if (hasReference) throw new Error("CCSDS zero-block run crosses an RSI");
      zeroBlocksLeft--;
      deltas.fill(0);
    } else {
      const id = bits.read(idLength);
      if (id === uncompressedId) {
        // n bits each: the reference if there is one, then δs (still mapped).
        if (hasReference) {
          previous = bits.read(n);
          if (i < count) out[i++] = previous;
          first = 1;
        }
        for (let s = first; s < J; s++) deltas[s] = bits.read(n);
      } else if (id === 0) {
        const secondExtension = bits.read(1) === 1;
        if (hasReference) {
          previous = bits.read(n);
          if (i < count) out[i++] = previous;
          first = 1;
        }
        if (secondExtension) {
          for (let k = first; k < J; ) {
            const m = bits.unary();
            if (m > SE_MAX) throw new Error("CCSDS second-extension code out of range");
            const b = SE_SECOND[m];
            if (k % 2 === 0) deltas[k++] = SE_SUM[m] - b;
            deltas[k++] = b;
          }
        } else {
          let blocks = bits.unary() + 1;
          if (blocks === ROS) {
            const used = Math.floor(inRsi / J);
            blocks = Math.min(r - used, 64 - (used % 64));
          } else if (blocks > ROS) {
            blocks--;
          }
          zeroBlocksLeft = blocks - 1;
          deltas.fill(0);
        }
      } else {
        const k = id - 1;
        if (hasReference) {
          previous = bits.read(n);
          if (i < count) out[i++] = previous;
          first = 1;
        }
        for (let s = first; s < J; s++) deltas[s] = bits.unary() * 2 ** k;
        if (k > 0) for (let s = first; s < J; s++) deltas[s] += bits.read(k);
      }
    }

    for (let s = first; s < J && i < count; s++) {
      previous = unmap(previous, deltas[s]);
      if (previous < 0 || previous > xmax) throw new Error("CCSDS sample out of range");
      out[i++] = previous;
    }
  }
  return out;
}

// --- GRIB2 -------------------------------------------------------------------

/** A decoded field on a regular lat/lon grid, rows north to south. */
export interface CcsdsField {
  grid: LatLonGrid;
  /** One value per grid point, row by row from the north-west corner, in the field's own units. */
  values: Float32Array;
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** GRIB2 writes signed integers as sign and magnitude, not two's complement. */
function signed(magnitude: number, bits: number): number {
  const sign = 2 ** (bits - 1);
  return magnitude >= sign ? -(magnitude - sign) : magnitude;
}

/** A GRIB2 field's grid, packing and still-compressed data. */
export interface CcsdsMessage {
  grid: LatLonGrid;
  points: number;
  /** value = (R + X · 2^E) / 10^D, for each packed integer X. */
  reference: number;
  binaryScale: number;
  decimalScale: number;
  aec: AecParams;
  data: Uint8Array;
}

/**
 * The first field of a GRIB2 message packed with CCSDS, as ECMWF's open data
 * is: a lat/lon grid (template 3.0) scanned west to east and north to south,
 * CCSDS packing (5.42) and no bitmap. Anything else throws.
 */
export function readCcsdsGrib2(bytes: Uint8Array): CcsdsMessage {
  const dv = view(bytes);
  const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 16 || text(0) !== "GRIB" || bytes[7] !== 2) throw new Error("not a GRIB2 file");

  let grid: LatLonGrid | null = null;
  let points = 0;
  let packing: Pick<CcsdsMessage, "reference" | "binaryScale" | "decimalScale" | "aec"> | null = null;
  let data: Uint8Array | null = null;

  let at = 16;
  while (at + 5 <= bytes.length && text(at) !== "7777") {
    const length = dv.getUint32(at);
    const section = bytes[at + 4];
    if (length < 5 || at + length > bytes.length) throw new Error("GRIB2 section runs past the end");

    if (section === 3) {
      const template = dv.getUint16(at + 12);
      if (template !== 0) throw new Error(`GRIB2 grid template 3.${template} isn't supported`);
      const scanning = bytes[at + 71];
      if (scanning !== 0) throw new Error(`GRIB2 scanning mode ${scanning} isn't supported`);
      const lo1 = dv.getUint32(at + 50) / 1e6;
      grid = {
        ni: dv.getUint32(at + 30),
        nj: dv.getUint32(at + 34),
        la1: signed(dv.getUint32(at + 46), 32) / 1e6,
        lo1: lo1 >= 180 ? lo1 - 360 : lo1,
        di: dv.getUint32(at + 63) / 1e6,
        dj: dv.getUint32(at + 67) / 1e6,
      };
    } else if (section === 5) {
      const template = dv.getUint16(at + 9);
      if (template !== 42) throw new Error(`GRIB2 packing template 5.${template} isn't supported`);
      points = dv.getUint32(at + 5);
      packing = {
        reference: dv.getFloat32(at + 11),
        binaryScale: signed(dv.getUint16(at + 15), 16),
        decimalScale: signed(dv.getUint16(at + 17), 16),
        aec: { bitsPerSample: bytes[at + 19], flags: bytes[at + 21], blockSize: bytes[at + 22], rsi: dv.getUint16(at + 23) },
      };
    } else if (section === 6) {
      if (bytes[at + 5] !== 255) throw new Error("GRIB2 bitmaps aren't supported");
    } else if (section === 7) {
      data = bytes.subarray(at + 5, at + length);
      break;
    }
    at += length;
  }

  if (!grid || !packing || !data) throw new Error("GRIB2 file is missing its grid, packing or data");
  if (points !== grid.ni * grid.nj) throw new Error(`GRIB2 has ${points} values for a ${grid.ni}×${grid.nj} grid`);

  return { grid, points, ...packing, data };
}

/** The first field of a CCSDS-packed GRIB2 message, decoded to its values. */
export function parseCcsdsGrib2(bytes: Uint8Array): CcsdsField {
  const { grid, points, reference, binaryScale, decimalScale, aec, data } = readCcsdsGrib2(bytes);
  const values = new Float32Array(points);
  if (aec.bitsPerSample === 0) {
    // A constant field: no data, every value is the reference.
    values.fill(reference * 10 ** -decimalScale);
  } else {
    const packed = aecDecode(data, points, aec);
    const e = 2 ** binaryScale;
    const d = 10 ** -decimalScale;
    for (let k = 0; k < points; k++) values[k] = (reference + packed[k] * e) * d;
  }
  return { grid, values };
}
