import { Link, useRouteError } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { Button, EmptyState } from "./kit";
import { CrashScreen } from "./ErrorBoundary";

/**
 * The data router catches every error thrown while a route renders (a page
 * crash, or a page chunk still missing after the one stale-chunk reload) and
 * would otherwise show its own English developer screen in place of the whole
 * portal. These are the routes' error elements instead.
 */

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "";
}

/**
 * A page that crashed, shown where the page would be: the sidebar and logout
 * stay usable, and navigating to another page clears the error.
 */
export function PageError() {
  const message = messageOf(useRouteError());
  return (
    <div role="alert">
      <EmptyState
        icon={<AlertTriangle size={28} strokeWidth={1.75} />}
        title="화면을 표시하지 못했어요"
        desc={`예상치 못한 오류가 발생했습니다. 새로고침하거나 다른 화면으로 이동해 주세요.${message ? ` (${message})` : ""}`}
        action={
          <div className="hgadm-row">
            <Button variant="primary" onClick={() => window.location.reload()}>
              새로고침
            </Button>
            <Link className="hgadm-btn hgadm-btn--secondary" to="/">
              홈으로
            </Link>
          </div>
        }
      />
    </div>
  );
}

/** The portal frame (or the login screen) itself crashed: the full-screen card. */
export function ShellError() {
  return <CrashScreen message={messageOf(useRouteError())} />;
}
