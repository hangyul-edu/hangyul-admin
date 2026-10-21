import { useEffect, type ReactNode } from "react";
import { useBlocker } from "react-router-dom";
import { ConfirmDialog } from "../components/kit";

export const UNSAVED_CHANGES_TITLE = "저장하지 않은 변경이 있습니다";
export const UNSAVED_CHANGES_MESSAGE =
  "이동하면 입력한 내용이 사라집니다. 저장하려면 '계속 편집'을 누른 뒤 '저장'을 누르세요.";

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
 * (the app's `createBrowserRouter`; `createMemoryRouter` in tests).
 */
export function useUnsavedChangesGuard(
  isDirty: boolean,
  options: { title?: string; message?: ReactNode; leaveLabel?: string; stayLabel?: string } = {},
) {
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

  const dialog = (
    <ConfirmDialog
      open={blocked}
      title={options.title ?? UNSAVED_CHANGES_TITLE}
      message={options.message ?? UNSAVED_CHANGES_MESSAGE}
      confirmLabel={options.leaveLabel ?? "나가기"}
      cancelLabel={options.stayLabel ?? "계속 편집"}
      danger
      onCancel={stay}
      onConfirm={leave}
    />
  );

  return { blocked, stay, leave, dialog };
}
