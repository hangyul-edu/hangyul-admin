import { useState } from "react";
import { Button, Input, Select } from "../../components/kit";
import {
  blanksFitText,
  occurrences,
  placedBlanks,
  startingPlacement,
  tooManyBlanks,
  unusableVariants,
  type Blank,
} from "./blanks";
import type { BlankPlacement } from "./blanks";

/**
 * Puts a sentence's blanks right: the admin says what each one hides (and,
 * when it occurs more than once, which occurrence), or removes them. Positions
 * are worked out here because they are what goes stale, and always on the
 * trimmed text, which is the text a repair saves. The parent mounts it per set
 * of blanks (`key`), so a different sentence starts from its own.
 *
 * A sentence takes one blank at most. One stored with more (from before the
 * rule) is fixed by choosing the blank to keep: only that one is placed and
 * applied, so the panel can never apply two.
 */
export function BlankRepair({
  korean,
  blanks,
  message,
  onApply,
  onRemove,
}: {
  korean: string;
  blanks: Blank[];
  /** What is wrong, when something is. */
  message: string | null;
  onApply: (blanks: Blank[]) => void;
  onRemove: () => void;
}) {
  const text = korean.trim();
  const [placements, setPlacements] = useState(() => blanks.map((blank) => startingPlacement(blank, text)));
  const many = tooManyBlanks(blanks);
  const [kept, setKept] = useState(0);
  // The blanks the panel places and applies: all of them, or the one kept.
  const shown = many ? [kept] : blanks.map((_, i) => i);
  const put = (i: number, patch: Partial<BlankPlacement>) =>
    setPlacements(placements.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const working = shown.map((i) => (many ? { ...blanks[i], index: 0 } : blanks[i]));
  const placed = placedBlanks(
    text,
    working,
    shown.map((i) => placements[i]),
  );
  const fits = blanksFitText(text, placed);
  const found = placed.every((b) => (b.start as number) >= 0);
  const dropped = unusableVariants(working);
  return (
    <div className="hgadm-cpe__linked" role="group" aria-label="빈칸 고치기">
      {message && <p role="alert">{message}</p>}
      {many && (
        <div className="hgadm-cpc__choice">
          <Select value={String(kept)} aria-label="남길 빈칸" onChange={(e) => setKept(Number(e.target.value))}>
            {blanks.map((blank, i) => (
              <option key={i} value={i}>
                빈칸 {i + 1}: {typeof blank.answer === "string" && blank.answer ? blank.answer : "(정답 없음)"}
              </option>
            ))}
          </Select>
        </div>
      )}
      {shown.map((i) => {
        const placement = placements[i];
        const places = occurrences(text, placement.answer.trim());
        return (
          <div className="hgadm-cpc__choice" key={i}>
            <Input
              value={placement.answer}
              aria-label={`빈칸 ${i + 1} 정답`}
              placeholder="빈칸에 숨길 글자"
              onChange={(e) => put(i, { answer: e.target.value, occurrence: 0 })}
            />
            {places.length > 1 && (
              <Select
                value={String(placement.occurrence)}
                aria-label={`빈칸 ${i + 1} 위치`}
                onChange={(e) => put(i, { occurrence: Number(e.target.value) })}
              >
                {places.map((_, n) => (
                  <option key={n} value={n}>
                    {n + 1}번째
                  </option>
                ))}
              </Select>
            )}
          </div>
        );
      })}
      {dropped > 0 && <p>저장된 대체 정답 {dropped}개는 글자가 아니라서 빼고 적용해요.</p>}
      {!found && <p>정답이 문장에 그대로 들어 있어야 해요.</p>}
      {found && !fits && <p>빈칸끼리 겹쳐요. 다른 위치를 고르세요.</p>}
      <div className="hgadm-cpc__choice">
        <Button size="sm" disabled={!fits} onClick={() => onApply(placed)}>
          빈칸 적용
        </Button>
        <Button size="sm" variant="ghost" onClick={onRemove}>
          빈칸 지우기
        </Button>
      </div>
    </div>
  );
}
