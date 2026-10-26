/**
 * Which nav item the current URL belongs to: the most specific one that matches.
 *
 * `/leagues` and `/leagues/unassigned` are both menu items, and the second
 * lives under the first. Plain prefix matching — what `NavLink` does without
 * `end` — lit both of them on the unassigned page. `end` everywhere is not the
 * answer either: `/leagues/:seasonId/:groupId` is a league's detail page and
 * *should* keep 진행 중인 리그 selected, as `/users/:id` keeps 사용자 관리.
 *
 * So: collect every item the path matches and take the longest. A section
 * stays lit for its own sub-pages, and loses to a sibling that owns the URL
 * more specifically. Adding a nested item later needs no change here.
 */
function matchesPath(to: string, pathname: string): boolean {
  if (to === "/") return pathname === "/";
  return pathname === to || pathname.startsWith(`${to}/`);
}

export function activeNavTarget(pathname: string, targets: string[]): string | null {
  let best: string | null = null;
  for (const to of targets) {
    if (!matchesPath(to, pathname)) continue;
    if (best === null || to.length > best.length) best = to;
  }
  return best;
}
