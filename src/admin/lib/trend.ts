import type { GoodDirection } from "./metricGuide";

export type TrendTone = "good" | "bad" | "flat";

export interface Trend {
  text: string;
  tone: TrendTone;
  direction: "up" | "down" | "flat";
}

/** A change, judged by which direction is good for this metric. */
export function trendOf(delta: number | null | undefined, good: GoodDirection, text: string): Trend | null {
  if (delta === null || delta === undefined) return null;
  if (delta === 0) return { text: "변화 없음", tone: "flat", direction: "flat" };
  const direction = delta > 0 ? "up" : "down";
  const tone: TrendTone = good === "neutral" ? "flat" : (direction === "up") === (good === "up") ? "good" : "bad";
  return { text, tone, direction };
}
