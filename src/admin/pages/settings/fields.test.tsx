import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { SettingField } from "../../api";
import { FieldRow } from "./fields";
import type { Edit } from "./model";

const FIELD = {
  key: "app.name",
  label: "이름",
  kind: "text",
  help: "도움말",
  env_var: "APP_NAME",
  value: "한결",
  source: "admin",
  required: false,
  restart_required: false,
  choices: [],
} as unknown as SettingField;

function row(props: { edit?: Edit; error?: string; disabled?: boolean }) {
  render(
    <FieldRow
      field={FIELD}
      edit={props.edit}
      error={props.error}
      disabled={props.disabled ?? false}
      restartPending={false}
      models={{ data: undefined, loading: false }}
      provider=""
      onProvider={vi.fn()}
      onEdit={vi.fn()}
    />,
  );
}

describe("FieldRow", () => {
  it("locks a queued reset's 취소 with the rest of the form while saving", () => {
    row({ edit: { kind: "reset" }, disabled: true });
    expect(screen.getByRole("button", { name: "취소" })).toBeDisabled();
  });

  it("describes the input with its error when there is one", () => {
    row({ error: "값이 올바르지 않습니다" });
    expect(screen.getByLabelText("이름")).toHaveAccessibleDescription("값이 올바르지 않습니다");
  });
});
