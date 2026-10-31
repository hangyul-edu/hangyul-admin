import { adminApi } from "../api";

/** The most lessons `GET /admin/lectures` returns in one page. */
const API_PAGE_SIZE = 100;

/**
 * Every lesson of a series, in the app's order. The order views show them all
 * and move them by swapping neighbours, so a series longer than one API page
 * is read to its end: a lesson past the page could otherwise be neither seen
 * nor moved.
 */
export async function listSeriesLessons(filter: { series_id: string; course_id?: string }) {
  const first = await adminApi.listLectures({ ...filter, page: 1, page_size: API_PAGE_SIZE });
  const items = [...first.items];
  for (let page = 2; items.length < first.total; page++) {
    const next = await adminApi.listLectures({ ...filter, page, page_size: API_PAGE_SIZE });
    // Lessons were deleted while reading: nothing is left past this page.
    if (next.items.length === 0) break;
    items.push(...next.items);
  }
  return { ...first, items };
}
