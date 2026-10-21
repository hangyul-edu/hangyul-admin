import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { adminApi } from "../../api";
import { useAdminAuth } from "../../auth";
import { errorMessage } from "../../../lib/http";
import { ErrorState, LoadingState } from "../../components/kit";
import { useUnsavedChangesGuard } from "../../hooks/useUnsavedChangesGuard";
import { IntegrationDetail } from "./IntegrationDetail";
import { IntegrationList } from "./IntegrationList";
import { QUERY_KEY } from "./model";
import { Overview } from "./Overview";

/** Which item is open — in the URL, so it can be linked. */
function useSelectedItem() {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("item");

  // A new item opens at the top of the page (once it is actually open: the
  // unsaved-changes guard may hold the switch first).
  const shown = useRef(selectedId);
  useEffect(() => {
    if (shown.current === selectedId) return;
    shown.current = selectedId;
    window.scrollTo({ top: 0 });
  }, [selectedId]);

  return {
    selectedId,
    select: (id: string | null) => {
      if (id === selectedId) return;
      const next = new URLSearchParams(params);
      if (id) next.set("item", id);
      else next.delete("item");
      setParams(next);
    },
  };
}

export function SystemSettingsPage() {
  const { can } = useAdminAuth();
  const canEdit = can("settings:write");
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: adminApi.systemSettings });
  const nav = useSelectedItem();
  // Leaving an item with unsaved edits — another item, another page, the
  // browser's back button or the tab itself — asks first.
  const [dirty, setDirty] = useState(false);
  const guard = useUnsavedChangesGuard(dirty);

  const all = useMemo(() => query.data?.groups.flatMap((g) => g.integrations) ?? [], [query.data]);
  const selected = all.find((i) => i.id === nav.selectedId) ?? null;

  return (
    <div className="hgadm-cfg">
      <div className="hgadm-page-head">
        <div>
          <h1>연동·환경 설정</h1>
          <div className="hgadm-page-head__desc">
            외부 서비스의 키를 입력하고, 켜고 끄고, 연결을 확인합니다. 대부분 저장하는 즉시 적용됩니다.
          </div>
        </div>
      </div>

      {query.isPending ? (
        <LoadingState label="설정을 불러오는 중…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.data.restart_pending.length > 0 && (
            <div className="hgadm-cfg__restart" role="status">
              <AlertTriangle size={18} strokeWidth={2} aria-hidden />
              <div>
                <strong>서버를 다시 시작해야 적용되는 변경이 있습니다</strong>
                <span>
                  {query.data.restart_pending.map((p) => p.label).join(", ")} — 저장은 되었고, 재시작하면 적용됩니다.
                </span>
              </div>
            </div>
          )}
          <div className={`hgadm-cfg__layout ${selected ? "has-selection" : ""}`}>
            <IntegrationList data={query.data} selectedId={selected?.id ?? null} onSelect={nav.select} />
            <div className="hgadm-cfg__detail">
              {selected ? (
                <IntegrationDetail
                  key={selected.id}
                  integration={selected}
                  canEdit={canEdit}
                  onBack={() => nav.select(null)}
                  onDirtyChange={setDirty}
                />
              ) : (
                <Overview data={query.data} canEdit={canEdit} onSelect={nav.select} />
              )}
            </div>
          </div>
        </>
      )}

      {guard.dialog}
    </div>
  );
}
