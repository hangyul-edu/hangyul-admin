import { createContext, useContext } from "react";
import type { AdminMe } from "./api";

/**
 * "denied" = the stored session authenticates fine but the account has no
 * admin role (GET /admin/me → 403). The session is kept so the user can
 * perform a full logout (incl. server-side revocation) from the
 * access-denied screen — they must never be stranded without a way out.
 */
export type AuthStatus = "booting" | "signed-out" | "denied" | "signed-in";

export interface AdminAuthCtx {
  status: AuthStatus;
  me: AdminMe | null;
  /** Email/password login; verifies the account holds an admin scope set. */
  login: (email: string, password: string) => Promise<void>;
  /** Revokes the server session and wipes every client trace, then lands on /login. */
  logout: () => Promise<void>;
  can: (scope: string) => boolean;
}

/** Provided by AdminAuthProvider (./AuthProvider). */
export const AdminAuthContext = createContext<AdminAuthCtx | null>(null);

export function useAdminAuth(): AdminAuthCtx {
  const c = useContext(AdminAuthContext);
  if (!c) throw new Error("useAdminAuth must be used within AdminAuthProvider");
  return c;
}
