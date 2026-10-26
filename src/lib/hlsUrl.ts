/** True for an HLS playlist URL (the hosting provider's signed stream). */
export function isHlsUrl(url: string): boolean {
  return /\.m3u8(\?|#|$)/i.test(url);
}
