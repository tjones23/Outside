import type { Difficulty } from "./resort-conditions";

/**
 * Ski-map trail symbols, for the Open trails list and the trail map's
 * tooltips. The colors are the signs', not the theme's; the blacks have none,
 * so they take the text color and show in either theme.
 */
export const TRAIL_SYMBOL: Record<Difficulty, { glyph: string; color?: string; label: string }> = {
  green: { glyph: "●", color: "#2f9e44", label: "Green" },
  blue: { glyph: "■", color: "#1c7ed6", label: "Blue" },
  "blue-black": { glyph: "■◆", label: "Blue-black" },
  black: { glyph: "◆", label: "Black" },
  "double-black": { glyph: "◆◆", label: "Double black" },
  park: { glyph: "▲", color: "#f08c00", label: "Terrain park" },
  other: { glyph: "○", label: "Other" },
};
