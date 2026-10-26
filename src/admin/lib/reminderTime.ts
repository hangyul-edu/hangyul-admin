/**
 * Same rule the API enforces: zero-padded 24-hour `HH:MM`. Deliberately as
 * strict as the server — `9:00` and `19:5` are rejected there too, so accepting
 * them here would only turn a clear inline message into a 422.
 */
export function validateReminderTime(value: string): string | null {
  if (!value.trim()) return "발송 시각을 입력하세요.";
  const parts = value.split(":");
  if (parts.length !== 2 || !parts.every((p) => p.length === 2 && /^\d{2}$/.test(p))) {
    return "HH:MM 형식으로 입력하세요. (예: 19:00)";
  }
  const [hour, minute] = parts.map(Number);
  if (hour > 23) return "시(HH)는 00~23 사이여야 합니다.";
  if (minute > 59) return "분(MM)은 00~59 사이여야 합니다.";
  return null;
}
