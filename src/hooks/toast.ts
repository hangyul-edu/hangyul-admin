import { createContext, useCallback, useContext } from "react";

import { errorMessage } from "../lib/http";

export type ToastKind = "success" | "error";
export interface ToastCtx {
  success: (m: string) => void;
  error: (m: string) => void;
}

export const ToastContext = createContext<ToastCtx | null>(null);

export function useToast(): ToastCtx {
  const c = useContext(ToastContext);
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
