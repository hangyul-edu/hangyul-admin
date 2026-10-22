import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import {
  Bell,
  BookOpen,
  Bot,
  CalendarRange,
  ChevronDown,
  GraduationCap,
  LineChart,
  ListChecks,
  Clapperboard,
  Clock,
  ListRestart,
  CreditCard,
  HelpCircle,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  MessagesSquare,
  PackagePlus,
  PenLine,
  Receipt,
  Repeat,
  Scale,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Ticket,
  Trophy,
  UserRound,
  UserRoundX,
  Users as UsersIcon,
  type LucideIcon,
} from "lucide-react";
import { useAdminAuth } from "../auth";
import { ADMIN_TIER_LABEL } from "../lib/adminTiers";
import { loadFoldedNavGroups, loadSidebarCollapsed, saveFoldedNavGroups, saveSidebarCollapsed } from "../lib/storage";
import { Button, ConfirmDialog } from "./kit";

interface NavItem {
  to: string;
  icon: LucideIcon;
  label: string;
  /** Any of these scopes shows the item. */
  scopes: string[];
  /**
   * Further pages this one item stands for (shown as tabs on each of them).
   * The item stays lit on them, shows for anyone who can open one, and links
   * to the first page the admin can open.
   */
  also?: { to: string; scope: string }[];
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

/**
 * Which nav item the current URL belongs to: the most specific one that matches.
 *
 * `/leagues` and `/leagues/unassigned` are both menu items, and the second
 * lives under the first. Plain prefix matching — what `NavLink` does without
 * `end` — lit both of them on the unassigned page. `end` everywhere is not the
 * answer either: `/leagues/:seasonId/:groupId` is a league's detail page and
 * *should* keep 진행 중인 리그 selected, as `/users/:id` keeps 사용자 관리.
 *
 * So: collect every item the path matches and take the longest. A section
 * stays lit for its own sub-pages, and loses to a sibling that owns the URL
 * more specifically. Adding a nested item later needs no change here.
 */
function matchesPath(to: string, pathname: string): boolean {
  if (to === "/") return pathname === "/";
  return pathname === to || pathname.startsWith(`${to}/`);
}

export function activeNavTarget(pathname: string, targets: string[]): string | null {
  let best: string | null = null;
  for (const to of targets) {
    if (!matchesPath(to, pathname)) continue;
    if (best === null || to.length > best.length) best = to;
  }
  return best;
}

const NAV: NavGroup[] = [
  {
    label: "개요",
    items: [{ to: "/", icon: LayoutDashboard, label: "대시보드", scopes: ["users:read"] }],
  },
  {
    label: "사용자",
    items: [
      { to: "/users", icon: UsersIcon, label: "사용자 관리", scopes: ["users:read"] },
      { to: "/leagues", icon: Trophy, label: "진행 중인 리그", scopes: ["users:read"] },
      { to: "/leagues/unassigned", icon: UserRoundX, label: "리그 미배정 회원", scopes: ["users:read"] },
    ],
  },
  {
    label: "콘텐츠",
    items: [
      { to: "/courses", icon: BookOpen, label: "코스", scopes: ["content:read"] },
      { to: "/lectures", icon: Clapperboard, label: "강의·영상", scopes: ["content:read"] },
      { to: "/sentences", icon: PenLine, label: "문장(회화)", scopes: ["content:read"] },
      { to: "/quizzes", icon: HelpCircle, label: "문제(TOPIK)", scopes: ["content:read"] },
      { to: "/ai-content", icon: Bot, label: "AI 생성 검수", scopes: ["content:read"] },
      // Super-admin only: admins:manage is the scope only that tier holds.
      { to: "/content-updates", icon: PackagePlus, label: "콘텐츠 업데이트", scopes: ["admins:manage"] },
    ],
  },
  {
    // Nine pages used to sit here as nine items. Related ones now share one
    // item and are tabs of each other (components/insights INSIGHT_SECTIONS).
    label: "학습 인사이트",
    items: [
      { to: "/learning", icon: LineChart, label: "한눈에 보기", scopes: ["analytics:read"] },
      {
        to: "/learning/learners",
        icon: GraduationCap,
        label: "학습자",
        scopes: ["learners:read"],
        also: [{ to: "/learning/proficiency", scope: "learners:read" }],
      },
      { to: "/learning/content", icon: ListChecks, label: "콘텐츠 품질", scopes: ["content:read"] },
      {
        to: "/learning/recommendations",
        icon: Sparkles,
        label: "맞춤 학습·AI",
        scopes: ["analytics:read"],
        also: [{ to: "/learning/ai", scope: "ai:read" }],
      },
      { to: "/learning/cohorts", icon: CalendarRange, label: "재방문 분석", scopes: ["analytics:read"] },
      {
        to: "/learning/proficiency-policy",
        icon: Scale,
        label: "기준·데이터 상태",
        scopes: ["analytics:read"],
        also: [{ to: "/learning/data-health", scope: "ops:read" }],
      },
    ],
  },
  {
    label: "결제·구독",
    items: [
      { to: "/plans", icon: CreditCard, label: "요금제", scopes: ["commerce:read"] },
      { to: "/coupons", icon: Ticket, label: "쿠폰", scopes: ["commerce:read"] },
      { to: "/subscriptions", icon: Repeat, label: "구독", scopes: ["commerce:read"] },
      { to: "/payments", icon: Receipt, label: "결제·청구서", scopes: ["commerce:read"] },
    ],
  },
  {
    label: "운영",
    items: [
      { to: "/home-cards", icon: ImageIcon, label: "배너", scopes: ["ops:read"] },
      { to: "/notices", icon: Megaphone, label: "공지", scopes: ["ops:read"] },
      { to: "/faqs", icon: MessagesSquare, label: "FAQ", scopes: ["ops:read"] },
      { to: "/notifications", icon: Bell, label: "알림 발송", scopes: ["ops:write"] },
      { to: "/notification-settings", icon: Clock, label: "알림 설정", scopes: ["ops:read"] },
      { to: "/operations", icon: ListRestart, label: "운영 대기열", scopes: ["commerce:read", "learners:read"] },
    ],
  },
  {
    label: "시스템",
    items: [
      { to: "/settings", icon: SlidersHorizontal, label: "연동·환경 설정", scopes: ["settings:read"] },
      { to: "/speech-test", icon: Mic, label: "음성 인식 테스트", scopes: ["settings:read"] },
      { to: "/audit-logs", icon: ScrollText, label: "관리자 활동 내역", scopes: ["audit:read"] },
      { to: "/admins", icon: ShieldCheck, label: "관리자 계정", scopes: ["admins:manage"] },
    ],
  },
];

/** Below this width the sidebar has no room beside the page (admin.css's tablet breakpoint). */
const NARROW_SIDEBAR_QUERY = "(max-width: 1024px)";

function matchesNarrow(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(NARROW_SIDEBAR_QUERY).matches
    : false;
}

/** Whether the viewport is too narrow for the sidebar to sit expanded beside the page. */
function useNarrowViewport(): boolean {
  const [narrow, setNarrow] = useState(matchesNarrow);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(NARROW_SIDEBAR_QUERY);
    const onChange = () => setNarrow(query.matches);
    onChange();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return narrow;
}

export function AdminLayout() {
  const { me, can, logout } = useAdminAuth();
  // Lazy initialiser so the stored preference is read once, before first
  // paint — the sidebar never renders wide and then snaps narrow.
  const [collapsed, setCollapsed] = useState(loadSidebarCollapsed);
  // On a narrow screen the sidebar is an icon rail, and the same toggle opens
  // it full width OVER the page (a drawer) rather than beside it, since there
  // is no room to push the page over. That is a momentary state, not the
  // stored preference: it starts closed, and closes on navigation, on a click
  // outside it and on Escape.
  const narrow = useNarrowViewport();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const expanded = narrow ? drawerOpen : !collapsed;
  // Groups the admin folded away (expanded sidebar only; the icon rail always
  // shows every item). The group holding the current page never folds.
  const [folded, setFolded] = useState<string[]>(loadFoldedNavGroups);
  const navRef = useRef<HTMLElement>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const { pathname } = useLocation();
  // Resolved once against every target, not per link: "most specific wins"
  // is a decision about the whole menu, and a link cannot make it alone.
  // A page an item stands for (`also`) counts as that item's own path.
  const activeTo = useMemo(() => {
    const owner = new Map<string, string>();
    for (const item of NAV.flatMap((group) => group.items)) {
      owner.set(item.to, item.to);
      for (const page of item.also ?? []) owner.set(page.to, item.to);
    }
    const best = activeNavTarget(pathname, [...owner.keys()]);
    return best === null ? null : (owner.get(best) ?? null);
  }, [pathname]);

  // A deep link to a page low in the menu lands with its item in view. Runs
  // again once the admin's scopes arrive, since they decide what is listed.
  useEffect(() => {
    const active = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    active?.scrollIntoView?.({ block: "nearest" });
  }, [activeTo, me]);

  // The drawer closes when a menu item takes the admin to another page, and
  // when the screen widens back (the stored preference applies there).
  useEffect(() => setDrawerOpen(false), [pathname, narrow]);
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  function toggleSidebar() {
    if (narrow) {
      setDrawerOpen((open) => !open);
      return;
    }
    const next = !collapsed;
    setCollapsed(next);
    saveSidebarCollapsed(next);
  }

  function toggleGroup(label: string) {
    const next = folded.includes(label) ? folded.filter((l) => l !== label) : [...folded, label];
    setFolded(next);
    saveFoldedNavGroups(next);
  }

  return (
    <div className="hgadm-frame">
      {narrow && drawerOpen && (
        // Dims the page under the open drawer; a click on it closes the drawer.
        <div className="hgadm-sidebar-backdrop" aria-hidden onClick={() => setDrawerOpen(false)} />
      )}
      <aside className={`hgadm-sidebar ${expanded ? "" : "is-collapsed"} ${narrow && drawerOpen ? "is-drawer" : ""}`}>
        <div className="hgadm-sidebar__brand">
          {/* The whole two-line label is one link to the dashboard, the way a
              product logo usually is. It is the LINK that carries the padding,
              so the clickable area covers the block rather than just the
              glyphs. Hidden when collapsed along with the rest of the sidebar
              text — the nav's own 대시보드 entry remains. */}
          <Link to="/" className="hgadm-sidebar__brand-link" title="대시보드로 이동">
            한귤 관리자
            <span className="hgadm-sidebar__brand-sub">Hangyul Admin</span>
          </Link>
          {/* Sidebar chrome, not a menu item: a 26px icon button that sits in
              the brand row (right of the wordmark when expanded, under the
              mark when collapsed) so it is always visible without competing
              with navigation for space. The row is sticky, so it stays put
              while the nav scrolls. */}
          <button
            type="button"
            className="hgadm-sidebar__collapse"
            onClick={toggleSidebar}
            aria-expanded={expanded}
            aria-controls="hgadm-nav"
            // Named for the action it performs, not the current state, so the
            // tooltip and the screen-reader name agree with what a click does.
            // Icon-only, so this is the ONLY name it has.
            aria-label={expanded ? "사이드바 접기" : "사이드바 펼치기"}
            title={expanded ? "사이드바 접기" : "사이드바 펼치기"}
          >
            {!expanded ? (
              <PanelLeftOpen size={16} strokeWidth={1.75} aria-hidden />
            ) : (
              <PanelLeftClose size={16} strokeWidth={1.75} aria-hidden />
            )}
          </button>
        </div>
        <nav className="hgadm-nav" id="hgadm-nav" aria-label="관리자 메뉴" ref={navRef}>
          {NAV.map((group) => {
            const visible = group.items.filter(
              (item) => item.scopes.some((scope) => can(scope)) || (item.also ?? []).some((page) => can(page.scope)),
            );
            if (visible.length === 0) return null;
            const holdsActive = visible.some((item) => item.to === activeTo);
            const open = !expanded || holdsActive || !folded.includes(group.label);
            const listId = `hgadm-nav-${group.label}`;
            return (
              <div key={group.label}>
                <button
                  type="button"
                  className="hgadm-nav__group"
                  aria-expanded={open}
                  aria-controls={listId}
                  // The current page's group stays open: folding it would hide
                  // where you are.
                  disabled={holdsActive}
                  onClick={() => toggleGroup(group.label)}
                >
                  <span>{group.label}</span>
                  <ChevronDown size={13} strokeWidth={2.25} className="hgadm-nav__group-caret" aria-hidden />
                </button>
                <div id={listId} className="hgadm-nav__items" hidden={!open}>
                  {visible.map((item) => {
                    const Icon = item.icon;
                    const isActive = item.to === activeTo;
                    // The first of the item's pages this admin can open.
                    const href = item.scopes.some((scope) => can(scope))
                      ? item.to
                      : ((item.also ?? []).find((page) => can(page.scope))?.to ?? item.to);
                    return (
                      <Link
                        key={item.to}
                        to={href}
                        className={`hgadm-nav__link ${isActive ? "active" : ""}`}
                        // Set here rather than left to NavLink, which derives it
                        // from its own prefix match — the same match that lit two
                        // items at once, so the accessibility tree announced two
                        // current pages.
                        aria-current={isActive ? "page" : undefined}
                        // The label is display:none when collapsed, which also
                        // removes it from the accessibility tree — so the link
                        // carries its own name, and `title` gives sighted users
                        // the tooltip. Both are always set: identical to the
                        // visible text when expanded, and the only description
                        // available when not.
                        title={item.label}
                        aria-label={item.label}
                      >
                        <span className="hgadm-nav__icon" aria-hidden>
                          <Icon size={18} strokeWidth={1.75} />
                        </span>
                        <span className="hgadm-nav__label">{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
      </aside>
      <div className="hgadm-main">
        <header className="hgadm-topbar">
          {/* The portal renders and accepts every time on Seoul's clock, no
              matter where the admin is sitting. Saying so once here means no
              screen has to caveat its own timestamps. */}
          {/* One line at every width, so it never wraps into a tall column on a
              phone and spills out of the fixed-height bar over the page. */}
          <span className="hgadm-topbar__tz" title="모든 시각은 한국 시간(KST) 기준">
            <Clock size={13} strokeWidth={2} aria-hidden />
            <span className="hgadm-topbar__tz-long">모든 시각은 한국 시간(KST) 기준</span>
            <span className="hgadm-topbar__tz-short" aria-hidden>
              KST
            </span>
          </span>
          <div className="hgadm-topbar__right">
            <div className="hgadm-topbar__user">
              <span className="hgadm-avatar" aria-hidden>
                <UserRound size={17} strokeWidth={2} />
              </span>
              <div className="hgadm-topbar__who">
                <div className="hgadm-topbar__who-name">{me?.nickname || me?.name || me?.email}</div>
                <div className="hgadm-topbar__who-role">{ADMIN_TIER_LABEL[me?.admin_role ?? ""] ?? me?.admin_role}</div>
              </div>
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-label="로그아웃"
              title="로그아웃"
              onClick={() => setConfirmLogout(true)}
            >
              <LogOut size={15} strokeWidth={2} aria-hidden />
              <span className="hgadm-topbar__logout-label">로그아웃</span>
            </Button>
          </div>
        </header>
        <ConfirmDialog
          open={confirmLogout}
          title="로그아웃"
          message="관리자 계정에서 로그아웃할까요? 다시 사용하려면 다시 로그인해야 합니다."
          confirmLabel="로그아웃"
          icon={<LogOut size={24} strokeWidth={2} />}
          loading={loggingOut}
          onConfirm={() => {
            setLoggingOut(true);
            void logout().finally(() => {
              setLoggingOut(false);
              setConfirmLogout(false);
            });
          }}
          onCancel={() => setConfirmLogout(false)}
        />
        <main className="hgadm-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
