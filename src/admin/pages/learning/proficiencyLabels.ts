import type { BadgeTone } from "../../components/kit";
import type { ProficiencyRow, ProficiencyTrack } from "../../proficiencyApi";

export const STATUS_LABEL: Record<ProficiencyRow["status"], { text: string; tone: BadgeTone; hint: string }> = {
  unassessed: { text: "평가 전", tone: "neutral", hint: "아직 실력 평가를 하지 않았어요" },
  insufficient_evidence: { text: "근거 모으는 중", tone: "info", hint: "레벨을 정하기엔 평가가 더 필요해요" },
  provisional: {
    text: "임시 레벨",
    tone: "warning",
    hint: "배치 평가나 모의평가 1회로 나온 추천 레벨이에요. 학습 난이도는 바꾸지 않아요",
  },
  confirmed: { text: "레벨 확정", tone: "success", hint: "평가 기준을 모두 통과했어요" },
};

export function levelText(track: ProficiencyTrack, n: number | null | undefined): string {
  if (n == null) return "—";
  return track === "topik" ? `${n}급` : `레벨 ${n}`;
}
