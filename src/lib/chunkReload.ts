/**
 * Recovers from a page chunk that no longer exists on the server.
 *
 * Pages load on demand (React.lazy). After a deploy the running tab still
 * holds the previous build's chunk names, so the first navigation to a page
 * it has not visited yet asks for a file that is gone. Vite reports that as a
 * `vite:preloadError` event; the fix is simply to load the new build. One
 * reload per address: if the new build fails too, the error reaches the
 * page's route error element (src/admin/components/RouteError.tsx) instead
 * of a reload loop.
 */
export const CHUNK_RELOAD_KEY = "hangyul.chunkReload";

export function installChunkReload(win: Window = window): void {
  win.addEventListener("vite:preloadError", () => {
    const here = win.location.href;
    let already = false;
    try {
      already = win.sessionStorage.getItem(CHUNK_RELOAD_KEY) === here;
      if (!already) win.sessionStorage.setItem(CHUNK_RELOAD_KEY, here);
    } catch {
      /* storage unavailable: reload once anyway is not safe, fall through */
      already = true;
    }
    if (!already) win.location.reload();
  });
}

/** Called once a page has rendered: the next stale chunk may reload again. */
export function clearChunkReloadMark(): void {
  try {
    sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    /* storage unavailable */
  }
}
