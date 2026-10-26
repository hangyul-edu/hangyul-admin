import { useLayoutEffect, useRef } from "react";

/**
 * A ref that always holds the latest `value`, for event handlers and effects
 * that must call the current callback without re-subscribing when it changes.
 *
 * Updated in a layout effect rather than during render: a render React throws
 * away (or renders twice in Strict Mode) must not leak its value, and the
 * React lint rules flag a ref written while rendering. Layout effects run
 * before any effect or event handler can read it, so readers never see a
 * stale value.
 */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
