import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import { errorMessage } from "../lib/http";

type ToastKind = "success" | "error";
interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}
interface ToastCtx {
  success: (m: string) => void;
  error: (m: string) => void;
}

const Ctx = createContext<ToastCtx | null>(null);
let seq = 1;
/** Visible time before auto-dismiss. */
const DURATION_MS = 3000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((list) => list.filter((x) => x.id !== id));
  }, []);

  // (Re)start the auto-dismiss timer for a toast — restarting keeps a repeated
  // message from stacking; the visible one just gets its countdown reset.
  const arm = useCallback(
    (id: number) => {
      const existing = timers.current.get(id);
      if (existing) clearTimeout(existing);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), DURATION_MS),
      );
    },
    [dismiss],
  );

  const show = useCallback(
    (message: string, kind: ToastKind) => {
      setToasts((list) => {
        const existing = list.find((x) => x.message === message && x.kind === kind);
        if (existing) {
          arm(existing.id); // same message already up → restart, don't stack
          return list;
        }
        const id = seq++;
        arm(id);
        return [...list, { id, kind, message }];
      });
    },
    [arm],
  );

  // Clear every pending timer if the provider unmounts.
  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach((t) => clearTimeout(t));
      map.clear();
    };
  }, []);

  // Stable across renders, so `useToastError`'s callback (and any effect that
  // lists the toast API) does not change identity whenever a toast appears.
  const value = useMemo<ToastCtx>(
    () => ({
      success: (m) => show(m, "success"),
      error: (m) => show(m, "error"),
    }),
    [show],
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      {/* "hg-" prefix: plain ".toast" classes are hidden by ad-blocker
          cosmetic filters (EasyList carries a ##.toast rule). */}
      <div className="hg-toast-wrap" role="status" aria-live="polite" aria-atomic="true">
        {toasts.map((t) => (
          <div key={t.id} className={`hg-toast hg-toast--${t.kind}`}>
            <span className="hg-toast__icon">{t.kind === "success" ? "✓" : "✕"}</span>
            {t.message}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): ToastCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useToast must be used within ToastProvider");
  return c;
}

/**
 * Report a failed request to the user.
 *
 * Every mutation surfaces a failure the same way — the server's message when
 * it sent one, a safe fallback otherwise — so screens pass this straight to
 * `onError` instead of repeating the closure.
 */
export function useToastError(): (error: unknown) => void {
  const toast = useToast();
  return useCallback((error: unknown) => toast.error(errorMessage(error)), [toast]);
}
