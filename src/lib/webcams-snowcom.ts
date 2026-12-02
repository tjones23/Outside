/**
 * Vail Resorts' still cams (Keystone's snow stake…), served from
 * `cache.snow.com/Mtncams/<file>` and overwritten every few minutes, with a
 * `Last-Modified` saying when. There's no live view of them.
 */

export const snowcomStillUrl = (file: string) => `https://cache.snow.com/Mtncams/${encodeURIComponent(file)}`;
