/** Words for what a session assembly reports (`study_sessions.domain.assembly`). */

/** Why a candidate item was left out of a session. */
export const EXCLUSION_LABEL: Record<string, string> = {
  level_bound: "레벨 범위 밖",
  prerequisite_unmet: "선수 기술 미충족",
  recent_exposure: "최근에 이미 나옴",
  no_skill_link: "학습 기술 연결 없음",
  duplicate_item: "중복",
};

/** The part of a session an item fills. */
export const PHASE_LABEL: Record<string, string> = {
  review: "복습",
  introduce: "새로 배우기",
  practice: "연습",
};

/** Why an item in the review phase is there (`none` for any other). */
export const REVIEW_KIND_LABEL: Record<string, string> = {
  scheduled_review: "예정된 복습",
  retention_check: "유지 확인",
  transfer_check: "응용 확인",
};
