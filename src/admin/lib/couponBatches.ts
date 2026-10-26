import { adminApi } from "../api";
import type { CouponBatch } from "../api";

// The server's largest batch page.
const BATCH_PAGE_LIMIT = 200;

/** Every batch, page by page, so the 발행 묶음 filter can offer all of them
 * (one page held only the newest 200). */
export async function allCouponBatches(): Promise<{ items: CouponBatch[] }> {
  const items: CouponBatch[] = [];
  for (let offset = 0; ; offset += BATCH_PAGE_LIMIT) {
    const page = await adminApi.listCouponBatches({ limit: BATCH_PAGE_LIMIT, offset });
    items.push(...page.items);
    // Stop at the reported total, or on a short (or empty) page.
    if (page.items.length < BATCH_PAGE_LIMIT || items.length >= page.total) break;
  }
  return { items };
}
