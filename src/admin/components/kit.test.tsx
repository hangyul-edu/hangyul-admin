import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Badge, ConfirmDialog, DataTable, Input, Modal, Pagination, SearchBox, Select, Textarea } from "./kit";
import { expectTextLimit } from "../../test/expectTextLimit";
import { statusLabel, statusTone } from "../lib/statusLabels";
import { formatMoney } from "../lib/format";
import type { Column } from "./kit";

interface Row {
  id: string;
  name: string;
  amount: number;
}

const columns: Column<Row>[] = [
  { key: "name", header: "이름", render: (r) => r.name, sortKey: "name" },
  { key: "amount", header: "금액", numeric: true, render: (r) => r.amount },
];

describe("DataTable", () => {
  it("renders rows and calls onRowClick", async () => {
    const onRowClick = vi.fn();
    render(
      <DataTable
        columns={columns}
        rows={[
          { id: "1", name: "가나다", amount: 10 },
          { id: "2", name: "라마바", amount: 20 },
        ]}
        rowKey={(r) => r.id}
        onRowClick={onRowClick}
      />,
    );
    expect(screen.getByText("가나다")).toBeInTheDocument();
    await userEvent.click(screen.getByText("라마바"));
    expect(onRowClick).toHaveBeenCalledWith(expect.objectContaining({ id: "2" }));
  });

  it("opens a clickable row from the keyboard, leaving Enter on its controls alone", async () => {
    const onRowClick = vi.fn();
    const withButton: Column<Row>[] = [
      ...columns,
      { key: "action", header: "작업", render: () => <button type="button">삭제</button> },
    ];
    render(
      <DataTable
        columns={withButton}
        rows={[{ id: "1", name: "가나다", amount: 10 }]}
        rowKey={(r) => r.id}
        onRowClick={onRowClick}
      />,
    );
    await userEvent.tab();
    expect(screen.getByRole("row", { name: /가나다/ })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(screen.getByRole("button", { name: "삭제" }), { key: "Enter" });
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it("leaves a table without onRowClick out of the tab order", () => {
    render(<DataTable columns={columns} rows={[{ id: "1", name: "가나다", amount: 10 }]} rowKey={(r) => r.id} />);
    expect(screen.getByRole("row", { name: /가나다/ })).not.toHaveAttribute("tabindex");
  });

  it("shows the empty state when there are no rows", () => {
    render(<DataTable columns={columns} rows={[]} rowKey={(r: Row) => r.id} empty="비어 있음" />);
    expect(screen.getByText("비어 있음")).toBeInTheDocument();
  });

  it("toggles sort direction through the header", async () => {
    const onSortChange = vi.fn();
    render(
      <DataTable
        columns={columns}
        rows={[]}
        rowKey={(r: Row) => r.id}
        sort="name"
        order="desc"
        onSortChange={onSortChange}
      />,
    );
    await userEvent.click(screen.getByText(/이름/));
    expect(onSortChange).toHaveBeenCalledWith("name", "asc");
  });
});

describe("Select", () => {
  const options = [
    <option key="a" value="a">
      가
    </option>,
    <option key="b" value="b">
      나
    </option>,
    <option key="c" value="c">
      다
    </option>,
  ];

  async function openSelect() {
    await userEvent.click(screen.getByRole("button", { name: "분류" }));
    return screen.getByRole("listbox");
  }

  it("closes only the menu on Escape, not the Modal around it", async () => {
    const onClose = vi.fn();
    render(
      <Modal open title="편집" onClose={onClose}>
        <Select value="a" aria-label="분류">
          {options}
        </Select>
      </Modal>,
    );
    await openSelect();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("returns focus to the field on Tab, so Tab goes on from there", async () => {
    render(
      <>
        <Select value="a" aria-label="분류">
          {options}
        </Select>
        <button type="button">다음 칸</button>
      </>,
    );
    await openSelect();
    await userEvent.tab();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다음 칸" })).toHaveFocus();
  });

  it("names the active option for assistive tech as the arrow keys move", async () => {
    render(
      <Select value="a" aria-label="분류">
        {options}
      </Select>,
    );
    const menu = await openSelect();
    const activeOption = () => document.getElementById(menu.getAttribute("aria-activedescendant") ?? "");
    expect(activeOption()).toHaveTextContent("가");
    await userEvent.keyboard("{ArrowDown}");
    expect(activeOption()).toHaveTextContent("나");
  });

  it("keeps the option the keyboard reached scrolled into view", async () => {
    const scrolled = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled(this.textContent);
    };
    try {
      render(
        <Select value="a" aria-label="분류">
          {options}
        </Select>,
      );
      await openSelect();
      await userEvent.keyboard("{End}");
      expect(scrolled).toHaveBeenLastCalledWith("다");
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });
});

describe("Pagination", () => {
  it("renders range text and disables edges correctly", async () => {
    const onPageChange = vi.fn();
    render(<Pagination page={1} pageSize={25} total={60} onPageChange={onPageChange} />);
    expect(screen.getByText(/60건 중 1–25/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "이전" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });
});

describe("Pagination past the last page", () => {
  it("moves to the last page instead of an impossible range", () => {
    const onPageChange = vi.fn();
    render(<Pagination page={5} pageSize={25} total={30} onPageChange={onPageChange} />);
    expect(onPageChange).toHaveBeenCalledWith(2);
    expect(screen.queryByText(/101–30/)).not.toBeInTheDocument();
  });

  it("leaves an empty result alone", () => {
    const onPageChange = vi.fn();
    render(<Pagination page={3} pageSize={25} total={0} onPageChange={onPageChange} />);
    expect(onPageChange).not.toHaveBeenCalled();
  });
});

describe("ConfirmDialog", () => {
  it("fires confirm and cancel callbacks", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        title="삭제 확인"
        message="정말 삭제할까요?"
        danger
        confirmLabel="삭제"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByText("정말 삭제할까요?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "삭제" }));
    expect(onConfirm).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe("helpers", () => {
  it("maps platform statuses to tones", () => {
    expect(statusTone("active")).toBe("success");
    expect(statusTone("trial")).toBe("success");
    expect(statusTone("suspended")).toBe("danger");
    expect(statusTone("processing")).toBe("warning");
    expect(statusTone("void")).toBe("neutral");
  });

  it("formats KRW without minor units and USD with them", () => {
    expect(formatMoney(12900, "KRW")).toContain("12,900");
    expect(formatMoney(999, "USD")).toContain("9.99");
  });

  it("renders badges with the tone class", () => {
    render(<Badge tone="danger">정지</Badge>);
    expect(screen.getByText("정지").className).toContain("hgadm-badge--danger");
  });
});

describe("SearchBox", () => {
  it("searches after the debounce", () => {
    vi.useFakeTimers();
    try {
      const onSearch = vi.fn();
      render(<SearchBox value="" onSearch={onSearch} />);
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "kim" } });
      vi.advanceTimersByTime(400);
      expect(onSearch).toHaveBeenCalledWith("kim");
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a pending search when it unmounts", () => {
    // The list pages write the search into the URL. Firing after the page
    // was left (e.g. a row was clicked mid-typing) would navigate the admin
    // back from the detail page to the list.
    vi.useFakeTimers();
    try {
      const onSearch = vi.fn();
      const { unmount } = render(<SearchBox value="" onSearch={onSearch} />);
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "kim" } });
      unmount();
      vi.advanceTimersByTime(400);
      expect(onSearch).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("text limit", () => {
  function Limited({ multiline }: { multiline?: boolean }) {
    const [value, setValue] = useState("");
    return multiline ? (
      <Textarea aria-label="memo" value={value} limit={20} onChange={(e) => setValue(e.target.value)} />
    ) : (
      <Input aria-label="memo" value={value} limit={20} onChange={(e) => setValue(e.target.value)} />
    );
  }

  it.each([false, true])("keeps a paste whole and flags it over the limit (textarea: %s)", async (multiline) => {
    render(<Limited multiline={multiline} />);
    await expectTextLimit(screen.getByLabelText("memo"), 20);
    expect(screen.getByText("20 / 20")).toBeInTheDocument();
  });

  it("refuses to search for a query over the limit, and keeps it in the box", async () => {
    const onSearch = vi.fn();
    render(<SearchBox value="" onSearch={onSearch} limit={20} />);
    const box = screen.getByRole("textbox");
    await expectTextLimit(box, 20);
    // Only the last, valid value reached the server.
    await vi.waitFor(() => expect(onSearch).toHaveBeenCalled());
    expect(onSearch.mock.calls.every(([q]) => [...(q as string)].length <= 20)).toBe(true);
    expect(onSearch).toHaveBeenLastCalledWith("가".repeat(20));
  });

  it("sends nothing for a query over the limit, typed out or on Enter", async () => {
    const onSearch = vi.fn();
    const user = userEvent.setup();
    render(<SearchBox value="" onSearch={onSearch} limit={20} />);
    const box = screen.getByRole("textbox");
    await user.click(box);
    await user.paste("가".repeat(21));
    await user.keyboard("{Enter}");
    await new Promise((r) => setTimeout(r, 450)); // past the debounce
    expect(onSearch).not.toHaveBeenCalled();
    expect(box).toHaveValue("가".repeat(21));
  });
});

describe("statusLabel", () => {
  it("renders backend enums as Korean, not raw values", () => {
    expect(statusLabel("grace_period")).toBe("유예 기간");
    expect(statusLabel("trial_ending")).toBe("체험 종료 임박");
    expect(statusLabel("ready")).toBe("재생 가능");
  });

  it("keeps states that mean different things distinct", () => {
    // `open` is an issued invoice not yet paid; `void` is one nobody will
    // collect. Collapsing them would hide which invoices actually need chasing.
    expect(statusLabel("open")).not.toBe(statusLabel("void"));
    // A payment succeeding is not the same as the invoice being settled.
    expect(statusLabel("succeeded")).not.toBe(statusLabel("paid"));
    // Every label is distinct, so no two states read the same on screen.
    const labels = [
      "trial",
      "trial_ending",
      "active",
      "payment_pending",
      "payment_failed",
      "grace_period",
      "suspended",
      "cancelled",
      "expired",
    ].map(statusLabel);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("labels every coupon code status the API returns", () => {
    // CouponStatus = unused | redeemed | revoked. The coupon table printed the
    // first two raw while its own filter offered them in Korean.
    for (const status of ["unused", "redeemed", "revoked"]) {
      expect(statusLabel(status)).not.toBe(status);
    }
    expect(statusLabel("unused")).not.toBe(statusLabel("redeemed"));
  });

  it("falls through to the raw value for a status it does not know", () => {
    // A state added on the server should still show, not vanish.
    expect(statusLabel("some_new_state")).toBe("some_new_state");
    expect(statusLabel(null)).toBe("—");
  });
});

describe("Modal stacking", () => {
  function Stack({ onOuterClose }: { onOuterClose: () => void }) {
    // The confirm opens from inside the open dialog, as in the app.
    const [inner, setInner] = useState(false);
    return (
      <Modal open title="바깥" onClose={onOuterClose}>
        <button onClick={() => setInner(true)}>삭제</button>
        <ConfirmDialog open={inner} title="안쪽" message="확인" onConfirm={() => {}} onCancel={() => setInner(false)} />
      </Modal>
    );
  }

  it("Escape closes only the top dialog, and the page stays locked under the outer one", () => {
    const onOuterClose = vi.fn();
    const { unmount } = render(<Stack onOuterClose={onOuterClose} />);
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    expect(screen.getByText("안쪽")).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("안쪽")).not.toBeInTheDocument();
    expect(onOuterClose).not.toHaveBeenCalled();
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOuterClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(document.body.style.overflow).toBe("");
  });

  it("moves focus into the dialog, keeps Tab inside it, and hands focus back on close", async () => {
    function Opener() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>열기</button>
          <button>뒤쪽</button>
          <Modal open={open} title="대화상자" onClose={() => setOpen(false)}>
            <button>첫째</button>
            <button>둘째</button>
          </Modal>
        </>
      );
    }
    render(<Opener />);
    const opener = screen.getByRole("button", { name: "열기" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "대화상자" });
    expect(dialog).toHaveFocus();

    // From the dialog box itself, Tab enters at its first control (the ✕).
    const close = screen.getByRole("button", { name: "닫기" });
    const last = screen.getByRole("button", { name: "둘째" });
    fireEvent.keyDown(document, { key: "Tab" });
    expect(close).toHaveFocus();
    // Off either end, it wraps rather than escaping to the page behind.
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(close).toHaveFocus();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
