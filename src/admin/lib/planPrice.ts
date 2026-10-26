import type { Plan } from "../api";

/** What one interval's charge comes to per month (yearly ÷ 12, as the app shows it). */
export function monthlyEquivalent(cents: number, interval: Plan["interval"]): number {
  return interval === "year" ? Math.round(cents / 12) : cents;
}
