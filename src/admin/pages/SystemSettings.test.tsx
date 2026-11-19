import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import { SystemSettingsPage } from "./SystemSettings";
import { toChanges } from "./settings/model";
import { adminApi, type IntegrationSettings, type SettingField, type SettingsPageData } from "../api";
import { ApiError } from "../../lib/http";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      systemSettings: vi.fn(),
      saveIntegration: vi.fn(),
      testIntegration: vi.fn(),
      aiModels: vi.fn(),
    },
  };
});

let scopes: string[] = ["settings:read", "settings:write"];
vi.mock("../auth", () => ({
  useAdminAuth: () => ({
    status: "signed-in",
    me: null,
    login: vi.fn(),
    logout: vi.fn(),
    can: (scope: string) => scopes.includes(scope),
  }),
}));

const api = vi.mocked(adminApi);

function field(over: Partial<SettingField>): SettingField {
  return {
    key: "sendgrid.api_key",
    label: "API 키",
    help: "",
    kind: "secret",
    required: true,
    restart_required: false,
    placeholder: "",
    choices: [],
    env_var: "SENDGRID_API_KEY",
    source: "env",
    cleared: false,
    value: null,
    secret: { is_set: true, hint: "••••9876" },
    updated_at: null,
    ...over,
  };
}

function sendgrid(over: Partial<IntegrationSettings> = {}): IntegrationSettings {
  return {
    id: "sendgrid",
    group: "messaging",
    name: "SendGrid 이메일",
    description: "기본 메일 서비스입니다.",
    note: "",
    kind: "integration",
    status: "active",
    status_label: "사용 중",
    toggle: { enabled: true, source: "env" },
    testable: true,
    restart_pending: [],
    last_check: null,
    facts: [],
    fields: [
      field({}),
      field({
        key: "sendgrid.from_name",
        label: "보내는 이름",
        kind: "text",
        required: false,
        secret: null,
        value: "Hangyul",
        env_var: "SENDGRID_FROM_NAME",
      }),
    ],
    ...over,
  };
}

const smtp: IntegrationSettings = {
  ...sendgrid(),
  id: "smtp",
  name: "SMTP 이메일",
  status: "not_configured",
  status_label: "미설정",
  toggle: { enabled: false, source: "env" },
  fields: [
    field({ key: "email.host", label: "메일 서버 주소", kind: "text", secret: null, value: "", env_var: "SMTP_HOST" }),
  ],
};

function page(integration = sendgrid(), over: Partial<SettingsPageData> = {}): SettingsPageData {
  return {
    groups: [{ id: "messaging", label: "이메일·문자", description: "", integrations: [integration, smtp] }],
    restart_pending: [],
    encryption_key_source: "env",
    environment: { app_env: "local", database: "localhost:5432/hangyul" },
    revision: 1,
    ...over,
  };
}

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.search}</div>;
}

// The data router (as in the app): the unsaved-changes guard blocks its
// navigations. A link stands in for the sidebar.
function renderPage(entry = "/settings?item=sendgrid") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        path: "/settings",
        element: (
          <>
            <nav aria-label="사이드바">
              <Link to="/users">사용자</Link>
            </nav>
            <SystemSettingsPage />
            <Where />
          </>
        ),
      },
      { path: "/users", element: <h1>사용자 목록</h1> },
    ],
    { initialEntries: [entry] },
  );
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const detail = async () => screen.findByRole("form", { name: "SendGrid 이메일" });
const saveButton = (d: HTMLElement) => within(d).getByRole("button", { name: "저장" });

describe("SystemSettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scopes = ["settings:read", "settings:write"];
    api.systemSettings.mockResolvedValue(page());
  });

  it("opens on an overview and a list; picking an item shows only that item", async () => {
    renderPage("/settings");
    expect(await screen.findByRole("heading", { name: "한눈에 보기" })).toBeInTheDocument();
    const list = screen.getByRole("navigation", { name: "설정 항목" });
    expect(within(list).getByRole("button", { name: /SendGrid 이메일.*사용 중/ })).toBeInTheDocument();
    await userEvent.click(within(list).getByRole("button", { name: /SMTP 이메일/ }));
    expect(await screen.findByRole("form", { name: "SMTP 이메일" })).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("?item=smtp");
    expect(screen.queryByRole("form", { name: "SendGrid 이메일" })).toBeNull();
  });

  it("shows a saved secret only masked, and an empty input keeps it", async () => {
    renderPage();
    const d = await detail();
    expect(within(d).getByText("••••9876 저장됨")).toBeInTheDocument();
    expect(within(d).getByLabelText(/^API 키/)).toHaveValue("");
    expect(within(d).getByText("변경 사항 없음")).toBeInTheDocument();
    expect(saveButton(d)).toBeDisabled();
  });

  it("typing a new key and saving sends it as a secret, and says it was applied", async () => {
    const after = {
      ...sendgrid(),
      fields: [field({ source: "admin", secret: { is_set: true, hint: "••••ABCD" } }), sendgrid().fields[1]],
    };
    api.saveIntegration.mockResolvedValue({
      integration: after,
      applied: { "sendgrid.api_key": "live" },
      message: "저장했습니다. 바로 적용되었습니다.",
    });
    renderPage();
    const d = await detail();
    api.systemSettings.mockResolvedValue(page(after));
    await userEvent.type(within(d).getByLabelText(/^API 키/), "SG.new-key-ABCD");
    expect(within(d).getByText(/저장하지 않은 변경 1개/)).toBeInTheDocument();
    await userEvent.click(saveButton(d));
    await waitFor(() =>
      expect(api.saveIntegration).toHaveBeenCalledWith("sendgrid", {
        changes: [{ key: "sendgrid.api_key", action: "set", secret: "SG.new-key-ABCD" }],
      }),
    );
    expect(await within(d).findByText("저장했습니다. 바로 적용되었습니다.")).toBeInTheDocument();
    expect(await within(d).findByText("••••ABCD 저장됨")).toBeInTheDocument();
    expect(within(d).getByLabelText(/^API 키/)).toHaveValue("");
  });

  it("Enter in a field saves", async () => {
    api.saveIntegration.mockResolvedValue({
      integration: sendgrid(),
      applied: { "sendgrid.from_name": "live" },
      message: "저장했습니다. 바로 적용되었습니다.",
    });
    renderPage();
    const d = await detail();
    const name = within(d).getByLabelText("보내는 이름");
    await userEvent.clear(name);
    await userEvent.type(name, "한귤{Enter}");
    await waitFor(() =>
      expect(api.saveIntegration).toHaveBeenCalledWith("sendgrid", {
        changes: [{ key: "sendgrid.from_name", action: "set", value: "한귤" }],
      }),
    );
  });

  it("a restart-only save says it applies after a restart", async () => {
    api.saveIntegration.mockResolvedValue({
      integration: sendgrid(),
      applied: { "sendgrid.from_name": "restart" },
      message: "저장했습니다. 서버를 다시 시작하면 적용됩니다.",
    });
    renderPage();
    const d = await detail();
    await userEvent.type(within(d).getByLabelText("보내는 이름"), "!{Enter}");
    expect(await within(d).findByText("저장했습니다. 서버를 다시 시작하면 적용됩니다.")).toBeInTheDocument();
  });

  it("the typed secret is hidden until asked for", async () => {
    renderPage();
    const d = await detail();
    const input = within(d).getByLabelText(/^API 키/);
    expect(input).toHaveAttribute("type", "password");
    await userEvent.type(input, "abc");
    await userEvent.click(within(d).getByRole("button", { name: "입력값 보기" }));
    expect(input).toHaveAttribute("type", "text");
  });

  it("removing a key needs a confirmation and then a save", async () => {
    api.saveIntegration.mockResolvedValue({
      integration: sendgrid(),
      applied: {},
      message: "저장했습니다. 바로 적용되었습니다.",
    });
    renderPage();
    const d = await detail();
    await userEvent.click(within(d).getByRole("button", { name: "삭제" }));
    await userEvent.click(await screen.findByRole("button", { name: "삭제 표시" }));
    expect(within(d).getByText("저장하면 이 값을 삭제합니다")).toBeInTheDocument();
    expect(api.saveIntegration).not.toHaveBeenCalled();
    await userEvent.click(saveButton(d));
    await waitFor(() =>
      expect(api.saveIntegration).toHaveBeenCalledWith("sendgrid", {
        changes: [{ key: "sendgrid.api_key", action: "clear" }],
      }),
    );
  });

  it("shows the server's message next to the field that failed, and keeps what was typed", async () => {
    api.saveIntegration.mockRejectedValue(
      new ApiError(422, "settings.invalid", "입력값을 확인하세요.", {
        fields: { "sendgrid.from_name": "너무 깁니다." },
      }),
    );
    renderPage();
    const d = await detail();
    const name = within(d).getByLabelText("보내는 이름");
    await userEvent.clear(name);
    await userEvent.type(name, "새 이름");
    await userEvent.click(saveButton(d));
    expect(await within(d).findByRole("alert")).toHaveTextContent("너무 깁니다.");
    expect(within(d).getByText(/저장하지 못했습니다/)).toBeInTheDocument();
    expect(within(d).getByDisplayValue("새 이름")).toBeInTheDocument();
  });

  it("turning off asks first and says the key is kept", async () => {
    const off = sendgrid({ status: "off", status_label: "꺼짐", toggle: { enabled: false, source: "admin" } });
    api.saveIntegration.mockResolvedValue({
      integration: off,
      applied: { "toggle:sendgrid": "live" },
      message: "저장했습니다. 바로 적용되었습니다.",
    });
    renderPage();
    const d = await detail();
    api.systemSettings.mockResolvedValue(page(off));
    await userEvent.click(within(d).getByRole("checkbox", { name: "SendGrid 이메일 사용" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("지워지지 않으니");
    await userEvent.click(within(dialog).getByRole("button", { name: "끄기" }));
    await waitFor(() => expect(api.saveIntegration).toHaveBeenCalledWith("sendgrid", { changes: [], enabled: false }));
    expect(await within(d).findByText("꺼짐", { selector: ".hgadm-cfg__pill" })).toBeInTheDocument();
  });

  it("tests the connection with the values typed so far, without saving them", async () => {
    api.testIntegration.mockResolvedValue({
      ok: false,
      message: "SendGrid가 API 키를 거부했습니다. 키를 확인하세요.",
      latency_ms: 210,
      details: [],
      used_unsaved_values: true,
    });
    renderPage();
    const d = await detail();
    await userEvent.type(within(d).getByLabelText(/^API 키/), "SG.try-this");
    await userEvent.click(within(d).getByRole("button", { name: /입력한 값으로 테스트/ }));
    await waitFor(() =>
      expect(api.testIntegration).toHaveBeenCalledWith("sendgrid", {
        values: {},
        secrets: { "sendgrid.api_key": "SG.try-this" },
      }),
    );
    expect(await within(d).findByText("연결 실패")).toBeInTheDocument();
    expect(within(d).getByText(/거부했습니다/)).toBeInTheDocument();
    expect(api.saveIntegration).not.toHaveBeenCalled();
  });

  it("drops a test result once the values it tested change", async () => {
    api.testIntegration.mockResolvedValue({
      ok: true,
      message: "SendGrid에 연결했습니다.",
      latency_ms: 120,
      details: [],
      used_unsaved_values: true,
    });
    renderPage();
    const d = await detail();
    const key = within(d).getByLabelText(/^API 키/);
    await userEvent.type(key, "SG.good");
    await userEvent.click(within(d).getByRole("button", { name: /입력한 값으로 테스트/ }));
    expect(await within(d).findByText("연결 성공")).toBeInTheDocument();
    // Retyped after the test: the green result no longer describes the form.
    await userEvent.type(key, "-typo");
    expect(within(d).queryByText("연결 성공")).not.toBeInTheDocument();
  });

  it("prints a tester's plain facts as label and value, not as a provider verdict", async () => {
    // The local Whisper and LiveKit testers report `{label, value}` rows; only
    // the AI tester reports `{provider, ok, message}`. The box once printed the
    // former as "✕ undefined: undefined".
    api.systemSettings.mockResolvedValue(
      page(
        sendgrid({
          last_check: {
            ok: true,
            message: "LiveKit 서버가 응답했습니다 (12 ms).",
            latency_ms: 12,
            checked_at: "2026-09-29T00:00:00Z",
            checked_by: "관리자",
            used_unsaved_values: false,
            details: [
              { label: "주소", value: "ws://127.0.0.1:7880" },
              { label: "열린 방", value: "2" },
              { provider: "OpenAI · gpt-4o", ok: false, message: "키 거부" },
            ],
          },
        }),
      ),
    );
    renderPage();
    const d = await detail();
    const box = within(d).getByRole("region", { name: "연결 확인" });
    expect(box).toHaveTextContent("주소: ws://127.0.0.1:7880");
    expect(box).toHaveTextContent("열린 방: 2");
    expect(box).toHaveTextContent("✕ OpenAI · gpt-4o: 키 거부");
    expect(box).not.toHaveTextContent("undefined");
  });

  it("a stored test of unsaved values does not paint the saved setup as failing", async () => {
    api.systemSettings.mockResolvedValue(
      page(
        sendgrid({
          last_check: {
            ok: false,
            message: "거부",
            latency_ms: 300,
            checked_at: "2026-09-29T00:00:00Z",
            checked_by: "관리자",
            used_unsaved_values: true,
          },
        }),
      ),
    );
    renderPage();
    const d = await detail();
    const box = within(d).getByRole("region", { name: "연결 확인" });
    expect(box).toHaveTextContent("마지막 테스트 (저장하지 않은 값): 실패");
    expect(box).not.toHaveClass("is-fail");
  });

  it("asks before leaving an item with unsaved changes", async () => {
    renderPage();
    const d = await detail();
    await userEvent.type(within(d).getByLabelText("보내는 이름"), "x");
    await userEvent.click(
      within(screen.getByRole("navigation", { name: "설정 항목" })).getByRole("button", { name: /SMTP 이메일/ }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("저장하지 않은 변경이 있습니다");
    await userEvent.click(within(dialog).getByRole("button", { name: "계속 편집" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByTestId("where")).toHaveTextContent("?item=sendgrid");
    expect(within(d).getByDisplayValue("Hangyulx")).toBeInTheDocument();
  });

  it("'나가기' on that question drops the edits and opens the other item", async () => {
    renderPage();
    const d = await detail();
    await userEvent.type(within(d).getByLabelText("보내는 이름"), "x");
    await userEvent.click(
      within(screen.getByRole("navigation", { name: "설정 항목" })).getByRole("button", { name: /SMTP 이메일/ }),
    );
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "나가기" }));
    expect(await screen.findByRole("form", { name: "SMTP 이메일" })).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("?item=smtp");
    // The edits went with the item; the next item switch is not questioned.
    await userEvent.click(
      within(screen.getByRole("navigation", { name: "설정 항목" })).getByRole("button", { name: /SendGrid 이메일/ }),
    );
    expect(await screen.findByRole("form", { name: "SendGrid 이메일" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks before a sidebar navigation with unsaved changes; '계속 편집' stays, '나가기' leaves", async () => {
    renderPage();
    const d = await detail();
    await userEvent.type(within(d).getByLabelText("보내는 이름"), "x");
    await userEvent.click(screen.getByRole("link", { name: "사용자" }));
    let dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("저장하지 않은 변경이 있습니다");
    await userEvent.click(within(dialog).getByRole("button", { name: "계속 편집" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(d).getByDisplayValue("Hangyulx")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("link", { name: "사용자" }));
    dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "나가기" }));
    expect(await screen.findByRole("heading", { name: "사용자 목록" })).toBeInTheDocument();
  });

  it("lets a sidebar navigation through when nothing changed, and after a save", async () => {
    api.saveIntegration.mockResolvedValue({
      message: "저장했습니다.",
      applied: { "sendgrid.from_name": "live" },
      integration: sendgrid({
        fields: [
          field({}),
          field({
            key: "sendgrid.from_name",
            label: "보내는 이름",
            kind: "text",
            required: false,
            secret: null,
            value: "Hangyulx",
            env_var: "SENDGRID_FROM_NAME",
          }),
        ],
      }),
    });
    const { unmount } = renderPage();
    let d = await detail();
    await userEvent.click(screen.getByRole("link", { name: "사용자" }));
    expect(await screen.findByRole("heading", { name: "사용자 목록" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();

    renderPage();
    d = await detail();
    await userEvent.type(within(d).getByLabelText("보내는 이름"), "x");
    await userEvent.click(saveButton(d));
    await waitFor(() => expect(api.saveIntegration).toHaveBeenCalled());
    await screen.findByText("저장했습니다.");
    await userEvent.click(screen.getByRole("link", { name: "사용자" }));
    expect(await screen.findByRole("heading", { name: "사용자 목록" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("warns on tab close only while an item has unsaved changes", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const unloads = (spy: typeof add) => spy.mock.calls.filter(([type]) => type === "beforeunload").length;
    const { unmount } = renderPage();
    const d = await detail();
    expect(unloads(add)).toBe(0);
    await userEvent.type(within(d).getByLabelText("보내는 이름"), "x");
    expect(unloads(add)).toBe(1);
    await userEvent.click(within(d).getByRole("button", { name: "취소" }));
    expect(unloads(remove)).toBe(1);
    await userEvent.type(within(d).getByLabelText("보내는 이름"), "y");
    expect(unloads(add)).toBe(2);
    unmount();
    expect(unloads(remove)).toBe(2);
    vi.restoreAllMocks();
  });

  it("flags settings that wait for a restart", async () => {
    api.systemSettings.mockResolvedValue(
      page(sendgrid(), { restart_pending: [{ key: "background_jobs_enabled", label: "백그라운드 작업 실행" }] }),
    );
    renderPage();
    expect(await screen.findByText(/서버를 다시 시작해야 적용되는 변경이 있습니다/)).toBeInTheDocument();
    expect(screen.getByText(/백그라운드 작업 실행/)).toBeInTheDocument();
  });

  it("is read-only without settings:write", async () => {
    scopes = ["settings:read"];
    renderPage();
    const d = await detail();
    expect(within(d).queryByRole("button", { name: "저장" })).toBeNull();
    expect(within(d).queryByRole("button", { name: /테스트/ })).toBeNull();
    expect(within(d).getByLabelText(/^API 키/)).toBeDisabled();
    expect(within(d).getByRole("checkbox", { name: "SendGrid 이메일 사용" })).toBeDisabled();
    expect(within(d).getByText(/조회 전용입니다/)).toBeInTheDocument();
  });
});

describe("SystemSettingsPage — AI models", () => {
  const ai: IntegrationSettings = {
    ...sendgrid(),
    id: "ai",
    name: "AI 사용·모델 선택",
    toggle: { enabled: true, source: "admin" },
    fields: [
      field({
        key: "ai.reasoning_provider",
        label: "추론용 제공사",
        kind: "provider",
        secret: null,
        value: "anthropic",
        env_var: "AI_REASONING_PROVIDER",
        choices: [
          { value: "openai", label: "OpenAI" },
          { value: "anthropic", label: "Anthropic" },
          { value: "google", label: "Google Gemini" },
        ],
      }),
      field({
        key: "ai.reasoning_model",
        label: "추론용 모델",
        kind: "model",
        secret: null,
        value: "claude-sonnet-5",
        env_var: "AI_REASONING_MODEL",
      }),
    ],
  };

  const model = (id: string, provider: string, recommended_for: ("generation" | "reasoning")[] = []) => ({
    id,
    display_name: id,
    provider,
    provider_name: provider,
    priced: true,
    source: "live" as const,
    compatible: true,
    incompatible_reason: null,
    recommended_for,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    scopes = ["settings:read", "settings:write"];
    api.systemSettings.mockResolvedValue(page(ai));
    api.aiModels.mockResolvedValue({
      tiers: [
        {
          key: "ai.reasoning_model",
          label: "추론용",
          purpose: "튜터 설명",
          model: "claude-sonnet-5",
          provider: "anthropic",
          provider_name: "Anthropic",
          supported: true,
          provider_enabled: true,
          key_configured: true,
          priced: true,
          rate: "입력 $2 · 출력 $10 (100만 토큰당)",
          listed: true,
          problem: null,
        },
      ],
      providers: [
        {
          id: "anthropic",
          name: "Anthropic",
          supported: true,
          enabled: true,
          key_configured: true,
          listing: "live",
          message: "",
        },
        {
          id: "openai",
          name: "OpenAI",
          supported: true,
          enabled: true,
          key_configured: true,
          listing: "live",
          message: "",
        },
      ],
      models: [
        model("claude-sonnet-5", "anthropic", ["reasoning"]),
        model("claude-opus-5-5", "anthropic", ["reasoning"]),
        model("gpt-4o-mini", "openai", ["generation"]),
        model("gpt-4.1", "openai", ["reasoning"]),
      ],
    });
  });

  it("switching the provider moves the model to that provider's pick and saves both", async () => {
    api.saveIntegration.mockResolvedValue({
      integration: ai,
      applied: {},
      message: "저장했습니다. 바로 적용되었습니다.",
    });
    renderPage("/settings?item=ai");
    const d = await screen.findByRole("form", { name: "AI 사용·모델 선택" });
    await within(d).findByRole("region", { name: "현재 사용 중인 모델" });
    await within(d).findByRole("radio", { name: /OpenAI/ });
    await userEvent.click(within(d).getByRole("radio", { name: /OpenAI/ }));
    expect(within(d).getByRole("combobox", { name: /^추론용 모델/ })).toHaveValue("gpt-4.1");
    await userEvent.click(saveButton(d));
    await waitFor(() =>
      expect(api.saveIntegration).toHaveBeenCalledWith("ai", {
        changes: [
          { key: "ai.reasoning_provider", action: "set", value: "openai" },
          { key: "ai.reasoning_model", action: "set", value: "gpt-4.1" },
        ],
      }),
    );
  });

  it("shows the configured model per purpose and saves a model picked from the list", async () => {
    api.saveIntegration.mockResolvedValue({
      integration: ai,
      applied: { "ai.reasoning_model": "live" },
      message: "저장했습니다. 바로 적용되었습니다.",
    });
    renderPage("/settings?item=ai");
    const d = await screen.findByRole("form", { name: "AI 사용·모델 선택" });
    const summary = await within(d).findByRole("region", { name: "현재 사용 중인 모델" });
    await within(summary).findByText("claude-sonnet-5");
    expect(summary).toHaveTextContent("이 계정의 모델 목록에서 확인됨");

    await userEvent.click(within(d).getByRole("combobox", { name: /^추론용 모델/ }));
    await userEvent.type(within(d).getByRole("combobox", { name: /^추론용 모델/ }), "opus{Enter}");
    expect(within(d).getByRole("combobox", { name: /^추론용 모델/ })).toHaveValue("claude-opus-5-5");
    await userEvent.click(saveButton(d));
    await waitFor(() =>
      expect(api.saveIntegration).toHaveBeenCalledWith("ai", {
        changes: [{ key: "ai.reasoning_model", action: "set", value: "claude-opus-5-5" }],
      }),
    );
    expect(api.aiModels).toHaveBeenCalled();
  });

  it("says so when refreshing the model list fails instead of silently keeping the old one", async () => {
    renderPage("/settings?item=ai");
    const d = await screen.findByRole("form", { name: "AI 사용·모델 선택" });
    const summary = await within(d).findByRole("region", { name: "현재 사용 중인 모델" });
    await within(summary).findByText("claude-sonnet-5");
    api.aiModels.mockRejectedValueOnce(
      new ApiError(503, "llm.provider_unavailable", "제공사 응답 없음", { problem: "제공사 응답 없음" }),
    );
    await userEvent.click(within(summary).getByRole("button", { name: /모델 목록 새로고침/ }));
    expect(
      await within(summary).findByText(
        "모델 정보를 불러오지 못했습니다: AI 제공사에 연결하지 못했어요: 제공사 응답 없음",
      ),
    ).toBeInTheDocument();
    expect(api.aiModels).toHaveBeenLastCalledWith(true);
  });
});

describe("SystemSettingsPage — unreadable secret", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scopes = ["settings:read", "settings:write"];
  });

  it("offers to fall back to .env for a saved secret that can no longer be decrypted", async () => {
    // `unreadable` is an admin-saved row the server cannot decrypt; `reset`
    // drops it, so the admin must be offered that way out.
    api.systemSettings.mockResolvedValue(
      page(sendgrid({ fields: [field({ source: "unreadable" }), sendgrid().fields[1]] })),
    );
    api.saveIntegration.mockResolvedValue({ integration: sendgrid(), applied: {}, message: "저장했습니다." });
    renderPage();
    const d = await detail();
    await userEvent.click(within(d).getByRole("button", { name: /\.env 값으로 되돌리기/ }));
    await userEvent.click(saveButton(d));
    await waitFor(() =>
      expect(api.saveIntegration).toHaveBeenCalledWith("sendgrid", {
        changes: [{ key: "sendgrid.api_key", action: "reset" }],
      }),
    );
  });
});

describe("toChanges", () => {
  it("puts secrets under `secret` and plain values under `value`", () => {
    const fields = sendgrid().fields;
    expect(
      toChanges(fields, {
        "sendgrid.api_key": { kind: "secret", value: "SG.x" },
        "sendgrid.from_name": { kind: "value", value: "한귤" },
      }),
    ).toEqual([
      { key: "sendgrid.api_key", action: "set", secret: "SG.x" },
      { key: "sendgrid.from_name", action: "set", value: "한귤" },
    ]);
  });
});

describe("payment provider cards", () => {
  const tossCard = (over: Partial<IntegrationSettings> = {}): IntegrationSettings => ({
    ...sendgrid(),
    id: "toss_card",
    group: "payments",
    name: "토스페이먼츠 카드 자동결제",
    description: "카드를 등록해 빌링키를 발급받고 매 주기 자동으로 결제합니다.",
    note: "연결 테스트는 조회만 하며 결제는 일어나지 않습니다.",
    fields: [
      field({
        key: "toss_payments.card_secret_key",
        label: "시크릿 키",
        env_var: "TOSS_CARD_SECRET_KEY",
        secret: { is_set: true, hint: "••••G5Rk" },
      }),
    ],
    ...over,
  });
  const paymentsPage = (integration: IntegrationSettings): SettingsPageData => ({
    ...page(),
    groups: [{ id: "payments", label: "결제", description: "", integrations: [integration] }],
  });
  const tossDetail = () => screen.findByRole("form", { name: "토스페이먼츠 카드 자동결제" });

  beforeEach(() => {
    vi.clearAllMocks();
    scopes = ["settings:read", "settings:write"];
  });

  it("saves a new secret key under `secret` and shows only the masked hint", async () => {
    api.systemSettings.mockResolvedValue(paymentsPage(tossCard()));
    api.saveIntegration.mockResolvedValue({
      integration: tossCard(),
      applied: { "toss_payments.card_secret_key": "live" },
      message: "저장했습니다. 바로 적용되었습니다.",
    });
    renderPage("/settings?item=toss_card");
    const d = await tossDetail();
    expect(within(d).getByText("••••G5Rk 저장됨")).toBeInTheDocument();
    expect(within(d).getByText("TOSS_CARD_SECRET_KEY")).toBeInTheDocument();
    await userEvent.type(within(d).getByLabelText(/^시크릿 키/), "live_sk_new");
    await userEvent.click(saveButton(d));
    await waitFor(() =>
      expect(api.saveIntegration).toHaveBeenCalledWith("toss_card", {
        changes: [{ key: "toss_payments.card_secret_key", action: "set", secret: "live_sk_new" }],
      }),
    );
    expect(await within(d).findByText(/바로 적용되었습니다/)).toBeInTheDocument();
  });

  it("warns that switching a payment method off refuses payments, not fakes them", async () => {
    api.systemSettings.mockResolvedValue(paymentsPage(tossCard()));
    renderPage("/settings?item=toss_card");
    const d = await tossDetail();
    await userEvent.click(within(d).getByRole("checkbox", { name: "토스페이먼츠 카드 자동결제 사용" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("갱신 결제도 실패합니다");
    expect(dialog).not.toHaveTextContent("모의 응답");
  });

  it("says an incomplete payment card is refused in production", async () => {
    api.systemSettings.mockResolvedValue(paymentsPage(tossCard({ status: "incomplete", status_label: "설정 필요" })));
    renderPage("/settings?item=toss_card");
    const d = await tossDetail();
    expect(within(d).getByText(/등록과 결제를 모두 거부합니다/)).toBeInTheDocument();
  });

  it("is read-only without settings:write (super admin only)", async () => {
    scopes = ["settings:read"];
    api.systemSettings.mockResolvedValue(paymentsPage(tossCard()));
    renderPage("/settings?item=toss_card");
    const d = await tossDetail();
    expect(within(d).getByText(/조회 전용입니다/)).toBeInTheDocument();
    expect(within(d).getByRole("checkbox", { name: "토스페이먼츠 카드 자동결제 사용" })).toBeDisabled();
    expect(within(d).queryByRole("button", { name: /연결 테스트/ })).toBeNull();
  });
});

describe("TTS engine card", () => {
  const ttsCard = (over: Partial<IntegrationSettings> = {}): IntegrationSettings => ({
    ...sendgrid(),
    id: "tts",
    group: "speech",
    name: "음성 합성 엔진",
    description: "한국어 예문과 강의 음성을 만드는 기본 엔진과 대체 규칙입니다.",
    kind: "settings",
    status: "settings",
    status_label: "",
    toggle: null,
    testable: false,
    facts: [
      { label: "ElevenLabs", value: "설정됨", tone: "ok" },
      { label: "Google 음성 합성", value: "설정됨", tone: "ok" },
      { label: "지금 음성을 만드는 엔진", value: "ElevenLabs (기본 엔진)", tone: "ok" },
      {
        label: "대체 엔진",
        value: "Google 음성 합성 — ElevenLabs이(가) 음성을 만들지 못하면 대신 만듭니다",
        tone: "ok",
      },
    ],
    fields: [
      field({
        key: "tts_provider",
        label: "기본 엔진",
        kind: "choice",
        required: false,
        secret: null,
        value: "auto",
        env_var: "TTS_PROVIDER",
        choices: [
          { value: "auto", label: "자동 (ElevenLabs 우선, 없으면 Google)" },
          { value: "elevenlabs", label: "ElevenLabs" },
          { value: "google_cloud", label: "Google 음성 합성" },
        ],
      }),
      field({
        key: "tts_fallback_enabled",
        label: "대체 엔진 사용",
        kind: "bool",
        required: false,
        secret: null,
        value: true,
        env_var: "TTS_FALLBACK_ENABLED",
      }),
    ],
    ...over,
  });
  const speechPage = (integration: IntegrationSettings): SettingsPageData => ({
    ...page(),
    groups: [{ id: "speech", label: "음성", description: "", integrations: [integration] }],
  });
  const ttsDetail = () => screen.findByRole("form", { name: "음성 합성 엔진" });

  beforeEach(() => {
    vi.clearAllMocks();
    scopes = ["settings:read", "settings:write"];
  });

  it("shows which engines are configured, which one runs and which one stands in", async () => {
    api.systemSettings.mockResolvedValue(speechPage(ttsCard()));
    renderPage("/settings?item=tts");
    const d = await ttsDetail();
    const summary = within(d).getByRole("region", { name: "현재 상태" });
    expect(within(summary).getByText("지금 음성을 만드는 엔진").nextSibling).toHaveTextContent(
      "ElevenLabs (기본 엔진)",
    );
    expect(within(summary).getByText("대체 엔진").nextSibling).toHaveTextContent(/^Google 음성 합성/);
    expect(within(d).getByRole("button", { name: "기본 엔진" })).toHaveTextContent(
      "자동 (ElevenLabs 우선, 없으면 Google)",
    );
  });

  it("flags a selection that cannot run", async () => {
    const card = ttsCard({
      facts: [
        { label: "Google 음성 합성", value: "미설정 (API 키 필요)", tone: "neutral" },
        {
          label: "지금 음성을 만드는 엔진",
          value: "ElevenLabs — 선택한 Google 음성 합성이(가) 설정되지 않아 대신 씁니다",
          tone: "warning",
        },
      ],
    });
    api.systemSettings.mockResolvedValue(speechPage(card));
    renderPage("/settings?item=tts");
    const d = await ttsDetail();
    expect(within(d).getByText(/설정되지 않아 대신 씁니다/)).toHaveClass("is-warning");
  });

  it("saves the primary engine and the fallback rule as separate settings", async () => {
    api.systemSettings.mockResolvedValue(speechPage(ttsCard()));
    api.saveIntegration.mockResolvedValue({
      integration: ttsCard(),
      applied: { tts_provider: "live", tts_fallback_enabled: "live" },
      message: "저장했습니다. 바로 적용되었습니다.",
    });
    renderPage("/settings?item=tts");
    const d = await ttsDetail();
    await userEvent.click(within(d).getByRole("button", { name: "기본 엔진" }));
    await userEvent.click(await screen.findByRole("option", { name: "Google 음성 합성" }));
    await userEvent.click(within(d).getByRole("checkbox", { name: "대체 엔진 사용" }));
    await userEvent.click(saveButton(d));
    await waitFor(() =>
      expect(api.saveIntegration).toHaveBeenCalledWith("tts", {
        changes: [
          { key: "tts_provider", action: "set", value: "google_cloud" },
          { key: "tts_fallback_enabled", action: "set", value: false },
        ],
      }),
    );
  });

  it("shows no summary on a card without one", async () => {
    api.systemSettings.mockResolvedValue(page());
    renderPage();
    const d = await detail();
    expect(within(d).queryByRole("region", { name: "현재 상태" })).toBeNull();
  });
});
