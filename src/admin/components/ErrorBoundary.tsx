import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { API_BASE_URL } from "../../lib/config";
import { clearAdminSession, loadAdminSession } from "../lib/storage";

interface State {
  error: Error | null;
}

/**
 * Wipes the stored session (a corrupt session being the most likely culprit
 * of a crash) and reloads the login screen. Outside every provider, so the
 * server session is revoked here directly, best-effort: `keepalive` lets the
 * request outlive the navigation, and a failure (an expired access token, no
 * network) still leaves the client side cleared.
 */
export function resetToLogin(): void {
  const stored = loadAdminSession();
  if (stored) {
    try {
      void fetch(`${API_BASE_URL}/auth/logout`, {
        method: "POST",
        keepalive: true,
        headers: { "content-type": "application/json", authorization: `Bearer ${stored.accessToken}` },
        body: JSON.stringify({ refresh_token: stored.refreshToken }),
      }).catch(() => {
        /* best effort */
      });
    } catch {
      /* best effort */
    }
  }
  try {
    clearAdminSession();
    sessionStorage.clear();
  } catch {
    /* storage unavailable */
  }
  window.location.href = "/login";
}

/** The full-screen crash card: the shell itself (or the login screen) could not render. */
export function CrashScreen({ message }: { message: string }) {
  return (
    <div className="hgadm-login">
      <div className="hgadm-login__card" role="alert">
        <div className="hgadm-login__mark" aria-hidden>
          <AlertTriangle size={30} strokeWidth={1.75} />
        </div>
        <h1 className="hgadm-login__title">화면을 표시하지 못했어요</h1>
        <p className="hgadm-login__sub">
          예상치 못한 오류가 발생했습니다. 로그인 정보를 초기화하고 로그인 화면으로 이동해 주세요.
        </p>
        <pre className="hgadm-json hgadm-mb-16">{message}</pre>
        <button className="hgadm-btn hgadm-btn--primary hgadm-btn--lg hgadm-btn--block" onClick={resetToLogin}>
          로그인 정보 초기화 후 로그인 화면으로
        </button>
      </div>
    </div>
  );
}

/**
 * Last line of defense outside the router: a crash in a provider must never
 * leave the admin app as a blank page. Crashes inside the router never get
 * here — the router catches them itself, and App.tsx gives its routes their
 * own error elements (RouteError.tsx).
 */
export class AdminErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[admin] render crash:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <CrashScreen message={this.state.error.message} />;
  }
}
