import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { Button } from "./kit";

/**
 * Display order, managed directly.
 *
 * Admins never type a "정렬 순서" number: a list is shown in the order the
 * app shows it, each row numbered by its place ("1", "2", …), and ↑ / ↓ move
 * a row one place. The move is saved at once through the item's reorder
 * endpoint (the ids of its scope, in the new order) and shown immediately;
 * if saving fails the list snaps back and the error is shown (the saving
 * half is hooks/useReorder).
 */

/**
 * ↑ / ↓ for one row (or ← / → for cards laid out side by side, the way the
 * app scrolls series); `name` makes the labels say which item moves.
 */
export function MoveButtons({
  name,
  index,
  count,
  onMove,
  disabled,
  axis = "vertical",
}: {
  name: string;
  index: number;
  count: number;
  onMove: (direction: -1 | 1) => void;
  disabled?: boolean;
  axis?: "vertical" | "horizontal";
}) {
  const horizontal = axis === "horizontal";
  const Back = horizontal ? ChevronLeft : ChevronUp;
  const Forward = horizontal ? ChevronRight : ChevronDown;
  return (
    <span className="hgadm-move" role="group" aria-label={`${name} 순서`}>
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled || index === 0}
        onClick={(e) => {
          e.stopPropagation();
          onMove(-1);
        }}
        aria-label={`${name} ${horizontal ? "앞으로" : "위로"} 이동`}
        title={horizontal ? "한 칸 앞으로" : "한 칸 위로"}
      >
        <Back size={16} strokeWidth={2} />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled || index === count - 1}
        onClick={(e) => {
          e.stopPropagation();
          onMove(1);
        }}
        aria-label={`${name} ${horizontal ? "뒤로" : "아래로"} 이동`}
        title={horizontal ? "한 칸 뒤로" : "한 칸 아래로"}
      >
        <Forward size={16} strokeWidth={2} />
      </Button>
    </span>
  );
}

/** The row's place in its list, as members see it ("1" = shown first). */
export function OrderNumber({ position }: { position: number }) {
  return (
    <span className="hgadm-order-no" aria-label={`${position}번째`}>
      {position}
    </span>
  );
}
