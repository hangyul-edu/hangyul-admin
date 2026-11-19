import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, NetworkError, http, setAuthHandlers } from "../lib/http";
import { sessionIdOf } from "./lib/sessionId";
import { clearAdminSession, loadAdminSession, saveAdminSession } from "./lib/storage";
import type { AdminStoredSession } from "./lib/storage";
import type { AdminMe, TokenPair } from "./api";
import { AdminAuthContext, type AdminAuthCtx, type AuthStatus } from "./auth";

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>("booting");
  const [me, setMe] = useState<AdminMe | null>(null);
  const sessionRef = useRef<AdminStoredSession | null>(loadAdminSession());

  // The stored session is shared by every open portal tab, and refresh tokens
  // are single-use: once another tab rotates the pair, the copy held here is
  // dead. Adopt the stored pair when it is a newer pair of the SAME server
  // session (same `sid`), so this tab neither sends a revoked refresh token nor
  // signs every tab out after losing that race. A different session (another
  // admin signed in elsewhere) is never adopted. Mirrors the member app.
  const currentSession = useCallback((): AdminStoredSession | null => {
    const held = sessionRef.current;
    if (!held) return null;
    const stored = loadAdminSession();
    if (stored && stored.refreshToken !== held.refreshToken) {
      const sid = sessionIdOf(held.refreshToken);
      if (sid !== null && sid === sessionIdOf(stored.refreshToken)) sessionRef.current = stored;
    }
    return sessionRef.current;
  }, []);

  const applyTokens = useCallback((t: TokenPair) => {
    sessionRef.current = {
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      accessExpiresAt: Date.now() + (t.expires_in ?? 1800) * 1000,
    };
    saveAdminSession(sessionRef.current);
  }, []);

  const hardSignOut = useCallback(() => {
    const held = sessionRef.current;
    sessionRef.current = null;
    // The stored pair is shared by every tab. Clear it only while it is still
    // this tab's server session: if another tab has since signed in (another
    // admin, or the same one again), wiping it would sign that tab out on its
    // next load and orphan its server session.
    const stored = loadAdminSession();
    if (stored && held && isSameSession(stored, held)) clearAdminSession();
    // Belt-and-braces: the admin app itself only uses its localStorage key,
    // but a full logout must leave no client-side auth trace behind.
    try {
      sessionStorage.clear();
    } catch {
      /* storage may be unavailable (privacy mode) */
    }
    setMe(null);
    setStatus("signed-out");
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setAuthHandlers({
      getAccessToken: () => currentSession()?.accessToken ?? null,
      getRefreshToken: () => currentSession()?.refreshToken ?? null,
      onRefreshed: (access, refresh, expiresIn) => {
        sessionRef.current = {
          accessToken: access,
          refreshToken: refresh,
          accessExpiresAt: Date.now() + expiresIn * 1000,
        };
        saveAdminSession(sessionRef.current);
      },
      onExpired: () => hardSignOut(),
    });
    // Wired once: both callbacks are stable, and read the session through the ref.
  }, [currentSession, hardSignOut]);

  const login = useCallback(
    async (email: string, password: string): Promise<void> => {
      const tokens = await http.post<TokenPair>("/auth/login/email", { email, password }, { auth: false });
      applyTokens(tokens);
      try {
        const profile = await http.get<AdminMe>("/admin/me");
        setMe(profile);
        setStatus("signed-in");
      } catch (e) {
        // Not an admin (403) or any other failure → drop the session again,
        // on the server too: the sign-in above opened a server session, and
        // dropping only the local copy would leave it live with nobody
        // holding it. Best effort, as on logout.
        try {
          await http.post("/auth/logout", { refresh_token: tokens.refresh_token });
        } catch {
          /* best effort */
        }
        hardSignOut();
        if (e instanceof ApiError && e.status === 403) {
          // A plain Error: errorMessage shows its text, whereas an ApiError
          // would show the generic catalog sentence for `forbidden` instead.
          throw new Error("관리자 권한이 없는 계정이에요.");
        }
        throw e;
      }
    },
    [applyTokens, hardSignOut],
  );

  const logout = useCallback(async (): Promise<void> => {
    const refresh = sessionRef.current?.refreshToken;
    if (refresh) {
      try {
        await http.post("/auth/logout", { refresh_token: refresh });
      } catch {
        /* best effort */
      }
    }
    hardSignOut();
  }, [hardSignOut]);

  // Cold-start: restore the session and re-verify admin access. The check
  // is time-boxed — a hung request must degrade to the login form, never
  // leave the user on a permanent "checking session" spinner.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!sessionRef.current) {
        setStatus("signed-out");
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const profile = await Promise.race([
          http.get<AdminMe>("/admin/me"),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new SessionCheckTimeout("session check timed out")), 10_000);
          }),
        ]);
        if (!cancelled) {
          setMe(profile);
          setStatus("signed-in");
        }
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 403) {
          // Authenticated but not an admin — keep the session and show the
          // access-denied screen so the user can log out from there. (The
          // /login route instead clears such a session and shows the form.)
          setStatus("denied");
        } else if (isTransient(e)) {
          // Offline, API down, rate limited, or the check timed out: nothing is known to be
          // wrong with the stored session, so it is kept for the next load
          // (and for other open tabs) — the login form still appears now.
          sessionRef.current = null;
          setStatus("signed-out");
        } else {
          // The server rejected the session (401, or it could not be
          // refreshed): drop it everywhere.
          hardSignOut();
        }
      } finally {
        clearTimeout(timer); // the race settled; the time-box is done
      }
    })();
    return () => {
      cancelled = true;
    };
    // Once, on mount: hardSignOut is stable.
  }, [hardSignOut]);

  const value = useMemo<AdminAuthCtx>(
    () => ({
      status,
      me,
      login,
      logout,
      can: (scope: string) => me?.scopes.includes(scope) ?? false,
    }),
    [status, me, login, logout],
  );
  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

/** Whether two pairs belong to one sign-in: the same `sid`, or the very same token. */
function isSameSession(a: AdminStoredSession, b: AdminStoredSession): boolean {
  if (a.refreshToken === b.refreshToken) return true;
  const sid = sessionIdOf(a.refreshToken);
  return sid !== null && sid === sessionIdOf(b.refreshToken);
}

/** A failure that says nothing about the session itself: no answer, a 5xx, rate limiting, or the time-box. */
function isTransient(e: unknown): boolean {
  if (e instanceof ApiError) return e.status >= 500 || e.status === 429;
  return e instanceof NetworkError || e instanceof SessionCheckTimeout;
}

class SessionCheckTimeout extends Error {}
