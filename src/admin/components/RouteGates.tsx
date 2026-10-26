import { Navigate } from "react-router-dom";
import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { useAdminAuth } from "../auth";
import { AccessDenied } from "./AccessDenied";
import { LoadingState, EmptyState } from "./kit";
import { DashboardPage } from "../pages/Dashboard";
import { homeFallback } from "../lib/homeFallback";

/** Signed-in admins only: the login form, or the access-denied screen, otherwise. */
export function RequireAdmin({ children }: { children: ReactNode }) {
  const { status } = useAdminAuth();
  if (status === "booting") return <LoadingState label="로그인 확인 중…" />;
  if (status === "denied") return <AccessDenied />;
  if (status === "signed-out") return <Navigate to="/login" replace />;
  return <>{children}</>;
}

/** Scope gate for a whole page; shows the permission-denied state instead. */
export function RequireScope({ scope, children }: { scope: string; children: ReactNode }) {
  const { can } = useAdminAuth();
  if (!can(scope)) {
    return (
      <EmptyState
        icon={<Lock size={28} strokeWidth={1.75} />}
        title="접근 권한이 없습니다"
        desc={`이 화면을 보려면 '${scope}' 권한이 필요합니다. 필요한 경우 최고 관리자에게 요청하세요.`}
      />
    );
  }
  return <>{children}</>;
}

/** The portal's landing page: the dashboard, or the first area this tier can use. */
export function HomeRoute() {
  const { can } = useAdminAuth();
  if (can("users:read")) return <DashboardPage />;
  const fallback = homeFallback(can);
  if (fallback) return <Navigate to={fallback} replace />;
  return (
    <RequireScope scope="users:read">
      <DashboardPage />
    </RequireScope>
  );
}
