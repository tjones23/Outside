import { CAP_PATH, PEAKS_PATH, WAVE_PATH } from "./Logo";

/** Flat teal tile, deep-teal peaks and wave, white snowcap. */
const TILE = "#3fb5a3";
const INK = "#0b2b28";
const SNOW = "#ffffff";

/**
 * The app icon, drawn in JSX for `next/og`: the Outside mark (see Logo.tsx)
 * on a flat teal tile. The mark fills ~70% of the tile, inside the safe zone
 * for maskable icons.
 */
export function IconArt({ size }: { size: number }) {
  const mark = size * 0.7;
  return (
    <div
      style={{
        width: size,
        height: size,
        background: TILE,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <svg width={mark} height={mark} viewBox="0 0 32 32">
        <path d={PEAKS_PATH} fill={INK} />
        <path d={CAP_PATH} fill={SNOW} />
        <path d={WAVE_PATH} fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </div>
  );
}
