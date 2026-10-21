import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useBlocker } from "react-router-dom";
import { ConfirmDialog } from "../components/kit";

export const UNSAVED_CHANGES_TITLE = "저장하지 않은 변경이 있습니다";
export const UNSAVED_CHANGES_MESSAGE =
  "이동하면 입력한 내용이 사라집니다. 저장하려면 '계속 편집'을 누른 뒤 '저장'을 누르세요.";

export interface GuardWording {
  title?: string;
  message?: ReactNode;
  leaveLabel?: string;
  stayLabel?: string;
}

/** The one dialog every guard shows, so the question reads the same everywhere. */
function UnsavedChangesDialog({
  open,
  wording,
  onStay,
  onLeave,
}: {
  open: boolean;
  wording: GuardWording;
  onStay: () => void;
  onLeave: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title={wording.title ?? UNSAVED_CHANGES_TITLE}
      message={wording.message ?? UNSAVED_CHANGES_MESSAGE}
      confirmLabel={wording.leaveLabel ?? "나가기"}
      cancelLabel={wording.stayLabel ?? "계속 편집"}
      danger
      onCancel={onStay}
      onConfirm={onLeave}
    />
  );
}

/* ---------- Dirty tracking ---------- */

/**
 * A data-only copy of `value`: what JSON keeps. Functions, `undefined` fields
 * and class instances (Dates become strings) fall away, so two snapshots can be
 * compared structurally without caring how the form holds them.
 */
export function plainSnapshot(value: unknown): unknown {
  return value === undefined ? null : (JSON.parse(JSON.stringify(value)) as unknown);
}

/** Structural equality of two snapshots; key order does not matter. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((k) => Object.prototype.hasOwnProperty.call(right, k) && deepEqual(left[k], right[k]));
}

interface Baseline {
  key: unknown;
  snapshot: unknown;
}

/**
 * Whether a form has been edited since it opened.
 *
 * `values` is the editor's working copy — `null` while the editor is closed.
 * A baseline snapshot is taken the moment it turns non-null (the editor opens
 * on an empty draft, or on a loaded record), and `dirty` is true while the
 * current values differ from it structurally. Pass `normalise` to drop the
 * fields that are derived or transient (a preview position, a computed
 * label) so they never count as an edit; pass `key` (the record's id) when
 * one editor is re-pointed at another record without closing in between —
 * the baseline is retaken when the key changes.
 *
 * `reset()` makes the current values the baseline (after a successful save
 * that keeps the editor open); closing the editor (`values` back to null)
 * clears it, so the next open starts clean.
 */
export function useDirtyBaseline<T>(
  values: T | null | undefined,
  options: { normalise?: (values: T) => unknown; key?: unknown } = {},
) {
  const { normalise, key } = options;
  const take = (v: T) => plainSnapshot(normalise ? normalise(v) : v);
  const [baseline, setBaseline] = useState<Baseline | null>(null);

  // Adjusted during render (React's "derived state" pattern), so the first
  // render of a freshly opened editor already compares against its baseline.
  let entry = baseline;
  if (values === null || values === undefined) {
    if (entry !== null) {
      entry = null;
      setBaseline(null);
    }
  } else if (entry === null || !Object.is(entry.key, key)) {
    entry = { key, snapshot: take(values) };
    setBaseline(entry);
  }

  const dirty =
    values !== null && values !== undefined && entry !== null && !deepEqual(entry.snapshot, take(values));

  const latest = useRef({ values, key, take });
  latest.current = { values, key, take };
  const reset = useCallback((next?: T) => {
    const { values: current, key: k, take: snap } = latest.current;
    const v = next ?? current;
    setBaseline(v === null || v === undefined ? null : { key: k, snapshot: snap(v) });
  }, []);

  return { dirty, reset };
}

/* ---------- Route + tab-close guard ---------- */

/** Holds in-app navigations and warns on tab close while `isDirty`. */
function useRouteGuard(isDirty: boolean) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty &&
      (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  );

  // Edits gone while the question is up (saved or discarded underneath it):
  // nothing is at stake any more, so the held navigation is just dropped.
  useEffect(() => {
    if (!isDirty && blocker.state === "blocked") blocker.reset();
  }, [isDirty, blocker]);

  useEffect(() => {
    if (!isDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const blocked = blocker.state === "blocked";
  const stay = () => {
    if (blocker.state === "blocked") blocker.reset();
  };
  const leave = () => {
    if (blocker.state === "blocked") blocker.proceed();
  };
  return { blocked, stay, leave };
}

/**
 * Keeps unsaved edits from being lost on the way out of a page. While `isDirty`:
 *
 * - every in-app navigation (sidebar link, back/forward, `navigate()`, a
 *   search-param change) is held, and the portal's confirm dialog asks:
 *   '계속 편집' stays with the edits intact, '나가기' lets the navigation go;
 * - closing or reloading the tab gets the browser's own prompt (`beforeunload`).
 *
 * Nothing is held when the form is clean, so a save or a discard that drops
 * `isDirty` releases the guard on its own; unmounting releases it too.
 *
 * Render the returned `dialog` somewhere in the page. Needs the data router
 * (the app's `createBrowserRouter`; `createMemoryRouter` in tests). The data
 * router consults one blocker at a time, so call this (or `useGuardedClose`)
 * once per page — compute one `isDirty` from every form the page holds.
 */
export function useUnsavedChangesGuard(isDirty: boolean, options: GuardWording = {}) {
  const { blocked, stay, leave } = useRouteGuard(isDirty);
  const dialog = <UnsavedChangesDialog open={blocked} wording={options} onStay={stay} onLeave={leave} />;
  return { blocked, stay, leave, dialog };
}

/**
 * The guard for an editor that can also be dismissed in place — a modal
 * (backdrop click, Escape, the close or cancel button) or a side panel.
 *
 * Route changes and tab closes are guarded as by `useUnsavedChangesGuard`.
 * On top of that, `requestClose()` closes a clean editor at once and asks
 * first when it is dirty; `confirmDiscard(action)` does the same for any
 * other step that would throw the edits away (opening another record in the
 * same editor). One dialog serves every exit, so a route change while a
 * dirty editor is open is asked about exactly once; '나가기' there lets the
 * navigation go and closes the editor with it.
 *
 * Render the returned `dialog` next to the editor (outside its modal).
 */
export function useGuardedClose(isDirty: boolean, close: () => void, options: GuardWording = {}) {
  const route = useRouteGuard(isDirty);
  // The discarding step waiting for an answer, if any.
  const [pending, setPending] = useState<{ run: () => void } | null>(null);

  const confirmDiscard = (action: () => void) => {
    if (isDirty) setPending({ run: action });
    else action();
  };
  const requestClose = () => confirmDiscard(close);

  // Edits gone while the question is up: nothing to lose, so the question goes.
  useEffect(() => {
    if (!isDirty && pending) setPending(null);
  }, [isDirty, pending]);

  const asking = route.blocked || pending !== null;
  const stay = () => {
    setPending(null);
    route.stay();
  };
  const leave = () => {
    const step = pending;
    setPending(null);
    if (route.blocked) {
      // The navigation takes the page away; close so an editor that outlives
      // it (a search-param change) does not keep showing the dropped edits.
      route.leave();
      close();
      return;
    }
    step?.run();
  };

  const dialog = <UnsavedChangesDialog open={asking} wording={options} onStay={stay} onLeave={leave} />;
  return { blocked: route.blocked, asking, requestClose, confirmDiscard, stay, leave, dialog };
}
