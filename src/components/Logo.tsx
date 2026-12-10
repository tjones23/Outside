/**
 * The Outside mark: two peaks over a rolling wave — mountains and coast —
 * drawn flat on a 32-unit grid so it stays crisp from a 16px favicon to the
 * 512px home-screen icon. `IconArt` reuses these paths for the app icons.
 */

/** The peaks, with a notch cut where the snowcap sits. */
export const PEAKS_PATH =
  "M3 20.25 10.1 10.31 12 9.45 13 10.65 14 9.45 15.9 10.31 17.6 12.65 21 9.25 29 20.25Z";
/** The snowcap on the taller peak. */
export const CAP_PATH = "M13 6.25 15.2 9.35 14 8.65 13 9.85 12 8.65 10.8 9.35Z";
/** The wave below, a stroke. */
export const WAVE_PATH = "M3 24.75c2.2-2 4.3-2 6.5 0s4.3 2 6.5 0 4.3-2 6.5 0 4.3 2 6.5 0";

/**
 * The mark in the page's colors: peaks and wave in the accent, the cap a
 * pale tint of it, so it reads as snow on either theme.
 */
export function LogoMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path d={PEAKS_PATH} fill="var(--accent)" />
      <path d={CAP_PATH} fill="var(--logo-cap)" />
      <path d={WAVE_PATH} fill="none" stroke="var(--accent)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

/** Mark and wordmark, as the header and the sign-in page show them. */
export function Logo({ className = "", markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <LogoMark className={markClassName} />
      <span>Outside</span>
    </span>
  );
}
