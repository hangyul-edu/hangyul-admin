import { Suspense, lazy } from "react";
import type { ComponentType } from "react";
import { LoadingState } from "./components/kit";
import { clearChunkReloadMark } from "../lib/chunkReload";

/**
 * Every page but the dashboard is its own chunk, fetched the first time its
 * route is opened: the first load ships the shell (login, layout, dashboard)
 * instead of every screen of the portal. The page module's named export is
 * picked here, so the pages keep their plain named exports (and their tests
 * keep importing them directly). A page shows the shared loading state while
 * its chunk is on the way, inside the layout like the page's own loading.
 */
export function lazyPage<M extends Record<K, ComponentType>, K extends string>(
  load: () => Promise<M>,
  name: K,
): ComponentType {
  const Page = lazy<ComponentType>(() =>
    load().then((m) => {
      clearChunkReloadMark();
      return { default: m[name] };
    }),
  );
  return function LazyPage() {
    return (
      <Suspense fallback={<LoadingState />}>
        <Page />
      </Suspense>
    );
  };
}
