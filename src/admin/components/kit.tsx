// Admin design-system primitives. Every visual atom the portal uses is
// defined here against the classes in src/admin/styles/admin.css.
import {
  Children,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import type {
  ButtonHTMLAttributes,
  CSSProperties,
  InputHTMLAttributes,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  TextareaHTMLAttributes,
} from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  ImageOff,
  Inbox,
  Search as SearchIcon,
  X,
} from "lucide-react";
import { formatDateTimeParts } from "../lib/format";
import { overLimit, overLimitMessage, sentText, textLength } from "../lib/textLimit";
import { useLatest } from "../hooks/useLatest";

/* ---------- Button ---------- */

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "danger-soft" | "ghost";
  size?: "sm" | "md" | "lg";
  block?: boolean;
  loading?: boolean;
}

export function Button({
  variant = "secondary",
  size = "md",
  block,
  loading,
  disabled,
  children,
  className = "",
  ...rest
}: ButtonProps) {
  return (
    <button
      className={[
        "hgadm-btn",
        `hgadm-btn--${variant}`,
        size !== "md" ? `hgadm-btn--${size}` : "",
        block ? "hgadm-btn--block" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <span className="hgadm-btn__spinner" aria-hidden />}
      {children}
    </button>
  );
}

/* ---------- Badge ---------- */

export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info" | "brand";

/**
 * A timestamp shown as two unbreakable lines: the date, then the time to the
 * second.
 *
 * Used wherever an operator scans a column of times looking for *when* — the
 * audit history and the dashboard's recent-activity cards. One component so
 * the two cannot drift; `<time dateTime>` so the machine-readable instant
 * travels with the rendered one, which is the part a display format must not
 * change.
 */
export function Timestamp({ at }: { at: string | null | undefined }) {
  const parts = formatDateTimeParts(at);
  if (!parts) return <span className="hgadm-muted">—</span>;
  return (
    <time className="hgadm-timestamp" dateTime={at ?? undefined}>
      <span className="hgadm-timestamp__date">{parts.date}</span>
      <span className="hgadm-timestamp__time">{parts.time}</span>
    </time>
  );
}

export function Badge({ tone = "neutral", dot, children }: { tone?: BadgeTone; dot?: boolean; children: ReactNode }) {
  return (
    <span className={`hgadm-badge hgadm-badge--${tone}`}>
      {dot && <span className="hgadm-badge__dot" aria-hidden />}
      {children}
    </span>
  );
}

/* ---------- Form fields ---------- */

export function Field({
  label,
  required,
  hint,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <label className="hgadm-field">
      <span className="hgadm-field__label">
        {label}
        {required && <span className="req">*</span>}
      </span>
      {children}
      {error ? (
        // An alert, so a screen reader announces the error (a failed sign-in,
        // a rejected value) — it appears without focus moving to it.
        <span className="hgadm-field__error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="hgadm-field__hint">{hint}</span>
      ) : null}
    </label>
  );
}

/**
 * A limit on a text field, in code points as the API counts them (see
 * lib/textLimit). Never a `maxLength`: the field keeps all of a paste and this
 * shows the count, and an error once it is over, so the admin can trim it. The
 * form must also block saving while the field is over (`overLimit`).
 */
type LimitProp = {
  /** The API's `max_length` for this field, in code points. */
  limit?: number;
  /** Show the count only once the field is over (search boxes, toolbars). */
  quietLimit?: boolean;
  /** The form sends this field trimmed, so count it trimmed (see lib/textLimit). */
  limitTrimmed?: boolean;
};

/**
 * The count under a limited field, and the error once it is over.
 *
 * It sits inside `Field`'s <label>, so it is `aria-hidden` to keep it out of
 * the field's name; the field reaches it through `aria-describedby` instead,
 * which reads hidden text, together with `aria-invalid` once it is over.
 */
function LimitNote({
  id,
  value,
  limit,
  quiet,
  trimmed,
}: {
  id: string;
  value: unknown;
  limit: number;
  quiet?: boolean;
  trimmed?: boolean;
}) {
  const length = textLength(sentText(typeof value === "string" ? value : "", { trimmed }));
  const over = length > limit;
  if (quiet && !over) return null;
  return (
    <span id={id} className={`hgadm-limit ${over ? "is-over" : ""}`} aria-hidden="true">
      {over && <span className="hgadm-field__error">{overLimitMessage(length, limit)}</span>}
      <span className="hgadm-limit__count">
        {length.toLocaleString("ko-KR")} / {limit.toLocaleString("ko-KR")}
      </span>
    </span>
  );
}

/** `aria-*` that ties a limited field to its note. */
function limitAria(
  noteId: string,
  limit: number | undefined,
  quiet: boolean | undefined,
  props: { value?: unknown; "aria-invalid"?: unknown; "aria-describedby"?: string },
  trimmed?: boolean,
) {
  if (limit === undefined) return {};
  const over = overLimit(typeof props.value === "string" ? props.value : "", limit, { trimmed });
  if (!over && quiet) return {};
  return {
    "aria-invalid": over ? true : (props["aria-invalid"] as boolean | undefined),
    "aria-describedby": [props["aria-describedby"], noteId].filter(Boolean).join(" "),
  };
}

export function Input({
  limit,
  quietLimit,
  limitTrimmed,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & LimitProp) {
  const noteId = useId();
  const input = (
    <input
      {...props}
      {...limitAria(noteId, limit, quietLimit, props, limitTrimmed)}
      className={`hgadm-input ${props.className ?? ""}`}
    />
  );
  if (limit === undefined) return input;
  return (
    <>
      {input}
      <LimitNote id={noteId} value={props.value} limit={limit} quiet={quietLimit} trimmed={limitTrimmed} />
    </>
  );
}

/**
 * Custom single-select dropdown. Drop-in replacement for a native <select>:
 * accepts the same `value` / `onChange(e => e.target.value)` / <option> children
 * API, but renders its own listbox (portalled to <body>) that always opens
 * directly BELOW the field — flipping above only when there isn't room — instead
 * of the native macOS overlay that covers the control. Keyboard + a11y complete.
 */
interface SelectOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

interface SelectProps {
  value?: string | number;
  onChange?: (e: { target: { value: string } }) => void;
  children?: ReactNode;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  id?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
}

export function Select({
  value,
  onChange,
  children,
  disabled,
  className = "",
  style,
  id,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
}: SelectProps) {
  const options = useMemo<SelectOption[]>(() => {
    const out: SelectOption[] = [];
    Children.forEach(children, (child) => {
      if (!isValidElement(child) || child.type !== "option") return;
      const p = child.props as { value?: string | number; children?: ReactNode; disabled?: boolean };
      out.push({ value: String(p.value ?? ""), label: p.children, disabled: p.disabled });
    });
    return out;
  }, [children]);

  const current = String(value ?? "");
  const selectedIndex = options.findIndex((o) => o.value === current);
  const selectedLabel = selectedIndex >= 0 ? options[selectedIndex].label : "";

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const optionIdPrefix = useId();
  const [pos, setPos] = useState<{
    left: number;
    width: number;
    maxHeight: number;
    top?: number;
    bottom?: number;
  } | null>(null);

  const place = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const gap = 4;
    const spaceBelow = window.innerHeight - r.bottom - 8;
    const spaceAbove = r.top - 8;
    const desired = Math.min(288, options.length * 37 + 8);
    const openUp = spaceBelow < Math.min(desired, 200) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(desired, openUp ? spaceAbove : spaceBelow));
    setPos(
      openUp
        ? { left: r.left, bottom: window.innerHeight - r.top + gap, width: r.width, maxHeight }
        : { left: r.left, top: r.bottom + gap, width: r.width, maxHeight },
    );
  }, [options.length]);

  const openMenu = useCallback(() => {
    if (disabled) return;
    setActive(selectedIndex >= 0 ? selectedIndex : 0);
    place();
    setOpen(true);
  }, [disabled, place, selectedIndex]);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  const choose = useCallback(
    (index: number) => {
      const opt = options[index];
      if (!opt || opt.disabled) return;
      if (opt.value !== current) onChange?.({ target: { value: opt.value } });
      close();
    },
    [options, current, onChange, close],
  );

  // Keep the menu glued to the trigger while scrolling/resizing; close on an
  // outside pointer press. The menu's own scroll is ignored via the ref check.
  useLayoutEffect(() => {
    if (!open) return;
    place();
    menuRef.current?.focus();
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      place();
    };
    const onResize = () => place();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      close(false);
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, place, close]);

  // A long list scrolls: the option the arrow keys reached stays in view.
  useEffect(() => {
    if (open) menuRef.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  const step = useCallback(
    (dir: 1 | -1) => {
      setActive((prev) => {
        let next = prev;
        for (let i = 0; i < options.length; i++) {
          next = (next + dir + options.length) % options.length;
          if (!options[next]?.disabled) break;
        }
        return next;
      });
    },
    [options],
  );

  function onTriggerKey(e: ReactKeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openMenu();
    }
  }

  function onMenuKey(e: ReactKeyboardEvent) {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        step(1);
        break;
      case "ArrowUp":
        e.preventDefault();
        step(-1);
        break;
      case "Home":
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        e.preventDefault();
        setActive(options.length - 1);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        choose(active);
        break;
      case "Escape":
        // Only the menu: an open Modal also listens on the document.
        e.preventDefault();
        e.stopPropagation();
        close();
        break;
      case "Tab":
        // Back on the trigger first, so Tab moves on from the field instead of
        // from the top of the page when the focused menu goes away.
        close();
        break;
    }
  }

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        id={id}
        className={`hgadm-select hgadm-select-trigger ${className}`}
        style={style}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={onTriggerKey}
      >
        <span className="hgadm-select-trigger__label">
          <span className="hgadm-select-trigger__value">{selectedLabel}</span>
          {/* Invisible copies of every text option share the value's grid cell,
              so a filter that sizes to its content is as wide as its longest
              option and does not jump as the choice changes. The text lives
              in a pseudo-element: never announced, never matched as page text. */}
          {options.map((o, i) =>
            typeof o.label === "string" ? (
              <span key={i} className="hgadm-select-trigger__sizer" data-label={o.label} aria-hidden />
            ) : null,
          )}
        </span>
        <ChevronDown size={16} strokeWidth={2} className="hgadm-select-trigger__caret" aria-hidden />
      </button>
      {open &&
        pos &&
        createPortal(
          <ul
            ref={menuRef}
            className="hgadm-dropdown-menu"
            role="listbox"
            tabIndex={-1}
            aria-activedescendant={`${optionIdPrefix}-${active}`}
            style={{
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxHeight,
              ...(pos.top !== undefined ? { top: pos.top } : { bottom: pos.bottom }),
            }}
            onKeyDown={onMenuKey}
          >
            {options.map((opt, i) => {
              const isSelected = opt.value === current;
              return (
                <li
                  key={`${opt.value}-${i}`}
                  id={`${optionIdPrefix}-${i}`}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={opt.disabled || undefined}
                  className={`hgadm-dropdown-option ${i === active ? "active" : ""}`}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(i)}
                >
                  <span className="hgadm-dropdown-option__label">{opt.label}</span>
                  {isSelected && (
                    <Check size={15} strokeWidth={2.5} className="hgadm-dropdown-option__check" aria-hidden />
                  )}
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </>
  );
}

export function Textarea({
  limit,
  quietLimit,
  limitTrimmed,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & LimitProp) {
  const noteId = useId();
  const textarea = (
    <textarea
      {...props}
      {...limitAria(noteId, limit, quietLimit, props, limitTrimmed)}
      className={`hgadm-textarea ${props.className ?? ""}`}
    />
  );
  if (limit === undefined) return textarea;
  return (
    <>
      {textarea}
      <LimitNote id={noteId} value={props.value} limit={limit} quiet={quietLimit} trimmed={limitTrimmed} />
    </>
  );
}

export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <span className="hgadm-switch" title={label}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="hgadm-switch__track" aria-hidden />
    </span>
  );
}

/* ---------- States ---------- */

function Spinner() {
  return <span className="hgadm-spinner" role="status" aria-label="로딩 중" />;
}

export function LoadingState({ label = "불러오는 중…" }: { label?: string }) {
  return (
    <div className="hgadm-state">
      <Spinner />
      <div className="hgadm-state__desc">{label}</div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  desc,
  action,
}: {
  icon?: ReactNode;
  title: string;
  desc?: string;
  action?: ReactNode;
}) {
  return (
    <div className="hgadm-state">
      <div className="hgadm-state__icon" aria-hidden>
        {icon ?? <Inbox size={28} strokeWidth={1.75} />}
      </div>
      <div className="hgadm-state__title">{title}</div>
      {desc && <div className="hgadm-state__desc">{desc}</div>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="hgadm-state">
      <div className="hgadm-state__icon" aria-hidden>
        <AlertTriangle size={28} strokeWidth={1.75} />
      </div>
      <div className="hgadm-state__title">문제가 발생했어요</div>
      <div className="hgadm-state__desc">{message}</div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          다시 시도
        </Button>
      )}
    </div>
  );
}

/* ---------- Modal & confirm ---------- */

// Open modals, innermost last. A confirm opened over a dialog is on top: only
// it answers Escape, and the page stays locked until the last one closes.
const openModals: symbol[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keep Tab and Shift+Tab cycling inside the open dialog (aria-modal promises it). */
function trapTab(e: KeyboardEvent, dialog: HTMLElement) {
  const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (items.length === 0) {
    e.preventDefault();
    dialog.focus();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  const inside = active instanceof Node && dialog.contains(active) && active !== dialog;
  if (e.shiftKey && (!inside || active === first)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (!inside || active === last)) {
    e.preventDefault();
    first.focus();
  }
}

export function Modal({
  open,
  title,
  onClose,
  size,
  children,
  footer,
  hideHeader,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  size?: "sm" | "md" | "lg" | "xl";
  children: ReactNode;
  footer?: ReactNode;
  /** Suppress the default title/close header (caller renders its own). */
  hideHeader?: boolean;
}) {
  // The latest onClose, read at key time: depending on it would re-run the
  // effect on every render and reorder the stack.
  const onCloseRef = useLatest(onClose);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const id = Symbol("modal");
    openModals.push(id);
    // Focus moves into the dialog (unless a field in it already took it) and
    // goes back to whatever opened it on close, so a keyboard user is neither
    // left behind the backdrop nor dropped at the top of the page afterwards.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus();
    const onKey = (e: KeyboardEvent) => {
      if (openModals[openModals.length - 1] !== id) return;
      if (e.key === "Escape") onCloseRef.current();
      else if (e.key === "Tab" && dialog) trapTab(e, dialog);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      openModals.splice(openModals.indexOf(id), 1);
      if (openModals.length === 0) document.body.style.overflow = "";
      if (opener?.isConnected) opener.focus();
    };
    // onCloseRef is the same ref on every render.
  }, [open, onCloseRef]);

  if (!open) return null;
  return (
    <div
      className="hgadm-modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={`hgadm-modal ${size ? `hgadm-modal--${size}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        {!hideHeader && (
          <div className="hgadm-modal__head">
            <div className="hgadm-modal__title">{title}</div>
            <button className="hgadm-modal__close" onClick={onClose} aria-label="닫기">
              <X size={18} strokeWidth={2} />
            </button>
          </div>
        )}
        <div className="hgadm-modal__body">{children}</div>
        {footer && <div className="hgadm-modal__foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "확인",
  cancelLabel = "취소",
  danger,
  icon,
  loading,
  confirmDisabled,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  /** The way out that changes nothing; "취소" unless staying has a better name. */
  cancelLabel?: string;
  danger?: boolean;
  /** Contextual glyph shown in the badge; defaults to a heads-up icon. */
  icon?: ReactNode;
  loading?: boolean;
  /** Keep the confirm button off, e.g. until what it acts on is known. */
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={loading ? () => {} : onCancel}
      size="sm"
      hideHeader
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={loading} block>
            {cancelLabel}
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            onClick={onConfirm}
            loading={loading}
            disabled={confirmDisabled}
            block
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="hgadm-confirm">
        <div className={`hgadm-confirm__icon ${danger ? "hgadm-confirm__icon--danger" : ""}`} aria-hidden>
          {icon ?? (danger ? <AlertTriangle size={24} strokeWidth={2} /> : <AlertCircle size={24} strokeWidth={2} />)}
        </div>
        <div className="hgadm-confirm__title">{title}</div>
        <div className="hgadm-confirm__text">{message}</div>
      </div>
    </Modal>
  );
}

/* ---------- Data table ---------- */

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Right-align numeric columns. */
  numeric?: boolean;
  /** Set to enable click-to-sort with this backend sort key. */
  sortKey?: string;
  width?: string | number;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  sort,
  order,
  onSortChange,
  empty,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  sort?: string;
  order?: "asc" | "desc";
  onSortChange?: (sort: string, order: "asc" | "desc") => void;
  empty?: ReactNode;
}) {
  return (
    <div className="hgadm-table-wrap">
      <table className="hgadm-table">
        <thead>
          <tr>
            {columns.map((col) => {
              const sortable = Boolean(col.sortKey && onSortChange);
              const isActive = sortable && sort === col.sortKey;
              return (
                <th
                  key={col.key}
                  style={col.width ? { width: col.width } : undefined}
                  className={[col.numeric ? "num" : "", sortable ? "sortable" : ""].filter(Boolean).join(" ")}
                  aria-sort={isActive ? (order === "asc" ? "ascending" : "descending") : undefined}
                >
                  {sortable ? (
                    <button
                      type="button"
                      className="hgadm-table__sort"
                      onClick={() => onSortChange!(col.sortKey!, isActive && order === "desc" ? "asc" : "desc")}
                    >
                      {col.header}
                      {isActive ? (order === "asc" ? " ▲" : " ▼") : ""}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>
                <div className="hgadm-table__empty">
                  {typeof empty === "string" || empty === undefined ? (
                    <>
                      <span className="hgadm-table__empty-icon" aria-hidden>
                        <Inbox size={22} strokeWidth={1.75} />
                      </span>
                      {empty || "표시할 항목이 없습니다."}
                    </>
                  ) : (
                    empty
                  )}
                </div>
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr
                key={rowKey(row)}
                className={onRowClick ? "clickable" : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={
                  onRowClick
                    ? (e) => {
                        // The row's own focus only: Enter on a control inside it is that control's.
                        if (e.key === "Enter" && e.target === e.currentTarget) onRowClick(row);
                      }
                    : undefined
                }
              >
                {columns.map((col) => (
                  <td key={col.key} className={col.numeric ? "num" : undefined}>
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- Pagination ---------- */

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  // A page past the last (an old link, a bookmark, rows that went away since)
  // moves to the last page rather than showing "30건 중 101–30" over an empty
  // table that says nothing matched.
  const pastTheEnd = total > 0 && page > pages;
  const latestOnPageChange = useLatest(onPageChange);
  useEffect(() => {
    if (pastTheEnd) latestOnPageChange.current(pages);
  }, [pastTheEnd, pages, latestOnPageChange]);
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  if (pastTheEnd) return <div className="hgadm-pagination">{`${total.toLocaleString()}건`}</div>;
  return (
    <div className="hgadm-pagination">
      <span>
        {total === 0
          ? "0건"
          : pages === 1
            ? `${total.toLocaleString()}건`
            : `${total.toLocaleString()}건 중 ${from.toLocaleString()}–${to.toLocaleString()}`}
      </span>
      {pages > 1 && (
        <div className="hgadm-pagination__pages">
          <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => onPageChange(1)} aria-label="첫 페이지">
            <ChevronsLeft size={15} strokeWidth={2} aria-hidden />
          </Button>
          <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
            이전
          </Button>
          <span className="hgadm-pagination__current">
            {page} / {pages}
          </span>
          <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>
            다음
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={page >= pages}
            onClick={() => onPageChange(pages)}
            aria-label="마지막 페이지"
          >
            <ChevronsRight size={15} strokeWidth={2} aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}

/* ---------- Thumbnail ---------- */

/**
 * A content image (course cover, lecture thumbnail, banner) at a fixed size.
 * A missing or unreachable image shows a calm placeholder instead of the
 * browser's broken-image glyph, so a list with one bad URL still reads cleanly.
 */
export function Thumb({
  src,
  alt = "",
  className = "hgadm-thumb",
  imgStyle,
}: {
  src: string | null | undefined;
  alt?: string;
  /** The frame's class, which sets its size (`hgadm-thumb` or `hgadm-crop-thumb`). */
  className?: string;
  /** For a cropped preview: how the image sits inside the frame. */
  imgStyle?: CSSProperties;
}) {
  // The address that failed to load: a new `src` gets its own try.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;
  return (
    <span className={`${className} hgadm-thumb-frame`}>
      {showImage ? (
        <img src={src!} alt={alt} loading="lazy" style={imgStyle} onError={() => setFailedSrc(src!)} />
      ) : (
        <span
          className="hgadm-thumb-frame__missing"
          role="img"
          aria-label={src ? "이미지를 불러오지 못함" : "이미지 없음"}
        >
          <ImageOff size={18} strokeWidth={1.75} aria-hidden />
        </span>
      )}
    </span>
  );
}

/* ---------- Search box (debounced) ---------- */

export function SearchBox({
  value,
  onSearch,
  placeholder = "검색…",
  limit,
  trimmed = false,
}: {
  value: string;
  onSearch: (q: string) => void;
  placeholder?: string;
  /**
   * The server's cap on the query, in code points. A longer query is kept in
   * the box with an error and never sent (it would be a 422).
   */
  limit?: number;
  /**
   * Search for the text with surrounding whitespace removed, and count it that
   * way against `limit` — for codes pasted with a stray space or newline.
   */
  trimmed?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const noteId = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A new value from outside (the URL, a reset) replaces what is typed.
  const [seenValue, setSeenValue] = useState(value);
  if (seenValue !== value) {
    setSeenValue(value);
    // Our own trimmed search coming back keeps what the admin typed.
    if (!(trimmed && draft.trim() === value)) setDraft(value);
  }
  const sent = (text: string) => (trimmed ? text.trim() : text);
  // A search still pending when the box unmounts must not fire: the list
  // pages route it into the URL, so it would navigate an admin who had just
  // opened a row's detail page straight back to the list.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <span className="hgadm-search">
      <span className="hgadm-search__icon" aria-hidden>
        <SearchIcon size={16} strokeWidth={1.75} />
      </span>
      <input
        value={draft}
        placeholder={placeholder}
        {...limitAria(noteId, limit, true, { value: draft }, trimmed)}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          if (timer.current) clearTimeout(timer.current);
          if (limit !== undefined && overLimit(next, limit, { trimmed })) return;
          timer.current = setTimeout(() => onSearch(sent(next)), 350);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            if (timer.current) clearTimeout(timer.current);
            if (limit !== undefined && overLimit(draft, limit, { trimmed })) return;
            onSearch(sent(draft));
          }
        }}
      />
      {limit !== undefined && <LimitNote id={noteId} value={draft} limit={limit} quiet trimmed={trimmed} />}
    </span>
  );
}

/* ---------- Stat tile ---------- */

export function Stat({
  label,
  value,
  sub,
  subTone,
  to,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  subTone?: "up" | "down";
  /** The page behind the number. Only a linked tile lifts on hover. */
  to?: string;
}) {
  const body = (
    <>
      <div className="hgadm-stat__label">{label}</div>
      <div className="hgadm-stat__value">{value}</div>
      {sub && <div className={`hgadm-stat__sub ${subTone ? `hgadm-stat__sub--${subTone}` : ""}`}>{sub}</div>}
    </>
  );
  return to ? (
    <Link to={to} className="hgadm-stat hgadm-stat--link">
      {body}
    </Link>
  ) : (
    <div className="hgadm-stat">{body}</div>
  );
}

/* ---------- Card ---------- */

/**
 * A titled panel: the head (title, and anything on its right) over the
 * content. `flush` puts the content edge to edge — for a table, which brings
 * its own padding — instead of inside the padded body.
 */
export function Card({
  title,
  aside,
  flush = false,
  className = "",
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`hgadm-card ${className}`.trim()}>
      <div className="hgadm-card__head">
        <div className="hgadm-card__title">{title}</div>
        {aside}
      </div>
      {flush ? children : <div className="hgadm-card__body">{children}</div>}
    </div>
  );
}

/* ---------- Description list ---------- */

export function Dl({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="hgadm-dl">
      {items.map(([label, value], i) => (
        <FragmentRow key={i} label={label} value={value} />
      ))}
    </dl>
  );
}

function FragmentRow({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value ?? "—"}</dd>
    </>
  );
}
