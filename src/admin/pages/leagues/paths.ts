/** The route of one league's standings. */
export function leaguePath(seasonId: string, groupId: string): string {
  return `/leagues/${encodeURIComponent(seasonId)}/${encodeURIComponent(groupId)}`;
}
