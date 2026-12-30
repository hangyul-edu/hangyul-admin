// Formatting and helpers shared by the learning-analytics pages; their
// building blocks (components) are in components/learning.
import { learningApi } from "../learningApi";
import type { useUrlFilters } from "./urlFilters";

const STATUS_TEXT: Record<string, string> = {
  no_eligible_data: "아직 데이터 없음",
  suppressed: "표본이 적어 숨김",
  not_comparable: "비교할 수 없음",
  unavailable: "측정할 수 없음",
  no_baseline: "비교 기간 데이터 없음",
  insufficient_evidence: "근거 부족",
};

export function statusText(status: string): string {
  return STATUS_TEXT[status] ?? status;
}

export function pct(value: number | null | undefined, digits = 1): string {
  return value === null || value === undefined ? "—" : `${(value * 100).toFixed(digits)}%`;
}

/** `value` when it is a real `YYYY-MM-DD` calendar date, else undefined. */
export function isoDate(value: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : undefined;
}

type WindowParams = { current_start?: string; current_end?: string };
type ComparisonParams = { comparison_start?: string; comparison_end?: string };

/**
 * The period in the URL, as the API's date parameters. A value that is not a
 * calendar date (a hand-edited link) is left out — the server's default for
 * that end — rather than sent on and answered with a 422.
 */
export function windowParams(f: ReturnType<typeof useUrlFilters>, withComparison: false): WindowParams;
export function windowParams(f: ReturnType<typeof useUrlFilters>): WindowParams & ComparisonParams;
export function windowParams(f: ReturnType<typeof useUrlFilters>, withComparison = true) {
  const out: WindowParams & ComparisonParams = {
    current_start: isoDate(f.value("current_start")),
    current_end: isoDate(f.value("current_end")),
  };
  if (withComparison) {
    out.comparison_start = isoDate(f.value("comparison_start"));
    out.comparison_end = isoDate(f.value("comparison_end"));
  }
  return out;
}

export const TRACK_LABEL: Record<string, string> = { conversation: "회화", topik: "TOPIK" };

export const STRENGTH_LABEL: Record<string, string> = { low: "근거 적음", medium: "근거 보통", high: "근거 충분" };

/** A skill's dimension, in words. */
export const DIMENSION_LABEL: Record<string, string> = {
  recognition: "인식",
  comprehension: "이해",
  production: "산출",
};

export async function downloadExport(exportId: string, filename: string): Promise<void> {
  const csv = await learningApi.downloadExport(exportId);
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
