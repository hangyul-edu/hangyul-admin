import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import { useToastError } from "../../hooks/toast";

/** The cached list a reorder rewrites — every admin list query is `{ items }`. */
type ListData<T> = { items: T[] };

/**
 * `move(scopeIds, id, -1 | 1)` swaps `id` with its neighbour inside its
 * scope (a track's courses, a course's series, …) and saves the scope's new
 * order. The cached list is rearranged in place: rows outside the scope keep
 * their slots, so a list grouped by scope does not jump around.
 */
export function useReorder<T>({
  queryKey,
  idOf,
  save,
  alsoRefresh = [],
}: {
  queryKey: QueryKey;
  idOf: (item: T) => string;
  save: (ids: string[]) => Promise<unknown>;
  /** Other queries that show the same order (e.g. a filtered copy of the list). */
  alsoRefresh?: QueryKey[];
}) {
  const qc = useQueryClient();
  const toastError = useToastError();
  const mutation = useMutation({
    mutationFn: (ids: string[]) => save(ids),
    onMutate: async (ids: string[]) => {
      await qc.cancelQueries({ queryKey });
      const previous = qc.getQueryData<ListData<T>>(queryKey);
      if (previous)
        qc.setQueryData<ListData<T>>(queryKey, { ...previous, items: placeInOrder(previous.items, ids, idOf) });
      return { previous };
    },
    onError: (error, _ids, context) => {
      if (context?.previous) qc.setQueryData(queryKey, context.previous);
      toastError(error);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey });
      for (const key of alsoRefresh) void qc.invalidateQueries({ queryKey: key });
    },
  });

  function move(scopeIds: string[], id: string, direction: -1 | 1) {
    const from = scopeIds.indexOf(id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= scopeIds.length) return;
    const ids = [...scopeIds];
    [ids[from], ids[to]] = [ids[to], ids[from]];
    mutation.mutate(ids);
  }

  return { move, saving: mutation.isPending };
}

/** Puts the scope's rows into the slots they already occupy, in `ids` order. */
function placeInOrder<T>(items: T[], ids: string[], idOf: (item: T) => string): T[] {
  const inScope = new Set(ids);
  const byId = new Map(items.map((item) => [idOf(item), item]));
  const ordered = ids.map((id) => byId.get(id)).filter((item): item is T => item !== undefined);
  let next = 0;
  return items.map((item) => (inScope.has(idOf(item)) && next < ordered.length ? ordered[next++] : item));
}
