/**
 * Brownrice live cams (Keystone…), embedded as a player at
 * `player.brownrice.com/embed/<cam>`. The player's newest snapshot is at
 * `/snapshot/<cam>`, with no time on it; a cam it doesn't know answers an
 * HTML page rather than a 404.
 */

export const brownriceSnapshotUrl = (cam: string) => `https://player.brownrice.com/snapshot/${encodeURIComponent(cam)}`;

export const brownriceWatchUrl = (cam: string) => `https://player.brownrice.com/embed/${encodeURIComponent(cam)}`;
