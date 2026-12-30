// Typed client for the portal's core /admin/* endpoints: dashboard, users,
// admins, audit, leagues, commerce, plans, coupons, CMS content, support,
// notifications and system settings. The adaptive-learning, proficiency,
// speech and catalog-import endpoints have their own clients beside this file
// (learningApi.ts, proficiencyApi.ts, speechApi.ts, catalogImportApi.ts).
// All requests go through src/lib/http.ts (Bearer auth + auto refresh).
import { http } from "../lib/http";
import type { ImageCrop } from "../lib/imageCrop";

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

export interface AdminMe {
  user_id: string;
  email: string;
  name: string;
  nickname: string | null;
  admin_role: string;
  scopes: string[];
}

// ---- Metrics ---------------------------------------------------------------

interface OperationalAlert {
  severity: "info" | "warning" | "critical";
  code: string;
  message: string;
  count: number;
}

/** One row of the dashboard's recent admin activity — an audit entry, trimmed
 *  to what that list needs plus the snapshots its action label reads. */
export interface RecentAdminActionRow {
  id: number;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  action: string;
  object_type: string;
  object_id: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  occurred_at: string;
}

export interface MetricsOverview {
  generated_at: string;
  users: {
    total: number;
    active: number;
    suspended: number;
    deactivated: number;
    new_today: number;
    new_7d: number;
  };
  subscriptions: {
    active: number;
    trialing: number;
    suspended: number;
    canceling: number;
  };
  /** Null for an admin without `commerce:read`, as `recent_payments` is then
   *  empty; `recent_admin_actions` is empty without `audit:read`. */
  revenue: {
    /** One entry per priced currency (KRW, then USD), always both. Amounts in
     *  different currencies are never added together or converted. Net of
     *  refunds. */
    by_currency: CurrencyRevenue[];
    /** `YYYY-MM` the month figures cover — stated by the server, not derived here. */
    this_month: string;
    failed_payments_24h: number;
  } | null;
  learning: {
    sessions_today: number;
    active_learners_today: number;
    minutes_today: number;
  };
  content: {
    courses: number;
    lectures: number;
    sentences: number;
    quizzes: number;
  };
  ai: {
    llm_calls_30d: number;
    /** Exact USD, nine places ("0.002610000"); format with `formatUsd`. */
    llm_cost_month_usd: string;
    /** Calls in that total recorded before exact costs, each rounded up to a whole cent. */
    llm_cost_month_calls_cent_rounded: number;
    generated_pending_review: number;
    generated_total: number;
  };
  alerts: OperationalAlert[];
  recent_signups: {
    user_id: string;
    name: string;
    email: string;
    nickname: string | null;
    created_at: string;
  }[];
  recent_payments: {
    payment_id: string;
    user_id: string | null;
    user_name: string | null;
    user_email: string | null;
    plan_name: string | null;
    amount_cents: number;
    currency: string;
    status: string;
    paid_at: string | null;
    created_at: string;
  }[];
  recent_admin_actions: RecentAdminActionRow[];
}

export interface TimeseriesResponse {
  metric: string;
  days: number;
  points: { date: string; value: number }[];
}

/** Revenue in one currency, in its minor units (whole won for KRW, cents for USD). */
export interface CurrencyRevenue {
  currency: string;
  today_cents: number;
  /** This CALENDAR month, 1st → now, net of refunds. Not a rolling 30-day window. */
  this_month_cents: number;
  /** Refunded in the last 30 days, by when the refund was made. */
  refunded_30d_cents: number;
}

/** One currency's revenue by calendar month, oldest first. */
export interface CurrencyMonthlyRevenue {
  currency: string;
  points: { month: string; value_cents: number }[];
}

/**
 * Revenue by calendar month, one series per currency, ending with the month
 * in progress. The server derives every bucket — and the overview's
 * `this_month_cents` for that currency — from one query, so each series' last
 * point always equals its KPI.
 */
export interface MonthlyRevenueResponse {
  months: number;
  /** `YYYY-MM` of the in-progress month: its bar covers the 1st → today only. */
  current_month: string;
  series: CurrencyMonthlyRevenue[];
}

// ---- Operations queues ----------------------------------------------------

/** A payment webhook that failed every processing attempt (dead-lettered). */
export interface AdminDeadWebhook {
  event_id: string;
  provider: string;
  event_type: string;
  received_at: string;
  dlq_at: string;
  attempts: number;
  processing_error: string | null;
}

/**
 * An undelivered outbox event the dashboard warns about: one the relay gave
 * up on after `max_attempts` failed publishes (`exhausted` — nothing retries
 * it until an admin does), or one still undelivered ten minutes after it was
 * written while the relay keeps retrying it.
 */
export interface AdminStuckOutboxEvent {
  event_id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  created_at: string;
  attempts: number;
  last_error: string | null;
  exhausted: boolean;
}

/** At most 100 rows; `total` is the full count — the dashboard alert's number. */
interface OperationsQueuePage<T> {
  items: T[];
  total: number;
}

/** Exhausted events first; `exhausted` is the `outbox_exhausted` alert's count. */
export interface AdminOutboxPage extends OperationsQueuePage<AdminStuckOutboxEvent> {
  exhausted: number;
  max_attempts: number;
}

/** `POST /admin/operations/outbox/{event_id}/retry` — attempts reset, the next 5 s drain publishes it. */
export interface AdminOutboxRetryResult {
  event_id: string;
  event_type: string;
  attempts: number;
  retry_within_seconds: number;
}

// ---- Users -----------------------------------------------------------------

export interface AdminUserSummary {
  user_id: string;
  email: string;
  name: string;
  nickname: string | null;
  phone_masked: string | null;
  role: string;
  status: string;
  subscription_status: string | null;
  plan_id: string | null;
  plan_name: string | null;
  created_at: string;
  deactivated_at: string | null;
  /** Whether the account can sign in with email and password. */
  has_password: boolean;
  /** Linked social sign-ins (google, apple, kakao, facebook, line); a withdrawn
   *  account's are the ones it had. */
  social_providers: string[];
  /** How many times this person signed up again after withdrawing. */
  reregistration_count: number;
}

/** One of a person's accounts; a withdrawn one with the identifiers it had. */
export interface AdminPersonAccount {
  user_id: string;
  status: string;
  is_this_account: boolean;
  created_at: string;
  deactivated_at: string | null;
  email: string;
  nickname: string | null;
  phone_masked: string | null;
  social_logins: string[];
  study_minutes: number;
  points_total: number;
}

/** What `…/batch/check` found for one uploaded item. */
export interface BulkCheckRow {
  index: number;
  ok: boolean;
  summary: string;
  errors: string[];
  warnings: string[];
  duplicate: "in_file" | "existing" | null;
  duplicate_of: number | null;
}

export interface BulkCheckResult {
  total: number;
  ready: number;
  invalid: number;
  duplicates: number;
  rows: BulkCheckRow[];
}

interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface AdminUserDetail {
  user_id: string;
  email: string;
  /** `false` when `email` is an address the API no longer accepts (an older
   *  account's, e.g. `user@localhost`). Older servers don't send it. */
  email_valid?: boolean;
  name: string;
  nickname: string | null;
  phone_masked: string | null;
  phone_verified: boolean;
  /** ISO region picked with the phone number at sign-up: the account's fixed
   *  country (a new number keeps its calling code). */
  phone_country: string | null;
  /** The member's own, optional nationality (set in their profile) —
   *  independent of the phone country. */
  nationality: string | null;
  role: string;
  admin_role: string | null;
  status: string;
  marketing_opt_in: boolean;
  social_providers: string[];
  has_password: boolean;
  created_at: string;
  deactivated_at: string | null;
  onboarding: Record<string, unknown> | null;
  subscription: {
    subscription_id: string;
    plan_id: string | null;
    plan_name: string | null;
    status: string;
    provider: string | null;
    trial_expires_at: string | null;
    current_period_end: string | null;
    next_billing_at: string | null;
    cancel_at_period_end: boolean;
    canceled_at: string | null;
    created_at: string;
  } | null;
  /** The person's one free trial (any of their accounts) and whether
   *  new-member prices apply to them. */
  free_trial: {
    available: boolean;
    started_at: string | null;
    ended_at: string | null;
    new_member: boolean;
  };
  recent_invoices: {
    invoice_id: string;
    plan_name: string;
    total_cents: number;
    /** Refunded so far (partial refunds and webhook-reported ones too); 0 when none. */
    refunded_cents: number;
    currency: string;
    status: string;
    paid_at: string | null;
    created_at: string;
  }[];
  learning: {
    current_streak: number;
    best_streak: number;
    last_active_date: string | null;
    total_minutes: number;
    sessions_30d: number;
    tracks: {
      track_id: string;
      current_level: number;
      cumulative_seconds: number;
    }[];
    /** What the member chose. */
    daily_sentence_goal: number | null;
    daily_question_goal: number | null;
    /** What their tier allows — capped to 5 for regular members. */
    effective_daily_sentence_goal: number | null;
    effective_daily_question_goal: number | null;
  };
  gamification: {
    /** Earned all time, across every season. Only ever grows. */
    points_total: number;
    season_points: number;
    league_tier: string | null;
    league_season_id: string | null;
    attendance_days_30d: number;
  };
  coupons: {
    grant_id: string;
    coupon_id: string;
    batch_id: string;
    batch_name: string | null;
    duration_days: number;
    /** `active`, `consumed` or `void` (never started: it was waiting behind a
     *  subscription when coupons stopped being queued; its code was given back). */
    status: string;
    expires_at: string | null;
    /** Why a `void` grant was voided (`coupon_queue_removed`); null otherwise. */
    void_reason: string | null;
  }[];
  devices: {
    platform: string;
    app_version: string | null;
    locale: string | null;
    is_active: boolean;
    last_seen_at: string | null;
  }[];
  friends_count: number;
  notifications_unread: number;
  reregistration_count: number;
  /** Every account of that person, oldest first (this one included). */
  accounts: AdminPersonAccount[];
}

interface UserListParams {
  q?: string;
  role?: string;
  status?: string;
  subscription_status?: string;
  sort?: string;
  order?: string;
  page?: number;
  page_size?: number;
}

// ---- Admin accounts --------------------------------------------------------

export interface AdminAccount {
  user_id: string;
  email: string;
  name: string;
  nickname: string | null;
  admin_role: string;
  note: string | null;
  granted_at: string | null;
}

export type AdminTier =
  | "super_admin"
  | "operator"
  | "content_manager"
  | "support_agent"
  | "viewer"
  | "analyst"
  | "educator"
  | "content_publisher";

// ---- Leagues ---------------------------------------------------------------

/** One competing group on the Active Leagues page. */
export interface AdminLeagueSummary {
  season_id: string;
  group_id: string;
  group_ordinal: number;
  tier: string;
  tier_label: string;
  season_name: string;
  starts_at: string;
  ends_at: string;
  status: string;
  participants: number;
  capacity: number;
  total_points: number;
  top_points: number;
  promote_cutoff_rank: number;
  demote_cutoff_rank: number;
}

/** The cycle every league on the page belongs to, named as the member app names it. */
export interface AdminLeagueSeasonContext {
  season_id: string;
  name: string;
  starts_at: string;
  ends_at: string;
  league_count: number;
  participant_count: number;
  /** Active accounts not placed in any league this season. */
  unassigned_count: number;
}

/** Where a member currently stands, if they are in a league at all. */
interface AdminMemberLeagueAssignment {
  season_id: string;
  group_id: string;
  group_ordinal: number;
  tier: string;
  rank: number;
  points: number;
  band: string;
  participants: number;
  season_name: string;
  starts_at: string;
  ends_at: string;
}

export interface AdminMemberLookupResult {
  user_id: string;
  name: string | null;
  nickname: string | null;
  email: string;
  status: string;
  role: string;
  assignment: AdminMemberLeagueAssignment | null;
}

interface AdminMemberLookupPage {
  items: AdminMemberLookupResult[];
  total: number;
  truncated: boolean;
  seasons: AdminLeagueSeasonContext[];
}

/**
 * Why a member has no league. Two different problems, never one number.
 *
 * `DORMANT` — they have not studied this week. It resolves itself: allocation
 * runs on qualifying activity, so they are seated the moment they start.
 *
 * `WAITING_FOR_ALLOCATION` — they have studied and there is still nowhere to
 * put them, because every league in their tier is full and fewer than five are
 * waiting to open another. Nothing the member does changes that.
 */
type AdminUnassignedState = "DORMANT" | "WAITING_FOR_ALLOCATION";

/** One member with no league this week. */
export interface AdminUnassignedMember {
  user_id: string;
  name: string | null;
  nickname: string | null;
  email: string;
  status: string;
  role: string;
  created_at: string;
  last_activity_at: string | null;
  never_studied: boolean;
  days_since_signup: number;
  /**
   * Days since the last session, or since signup for an account that never
   * studied. Informational — it does not decide `state`: somebody who studied
   * on Monday and found every league full is waiting with an `idle_days` of 0.
   */
  idle_days: number;
  state: AdminUnassignedState;
  /** They had qualifying learning activity in the previous weekly season. */
  studied_last_week: boolean;
  last_tier: string | null;
  last_season_points: number | null;
}

export interface AdminUnassignedMembersPage extends Page<AdminUnassignedMember> {
  dormant_total: number;
  /** Studied and still unplaced. Growing week on week means leagues are not opening. */
  waiting_total: number;
  idle_last_week_total: number;
  /** The weekly season `studied_last_week` was measured against. */
  previous_season_id: string | null;
  seasons: AdminLeagueSeasonContext[];
}

interface AdminLeaguesPage extends Page<AdminLeagueSummary> {
  seasons: AdminLeagueSeasonContext[];
}

/** One person's standing inside a league. */
export interface AdminLeagueMember {
  user_id: string;
  name: string | null;
  nickname: string | null;
  email: string | null;
  account_status: string | null;
  role: string | null;
  rank: number;
  points: number;
  band: string;
  outcome: string | null;
  last_activity_at: string | null;
}

export interface AdminLeagueDetail {
  league: AdminLeagueSummary;
  season: AdminLeagueSeasonContext;
  members: AdminLeagueMember[];
  member_total: number;
  /** Counted over the whole league, not the filtered member list. */
  promote_count: number;
  demote_count: number;
  promote_cutoff_rank: number;
  demote_cutoff_rank: number;
}

// ---- Audit -----------------------------------------------------------------

export interface AuditLogEntry {
  id: number;
  actor_type: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  action: string;
  object_type: string;
  object_id: string;
  user_id: string | null;
  request_id: string | null;
  ip_address: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  occurred_at: string;
}

// ---- Commerce --------------------------------------------------------------

export interface AdminSubscriptionRow {
  subscription_id: string;
  user_id: string | null;
  user_email: string | null;
  plan_id: string | null;
  /** The plan's display name; null without a plan or when the plan is gone. */
  plan_name: string | null;
  status: string;
  provider: string | null;
  trial_expires_at: string | null;
  current_period_end: string | null;
  next_billing_at: string | null;
  cancel_at_period_end: boolean;
  created_at: string;
}

/** A plan the subscriptions list can be filtered by. */
export interface AdminPlanOption {
  plan_id: string;
  name: string;
  /** One of the offer slots members can buy today; false for an older plan that only renews. */
  on_sale: boolean;
}

/**
 * A page of subscriptions. `plan_options` names every plan — archived and
 * older ones included, in the catalogue's order — whatever the filters, so
 * the list is also the filter's source.
 */
export interface AdminSubscriptionsPage extends Page<AdminSubscriptionRow> {
  plan_options: AdminPlanOption[];
}

export interface AdminInvoiceRow {
  invoice_id: string;
  user_id: string | null;
  user_email: string | null;
  subscription_id: string;
  plan_name: string;
  discount_cents: number;
  total_cents: number;
  refunded_cents: number;
  currency: string;
  status: string;
  coupon_code: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface AdminPaymentRow {
  payment_id: string;
  invoice_id: string;
  user_id: string | null;
  user_email: string | null;
  provider: string;
  amount_cents: number;
  refunded_amount_cents: number;
  currency: string;
  status: string;
  failure_class: string | null;
  failure_reason: string | null;
  paid_at: string | null;
  created_at: string;
  /** The payment's refund still waiting on the provider (`pending` = being
   *  sent, `unknown` = its answer was lost). While set, no other refund of
   *  the payment is sent: settle it ("Toss와 확인") or re-send it as is. */
  pending_refund?: AdminRefundRequestView | null;
}

/** One refund asked of the provider (server `refund_requests`), stored
 *  before it is sent. */
export interface AdminRefundRequestView {
  refund_request_id: string;
  payment_id: string;
  /** The id the refund was sent with; re-send it (same amount and reason)
   *  to retry that very refund. Null when the caller sent none. */
  request_id: string | null;
  amount_cents: number;
  /** What the request named; null when it asked for everything left. */
  requested_amount_cents: number | null;
  currency: string;
  reason: string;
  requested_by: string | null;
  status: "pending" | "unknown" | "succeeded" | "failed";
  error_code: string | null;
  created_at: string;
  resolved_at: string | null;
  last_checked_at: string | null;
}

/** POST /admin/commerce/payments/{payment_id}/refund. Omit `amount_cents` to
 *  refund everything not yet refunded. */
interface AdminRefundRequest {
  amount_cents?: number;
  reason: string;
  /** New for each refund the admin starts; the server stores the refund under
   *  it before calling the provider, and the same id with the same body
   *  answers with that refund's outcome — never a second refund. */
  request_id?: string;
}

export interface AdminRefundResult {
  payment_id: string;
  status: string;
  amount_cents: number;
  refunded_amount_cents: number;
  refund_amount_cents: number;
  currency: string;
  invoice_status: string;
  request_id?: string | null;
  /** True when this answered a retry of a refund already recorded. */
  replayed?: boolean;
}

/** POST /admin/commerce/payments/{payment_id}/refund/reconcile ("Toss와 확인"). */
export interface AdminRefundReconcileResult {
  payment_id: string;
  verdict: "refunded" | "not_refunded" | "in_progress" | "nothing_pending";
  request: AdminRefundRequestView | null;
  payment_status: string;
  refunded_amount_cents: number;
  invoice_status: string;
}

/** GET /admin/commerce/invoices/{invoice_id}/retry-eligibility — whether an
 *  operator retry would be accepted now, and if not why (`reason`). */
interface AdminRetryEligibility {
  invoice_id: string;
  allowed: boolean;
  reason: string | null;
  error_code: string | null;
  message: string;
  retry_after: string | null;
  /** The last charge is undecided: a retry re-asks about it, it cannot charge twice. */
  replays_pending: boolean;
  manual_retries_today: number;
  manual_retry_limit: number;
  attempts: number;
  max_attempts: number;
}

/** POST /admin/commerce/invoices/{invoice_id}/retry — the attempt made. */
export interface AdminRetryResult {
  invoice_id: string;
  invoice_status: string;
  attempt_id: string;
  attempt_no: number;
  attempt_status: string;
  failure_class: string | null;
  failure_code: string | null;
}

// ---- Plans -----------------------------------------------------------------

/** A plan card's promotional ribbon, in each app language. */
export interface PlanBadge {
  ko: string;
  en: string;
}

/** A ready-made badge the editor offers next to custom text. */
export interface BadgePreset {
  key: string;
  text: PlanBadge;
}

/** The fixed place a plan is sold in: the monthly or the yearly plan. Every
 *  plan unlocks the same full access; they differ in period and price. */
interface OfferSlot {
  interval: "month" | "year";
}

/** A plan's price in one currency (minor units: whole won for KRW, cents
 *  for USD). Each currency's prices are versioned on their own. */
export interface PlanPrice {
  currency: string;
  /** List price, shown struck through under a lower one. */
  price_cents: number;
  /** The sale price — the regular charge while set; null = the list price. */
  promo_price_cents: number | null;
  /** What new members (never trialled or paid) pay instead; null = the regular price. */
  new_member_price_cents: number | null;
  version: number;
  /** Derived by the server: the regular charge and its monthly equivalent. */
  current_total_cents: number;
  current_monthly_cents: number;
  original_monthly_cents: number;
  discount_percent: number;
}

export interface Plan {
  plan_id: string;
  name: string;
  interval: "month" | "year";
  /** One per currency the plan is sold in; a missing currency is not sold. */
  prices: PlanPrice[];
  /** `active` = on offer; `archived` = not sold (keeps renewing its subscribers). */
  status: "active" | "archived";
  /** null for an older plan outside the slots, which only renews its subscribers. */
  slot: OfferSlot | null;
  badge_text: PlanBadge;
  badge_published: boolean;
  /** Subscribed now: in the free trial or paid. */
  active_subscribers: number;
  /** Everyone who ever started a trial on it or paid for it, current and former. */
  total_subscribers: number;
}

/** Longest badge text per language (the server's limit). */
export const BADGE_MAX_LENGTH = 20;

/** A currency's prices, sent whole. */
export interface PlanPriceInput {
  price_cents: number;
  promo_price_cents: number | null;
  new_member_price_cents: number | null;
}

export interface PlanUpdate {
  name?: string;
  /** By currency; only the currencies sent change, null stops selling in one. */
  prices?: Record<string, PlanPriceInput | null>;
  badge_text?: PlanBadge;
  badge_published?: boolean;
}

export interface PlanList {
  plans: Plan[];
  /** The currencies a plan can be priced in, in display order. */
  price_currencies: string[];
  trial_days: number;
  badge_presets: BadgePreset[];
}

// ---- Coupons ---------------------------------------------------------------

export interface CouponBatch {
  batch_id: string;
  name: string;
  duration_days: number;
  quantity: number;
  valid_until: string | null;
  status: "active" | "revoked";
  created_at: string;
}

export interface CouponRow {
  coupon_id: string;
  batch_id: string;
  batch_name: string | null;
  code: string;
  status: string;
  redeemed_by_user_id: string | null;
  redeemed_at: string | null;
  duration_days: number;
  created_at: string;
}

// ---- Content ---------------------------------------------------------------

export interface AdminBanner {
  banner_id: string;
  image_url: string;
  /** The part of the image shown (fractions of the original); null = centred cover. */
  image_crop: ImageCrop | null;
  alt_text: string;
  action_url: string | null;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
  updated_at: string;
}

/** What a banner save may send; its id, order and dates are the server's. */
type AdminBannerWrite = Partial<Omit<AdminBanner, "banner_id" | "created_at" | "updated_at">>;

/**
 * A non-English version of a catalogue item's title and description. English
 * is the base (the item's own `title` / `description`); members whose app runs
 * in another language see that language's text, falling back to English per
 * field when it is empty.
 */
export interface CatalogTranslation {
  locale: "ko";
  title: string;
  description: string;
}

export interface AdminCourse {
  course_id: string;
  track_id: string;
  title: string;
  description: string;
  cover_image_url: string | null;
  /** Position within the track (managed with the reorder endpoint). */
  sequence: number;
  lecture_count: number;
  /** Series in the course; it can only be deleted at 0. */
  series_count: number;
  translations: CatalogTranslation[];
}

interface AdminCourseWrite {
  title?: string;
  description?: string;
  /** On an update, null removes the cover (as for a series' or lesson's
   *  thumbnail); the editor sends null only for a course that has none. */
  cover_image_url?: string | null;
  /** Replaces every translation when sent. */
  translations?: CatalogTranslation[];
}

/** A series' level, shown as the chip on its card in the app (COU-001). */
export type SeriesLevel = "beginner" | "intermediate" | "advanced";

/** A series inside a course: its own key art, and the lessons filed under it. */
export interface AdminSeries {
  series_id: string;
  course_id: string;
  title: string;
  description: string;
  thumbnail_url: string | null;
  /** The card's level chip; null when none is set (no chip). */
  level: SeriesLevel | null;
  /** Position within the course (managed with the reorder endpoint). */
  sequence: number;
  lecture_count: number;
  translations: CatalogTranslation[];
}

interface AdminSeriesWrite {
  title?: string;
  description?: string;
  /** null clears it on an update. */
  thumbnail_url?: string | null;
  /** null clears it on an update. */
  level?: SeriesLevel | null;
  /** Replaces every translation when sent. */
  translations?: CatalogTranslation[];
}

/**
 * `*_archived` = catalogue content retired from study (the rows stay, so a
 * member's history and saved items keep rendering). `*_preserved` = member
 * records left untouched. Only the regenerable AI cache is deleted.
 */
interface SentenceCleanupCounts {
  sentences_archived: number;
  generated_sentences: number;
  sentence_histories_preserved: number;
  speech_attempts_preserved: number;
  saved_sentences_preserved: number;
}

/** See `SentenceCleanupCounts` for what the two suffixes mean. */
interface TopikCleanupCounts {
  questions_archived: number;
  practice_sets: number;
  generated_questions: number;
  quiz_histories_preserved: number;
  quiz_attempts_preserved: number;
  saved_quizzes_preserved: number;
}

export interface AdminLecture {
  lecture_id: string;
  track_id: string;
  course_id: string | null;
  /** Every lesson belongs to a series (and through it, a course). */
  series_id: string | null;
  series_title: string | null;
  course_title: string | null;
  title: string;
  /** The lesson's English (base) description; other languages in `translations`. */
  description: string;
  kind: string;
  duration_seconds: number;
  thumbnail_url: string | null;
  access: string;
  /** Position within its series (managed with the reorder endpoint). */
  sequence: number;
  topik_question_type: string | null;
  video_status: string | null;
  checkpoint_count: number;
  translations: CatalogTranslation[];
}

/** One lecture (`GET /admin/lectures/{id}`): a list item plus its place in its series. */
export interface AdminLectureDetail extends AdminLecture {
  /** 1-based, in the order the series lists its lessons; null without a series. */
  series_position: number | null;
  /** How many lessons that series has; null without a series. */
  series_lecture_count: number | null;
}

/**
 * The lecture fields an admin edits; kind and length come from the video, and
 * its position is set by reordering the series, never typed.
 */
type AdminLectureFields = Partial<
  Pick<AdminLecture, "title" | "description" | "thumbnail_url" | "access" | "topik_question_type" | "translations"> & {
    series_id: string;
  }
>;

/** speaking_exercise → conversation modal; multiple_choice / short_answer → TOPIK modal. */
export type CheckpointInteractionType = "speaking_exercise" | "multiple_choice" | "short_answer";

export interface AdminCheckpoint {
  checkpoint_id: string;
  lecture_id: string;
  interaction_type: CheckpointInteractionType;
  at_second: number;
  sentence_id: string | null;
  quiz_id: string | null;
  content_label: string | null;
  content_detail: string | null;
  content_archived: boolean;
  /** Placed on an earlier video; the lecture's video was replaced since. */
  needs_review: boolean;
  /** At or past the end of the current video, so it would never fire. */
  out_of_range: boolean;
  /**
   * The content was written on this checkpoint and belongs to the lecture.
   * False for an older checkpoint linking shared catalogue content.
   */
  content_owned?: boolean;
  /** The full sentence / question, for editing in place. */
  sentence?: AdminSentence | null;
  quiz?: AdminQuiz | null;
  /**
   * A listening question's MP3 in storage: "missing" means learners have
   * nothing to play; "unknown" when storage could not say. Null otherwise.
   */
  listening_audio?: "uploaded" | "missing" | "unknown" | null;
}

interface AdminCheckpointList {
  lecture_id: string;
  /** The ready video checkpoints sit on; null until one is uploaded and ready. */
  video_id: string | null;
  duration_seconds: number;
  items: AdminCheckpoint[];
}

/**
 * Exactly one of: `sentence` / `quiz` — the content itself, stored as the
 * lecture's own — or `sentence_id` / `quiz_id`, keeping a link to shared
 * catalogue content (older checkpoints whose content was not edited).
 */
export interface AdminCheckpointWrite {
  at_second: number;
  sentence?: AdminSentenceCreate;
  quiz?: AdminQuizWrite;
  sentence_id?: string;
  quiz_id?: string;
  /** With `quiz`: the question it was copied from; its listening MP3 is copied too. */
  source_quiz_id?: string;
}

export interface AdminLectureVideo {
  video_id: string;
  lecture_id: string;
  provider: string;
  provider_video_id: string | null;
  is_primary: boolean;
  upload_status: string;
  duration_seconds: number;
  thumbnail_url: string | null;
  preview_url: string | null;
  original_file_name: string | null;
  file_size_bytes: number;
  mime_type: string | null;
  uploaded_by_admin_id: string | null;
  uploaded_at: string | null;
  processed_at: string | null;
  failed_at: string | null;
  failure_reason: string | null;
  deleted_at: string | null;
}

interface UploadSession {
  video_id: string;
  provider: string;
  provider_video_id: string;
  upload_url: string;
  upload_protocol: string;
  expires_at: string;
}

export interface AdminSentence {
  sentence_id: string;
  korean: string;
  display_text: string | null;
  translation: string;
  translation_language: string;
  romanization: string | null;
  topic: string | null;
  level: number;
  grammar_points: string[];
  blanks_json: Record<string, unknown>[] | null;
  has_audio: boolean;
  audio_voice: string;
  is_ai_generated: boolean;
}

/** What a sentence save may send; the rest (id, audio, origin) is the server's. */
type AdminSentenceWrite = Partial<
  Omit<AdminSentence, "sentence_id" | "translation_language" | "has_audio" | "audio_voice" | "is_ai_generated">
>;
export type AdminSentenceCreate = AdminSentenceWrite & {
  korean: string;
  translation: string;
  translation_language?: string;
};

interface AdminQuizChoice {
  key: string;
  text: string;
}

interface AdminQuizBlank {
  label: string;
  answer: string | null;
}

/** A question as saved (POST, and PUT which replaces it whole). */
export interface AdminQuizWrite {
  answer_format: string;
  material_kind: string;
  topik_section: string | null;
  topik_question_type: string | null;
  prompt: string;
  prompt_translation: string | null;
  content_html: string | null;
  level: number;
  choices: AdminQuizChoice[] | null;
  correct_choice: string | null;
  blanks: AdminQuizBlank[] | null;
  hint: string | null;
  explanation: string | null;
  audio_duration_ms: number;
  image_url: string | null;
  answer_max_length: number | null;
  answer_min_length: number | null;
  scoring_criteria: string[] | null;
  max_score: number | null;
}

export interface AdminQuiz {
  quiz_id: string;
  answer_format: string;
  material_kind: string;
  topik_section: string | null;
  topik_question_type: string | null;
  is_ai_generated: boolean;
  image_url: string | null;
  prompt: string;
  prompt_translation: string | null;
  content_html: string | null;
  level: number;
  correct_choice: string | null;
  choices: AdminQuizChoice[];
  blanks: AdminQuizBlank[];
  hint: string | null;
  explanation: string | null;
  has_listening_audio: boolean;
  audio_duration_ms: number;
  answer_max_length: number | null;
  answer_min_length: number | null;
  scoring_criteria: string[];
  max_score: number | null;
}

export interface GeneratedSummary {
  content_id: string;
  content_kind: string;
  level: number;
  topik_question_type: string | null;
  topic: string | null;
  model: string;
  preview: string;
  created_at: string;
  review_status: string;
}

export interface GeneratedDetail {
  content_id: string;
  content_kind: string;
  source: string;
  level: number;
  topik_section: string | null;
  topik_question_type: string | null;
  topic: string | null;
  language: string | null;
  model: string;
  payload: Record<string, unknown>;
  fingerprint: string;
  materialized_item_id: string | null;
  created_by_user_id: string | null;
  created_at: string;
  review_status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
}

// ---- Support ---------------------------------------------------------------

/** One authored language of a FAQ. */
export interface FaqTranslation {
  locale: string;
  question: string;
  answer: string;
}

export interface AdminFaq {
  faq_id: string;
  category: string;
  /** Every authored locale, sorted by locale. At least one is always present. */
  translations: FaqTranslation[];
  order: number;
  published: boolean;
}

/** Body for creating/updating a FAQ. On update every field is optional; the
 *  translations sent are upserted by locale and others are left untouched. */
interface AdminFaqBody {
  category?: string;
  translations?: FaqTranslation[];
  published?: boolean;
}

export interface NoticeTranslation {
  locale: string;
  title: string;
  body: string;
}

export interface AdminNotice {
  notice_id: string;
  translations: NoticeTranslation[];
  pinned: boolean;
  published: boolean;
  published_at: string | null;
}

// ---- Notification settings -------------------------------------------------

/**
 * The one admin-owned send time for the daily study reminder. `HH:MM` is a
 * wall-clock time read on each recipient's OWN clock — the device timezone the
 * app syncs (UTC until one is synced) — never a UTC instant and never derived
 * from their phone number or app language.
 */
export type BroadcastKind = "marketing_push" | "marketing_notice" | "announcement";
export type BroadcastStatus = "queued" | "running" | "retrying" | "completed" | "failed" | "cancelled";

export interface BroadcastJobCreate {
  kind: BroadcastKind;
  /** Generated once per draft and resent with every retry of it: the server answers with the job it already made. */
  idempotency_key: string;
  title: string;
  body?: string;
  deep_link?: string;
  /** Marketing push only. */
  image_url?: string;
  /** Inbox kinds only: the campaign key. */
  dedup_key?: string;
}

export interface BroadcastJob {
  job_id: string;
  kind: BroadcastKind;
  status: BroadcastStatus;
  title: string;
  body: string | null;
  deep_link: string | null;
  image_url: string | null;
  dedup_key: string | null;
  total_recipients: number;
  processed_count: number;
  sent_count: number;
  skipped_count: number;
  failed_count: number;
  unknown_count: number;
  in_flight_count: number;
  inbox_created_count: number;
  retry_pending: boolean;
  attempts: number;
  next_attempt_at: string | null;
  last_error: string | null;
  created_by_admin_id: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  cancelled_at: string | null;
}

export interface BroadcastJobDetail extends BroadcastJob {
  outcomes: { status: "pending" | "sent" | "skipped" | "failed" | "unknown"; detail: string | null; count: number }[];
}

interface DailyReminderSettings {
  daily_reminder_time: string;
  /** When an admin last changed it; null while it is still the default. */
  updated_at: string | null;
  updated_by_admin_id: string | null;
  /** That admin's name and email (each may be missing); null while the default is in force. */
  updated_by_admin_name: string | null;
  updated_by_admin_email: string | null;
}

// ---------------------------------------------------------------------------

type Query = Record<string, string | number | boolean | undefined | null>;

/* ---- Settings page (/admin/system-settings) ---- */
type SettingSource = "admin" | "env" | "default" | "unreadable";
type IntegrationStatus = "active" | "incomplete" | "off" | "not_configured" | "settings";
type SettingFieldKind =
  | "secret"
  | "multiline_secret"
  | "text"
  | "url"
  | "email"
  | "bool"
  | "number"
  | "integer"
  | "choice"
  | "model"
  | "provider";
export interface SettingField {
  key: string;
  label: string;
  help: string;
  kind: SettingFieldKind;
  required: boolean;
  restart_required: boolean;
  placeholder: string;
  choices: { value: string; label: string }[];
  env_var: string;
  source: SettingSource;
  cleared: boolean;
  /** Always null for secrets. */
  value: string | number | boolean | null;
  secret: { is_set: boolean; hint: string | null } | null;
  updated_at: string | null;
}
/**
 * One line of a connection test's `details`. The AI tester reports each
 * provider's own result (`provider` / `ok` / `message`); the local Whisper and
 * LiveKit testers report plain facts (`label` / `value`) with no verdict.
 */
export type ConnectionDetail =
  | { provider: string; ok: boolean; message: string; error_code?: string }
  | { label: string; value: string };
export interface IntegrationCheck {
  ok: boolean;
  message: string;
  latency_ms: number | null;
  checked_at: string;
  checked_by: string | null;
  used_unsaved_values: boolean;
  details?: ConnectionDetail[] | null;
}
/**
 * A read-only line under a card: what its saved values amount to right now
 * (e.g. the TTS card: which engine makes audio and which one stands in).
 */
export interface IntegrationFact {
  label: string;
  value: string;
  tone: "ok" | "warning" | "danger" | "neutral";
}
export interface IntegrationSettings {
  id: string;
  group: string;
  name: string;
  description: string;
  note: string;
  kind: "integration" | "settings";
  status: IntegrationStatus;
  status_label: string;
  toggle: { enabled: boolean; source: "admin" | "env" } | null;
  testable: boolean;
  restart_pending: string[];
  last_check: IntegrationCheck | null;
  facts: IntegrationFact[];
  fields: SettingField[];
}
interface SettingsGroup {
  id: string;
  label: string;
  description: string;
  integrations: IntegrationSettings[];
}
export interface SettingsPageData {
  groups: SettingsGroup[];
  restart_pending: { key: string; label: string }[];
  encryption_key_source: "env" | "derived";
  environment: { app_env: string; database: string };
  revision: number;
}
export type SettingChange =
  | { key: string; action: "set"; value?: unknown; secret?: string }
  | { key: string; action: "clear" | "reset" };
interface SettingsSaveResult {
  integration: IntegrationSettings;
  applied: Record<string, "live" | "restart">;
  message: string;
}
export type AiPurpose = "generation" | "reasoning";
export interface AiModelOption {
  id: string;
  display_name: string;
  provider: string;
  provider_name: string;
  /** On the rate card; otherwise charged at the (high) fallback rate. */
  priced: boolean;
  /** `live`: from the provider's own list; `suggested`: from the rate card. */
  source: "live" | "suggested";
  /** Can generate text through the app's adapters. */
  compatible: boolean;
  incompatible_reason: string | null;
  /** Purposes it suits (fast/cheap → generation, strong → reasoning). */
  recommended_for: AiPurpose[];
}
interface AiModelProvider {
  id: string;
  name: string;
  supported: boolean;
  enabled: boolean;
  key_configured: boolean;
  listing: "live" | "no_key" | "error" | "unsupported";
  message: string;
}
export interface AiTierModel {
  key: string;
  label: string;
  purpose: string;
  model: string;
  provider: string;
  provider_name: string;
  supported: boolean;
  provider_enabled: boolean;
  key_configured: boolean;
  priced: boolean;
  /** Price per 1M tokens used for this model (card or fallback). */
  rate: string;
  /** Found in the provider's live list; null when no live list was available. */
  listed: boolean | null;
  /** Why this model cannot be used with this provider, if it cannot. */
  problem: string | null;
}
export interface AiModelsData {
  tiers: AiTierModel[];
  providers: AiModelProvider[];
  models: AiModelOption[];
}
export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  latency_ms: number;
  details: ConnectionDetail[];
  used_unsaved_values: boolean;
}

/** PATCH /admin/users/{id} (`AdminUserUpdateRequest`): only these values are accepted. */
export interface AdminUserUpdate {
  role?: "member" | "tester";
  status?: "active" | "suspended";
  /** 2–40 characters. */
  nickname?: string;
  reason?: string;
}

export const adminApi = {
  // Dashboard
  metricsOverview: () => http.get<MetricsOverview>("/admin/metrics/overview"),
  metricsTimeseries: (metric: string, days: number) =>
    http.get<TimeseriesResponse>("/admin/metrics/timeseries", { metric, days }),
  deadWebhooks: () => http.get<OperationsQueuePage<AdminDeadWebhook>>("/admin/operations/webhooks"),
  stuckOutbox: () => http.get<AdminOutboxPage>("/admin/operations/outbox"),
  /** `ops:write`. 409 `operations.outbox_event_delivered` once it has been delivered. */
  retryOutbox: (eventId: string) =>
    http.post<AdminOutboxRetryResult>(`/admin/operations/outbox/${encodeURIComponent(eventId)}/retry`),
  metricsMonthlyRevenue: (months: number) =>
    http.get<MonthlyRevenueResponse>("/admin/metrics/monthly-revenue", { months }),

  // Users
  listUsers: (params: UserListParams) => http.get<Page<AdminUserSummary>>("/admin/users", params as Query),
  userDetail: (userId: string) => http.get<AdminUserDetail>(`/admin/users/${userId}`),
  updateUser: (userId: string, body: AdminUserUpdate) => http.patch<AdminUserSummary>(`/admin/users/${userId}`, body),
  createTester: () =>
    http.post<{
      user_id: string;
      email: string;
      nickname: string;
      name: string;
      password: string;
      role: string;
    }>("/admin/users/testers"),
  // Admin accounts
  listAdmins: () => http.get<{ items: AdminAccount[] }>("/admin/admins"),
  grantAdmin: (body: { email: string; admin_role: AdminTier; note?: string }) =>
    http.post<AdminAccount>("/admin/admins", body),
  updateAdmin: (userId: string, body: { admin_role: AdminTier; note?: string }) =>
    http.patch<AdminAccount>(`/admin/admins/${userId}`, body),
  revokeAdmin: (userId: string) => http.del<void>(`/admin/admins/${userId}`),

  // Audit
  listAuditLogs: (params: Query) => http.get<Page<AuditLogEntry>>("/admin/audit-logs", params),

  // Leagues
  listActiveLeagues: (params: Query) => http.get<AdminLeaguesPage>("/admin/leagues", params),
  lookupMemberLeague: (params: Query) => http.get<AdminMemberLookupPage>("/admin/leagues/member-lookup", params),
  listUnassignedMembers: (params: Query) => http.get<AdminUnassignedMembersPage>("/admin/leagues/unassigned", params),
  getLeague: (seasonId: string, groupId: string, params?: Query) =>
    http.get<AdminLeagueDetail>(
      `/admin/leagues/${encodeURIComponent(seasonId)}/${encodeURIComponent(groupId)}`,
      params,
    ),

  // Commerce
  listSubscriptions: (params: Query) => http.get<AdminSubscriptionsPage>("/admin/commerce/subscriptions", params),
  listInvoices: (params: Query) => http.get<Page<AdminInvoiceRow>>("/admin/commerce/invoices", params),
  listPayments: (params: Query) => http.get<Page<AdminPaymentRow>>("/admin/commerce/payments", params),
  refundPayment: (paymentId: string, body: AdminRefundRequest) =>
    http.post<AdminRefundResult>(`/admin/commerce/payments/${encodeURIComponent(paymentId)}/refund`, body),
  reconcileRefund: (paymentId: string) =>
    http.post<AdminRefundReconcileResult>(`/admin/commerce/payments/${encodeURIComponent(paymentId)}/refund/reconcile`),
  invoiceRetryEligibility: (invoiceId: string) =>
    http.get<AdminRetryEligibility>(`/admin/commerce/invoices/${encodeURIComponent(invoiceId)}/retry-eligibility`),
  retryInvoice: (invoiceId: string) =>
    http.post<AdminRetryResult>(`/admin/commerce/invoices/${encodeURIComponent(invoiceId)}/retry`),

  // Plans
  /** The monthly and yearly plans, then older plans still renewing. */
  listPlans: () => http.get<PlanList>("/admin/subscriptions/plans"),
  updatePlan: (planId: string, body: PlanUpdate) => http.patch<Plan>(`/admin/subscriptions/plans/${planId}`, body),

  // Coupons
  listCouponBatches: (params: Query) =>
    http.get<{ items: CouponBatch[]; total: number; limit: number; offset: number }>("/admin/coupons/batches", params),
  generateCouponBatch: (body: { name: string; duration_days: number; quantity: number; valid_until?: string | null }) =>
    http.post<{ batch: CouponBatch; generated: number; sample_codes: string[] }>("/admin/coupons/batches", body),
  revokeCouponBatch: (batchId: string) => http.post<CouponBatch>(`/admin/coupons/batches/${batchId}/revoke`),
  searchCoupons: (params: Query) =>
    http.get<{ items: CouponRow[]; total: number; limit: number; offset: number }>("/admin/coupons", params),
  revokeCoupon: (couponId: string) => http.post<CouponRow>(`/admin/coupons/${couponId}/revoke`),

  // Banners — served at /admin/home-cards: ad blockers block request URLs
  // that say "banner".
  listBanners: () => http.get<{ items: AdminBanner[] }>("/admin/home-cards"),
  createBanner: (body: AdminBannerWrite & { image_url: string }) => http.post<AdminBanner>("/admin/home-cards", body),
  updateBanner: (bannerId: string, body: AdminBannerWrite) =>
    http.patch<AdminBanner>(`/admin/home-cards/${bannerId}`, body),
  reorderBanners: (bannerIds: string[]) =>
    http.post<{ items: AdminBanner[] }>("/admin/home-cards/reorder", {
      banner_ids: bannerIds,
    }),
  deleteBanner: (bannerId: string) => http.del<void>(`/admin/home-cards/${bannerId}`),

  // Media
  uploadMedia: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return http.upload<{ key: string; url: string; bytes: number }>("/admin/media", form);
  },

  // Courses / lectures
  listCourses: (trackId?: string) => http.get<{ items: AdminCourse[] }>("/admin/courses", { track_id: trackId }),
  // A new course goes to the end of its track; order is changed by reordering.
  createCourse: (body: AdminCourseWrite & { track_id: string; title: string }) =>
    http.post<AdminCourse>("/admin/courses", body),
  updateCourse: (courseId: string, body: AdminCourseWrite) =>
    http.patch<AdminCourse>(`/admin/courses/${courseId}`, body),
  deleteCourse: (courseId: string) => http.del<void>(`/admin/courses/${courseId}`),
  /** Sets a track's course order: the ids given come first, in that order. */
  reorderCourses: (trackId: string, courseIds: string[]) =>
    http.post<{ items: AdminCourse[] }>("/admin/courses/reorder", { track_id: trackId, course_ids: courseIds }),
  reorderSeries: (courseId: string, seriesIds: string[]) =>
    http.post<{ items: AdminSeries[] }>(`/admin/courses/${courseId}/series/reorder`, { series_ids: seriesIds }),
  reorderSeriesLectures: (seriesId: string, lectureIds: string[]) =>
    http.post<{ items: AdminLecture[] }>(`/admin/series/${seriesId}/lectures/reorder`, { lecture_ids: lectureIds }),
  // Series: a course's rows of lessons, each with its own thumbnail.
  listSeries: (courseId: string) => http.get<{ items: AdminSeries[] }>(`/admin/courses/${courseId}/series`),
  createSeries: (courseId: string, body: AdminSeriesWrite & { title: string }) =>
    http.post<AdminSeries>(`/admin/courses/${courseId}/series`, body),
  updateSeries: (seriesId: string, body: AdminSeriesWrite) =>
    http.patch<AdminSeries>(`/admin/series/${seriesId}`, body),
  deleteSeries: (seriesId: string) => http.del<void>(`/admin/series/${seriesId}`),
  listLectures: (params: Query) => http.get<Page<AdminLecture>>("/admin/lectures", params),
  /** One lecture with its place in its series; 404 (`lecture_not_found`) for an unknown id. */
  getLecture: (lectureId: string) => http.get<AdminLectureDetail>(`/admin/lectures/${lectureId}`),
  // A lecture is always a video and its length is read from the video, so
  // neither kind nor duration is ever sent (the server refuses both). Its
  // course and track come from the series it is filed under.
  createLecture: (body: AdminLectureFields & { series_id: string; title: string }) =>
    http.post<AdminLecture>("/admin/lectures", body),
  updateLecture: (lectureId: string, body: AdminLectureFields) =>
    http.patch<AdminLecture>(`/admin/lectures/${lectureId}`, body),
  deleteLecture: (lectureId: string) => http.del<void>(`/admin/lectures/${lectureId}`),
  // Checkpoints: where the player pauses for a conversation / TOPIK modal.
  listCheckpoints: (lectureId: string) => http.get<AdminCheckpointList>(`/admin/lectures/${lectureId}/checkpoints`),
  createCheckpoint: (lectureId: string, body: AdminCheckpointWrite) =>
    http.post<AdminCheckpoint>(`/admin/lectures/${lectureId}/checkpoints`, body),
  replaceCheckpoint: (lectureId: string, checkpointId: string, body: AdminCheckpointWrite) =>
    http.put<AdminCheckpoint>(`/admin/lectures/${lectureId}/checkpoints/${checkpointId}`, body),
  deleteCheckpoint: (lectureId: string, checkpointId: string) =>
    http.del<void>(`/admin/lectures/${lectureId}/checkpoints/${checkpointId}`),
  /** The MP3 of a checkpoint's own listening question; checked and measured like a bank question's. */
  uploadCheckpointAudio: (lectureId: string, checkpointId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return http.upload<AdminCheckpoint>(`/admin/lectures/${lectureId}/checkpoints/${checkpointId}/audio`, form, {
      method: "PUT",
    });
  },
  removeCheckpointAudio: (lectureId: string, checkpointId: string) =>
    http.del<AdminCheckpoint>(`/admin/lectures/${lectureId}/checkpoints/${checkpointId}/audio`),
  listLectureVideos: (lectureId: string) =>
    http.get<{ lecture_id: string; items: AdminLectureVideo[] }>(`/admin/lectures/${lectureId}/videos`),
  // Provision a direct (browser → Cloudflare) resumable upload session. The
  // backend returns a one-time upload URL; our Cloudflare token never leaves it.
  createVideoUploadSession: (
    lectureId: string,
    body: {
      filename: string;
      file_size_bytes: number;
      content_type: string;
      /** Length the browser read from the file; the provider's measurement replaces it. */
      duration_seconds?: number;
    },
  ) => http.post<UploadSession>(`/admin/lectures/${lectureId}/video/upload-session`, body),
  /** Send the file for an `api`-protocol session (the offline provider). */
  sendOfflineVideoFile: (videoId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return http.upload<AdminLectureVideo>(`/admin/lectures/videos/${videoId}/file`, form, { method: "PUT" });
  },
  /** Signed URL to play the lecture's ready video in the checkpoint editor. */
  previewLectureVideo: (lectureId: string) =>
    http.get<{ video_id: string; url: string; duration_seconds: number; expires_at: string }>(
      `/admin/lectures/${lectureId}/video/playback`,
    ),
  refreshLectureVideo: (videoId: string) => http.post<AdminLectureVideo>(`/admin/lectures/videos/${videoId}/refresh`),
  /** Answers with the soft-deleted video (200), not an empty 204. */
  deleteLectureVideo: (videoId: string) => http.del<AdminLectureVideo>(`/admin/lectures/videos/${videoId}`),

  // Sentences
  listSentences: (params: Query) => http.get<Page<AdminSentence>>("/admin/sentences", params),
  /** `labels`: Korean names of the topics the curriculum defines; others show as their code. */
  sentenceTopics: () => http.get<{ topics: string[]; labels?: Record<string, string> }>("/admin/sentences/topics"),
  createSentence: (body: AdminSentenceCreate) => http.post<AdminSentence>("/admin/sentences", body),
  createSentencesBatch: (items: Record<string, unknown>[]) =>
    http.post<{ created: number; items: AdminSentence[] }>("/admin/sentences/batch", {
      items,
    }),
  /** Per-row check of an upload; saves nothing. */
  checkSentencesBatch: (items: Record<string, unknown>[]) =>
    http.post<BulkCheckResult>("/admin/sentences/batch/check", { items }),
  updateSentence: (sentenceId: string, body: AdminSentenceWrite) =>
    http.patch<AdminSentence>(`/admin/sentences/${sentenceId}`, body),
  deleteSentence: (sentenceId: string) => http.del<void>(`/admin/sentences/${sentenceId}`),

  // Quizzes
  listQuizzes: (params: Query) =>
    http.get<{ items: AdminQuiz[]; total: number; limit: number; offset: number }>("/admin/quizzes", params),
  createQuiz: (body: AdminQuizWrite) => http.post<AdminQuiz>("/admin/quizzes", body),
  createQuizzesBatch: (items: Record<string, unknown>[]) =>
    http.post<{ created: number; items: AdminQuiz[] }>("/admin/quizzes/batch", {
      items,
    }),
  /** Per-row check of an upload; saves nothing. */
  checkQuizzesBatch: (items: Record<string, unknown>[]) =>
    http.post<BulkCheckResult>("/admin/quizzes/batch/check", { items }),
  replaceQuiz: (quizId: string, body: AdminQuizWrite) => http.put<AdminQuiz>(`/admin/quizzes/${quizId}`, body),
  /** A listening question's MP3 (what members hear). */
  // The server checks the file is a decodable MP3 and sets the audio length
  // from the decoded audio; a rejected file comes back as a 422 message.
  uploadQuizAudio: (quizId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return http.upload<AdminQuiz>(`/admin/quizzes/${quizId}/audio`, form, { method: "PUT" });
  },
  deleteQuiz: (quizId: string) => http.del<void>(`/admin/quizzes/${quizId}`),

  // Content cleanup (super-admin only; destructive bulk reset)
  previewSentenceCleanup: () => http.get<SentenceCleanupCounts>("/admin/content/sentences/cleanup-preview"),
  clearSentences: () =>
    http.del<{ success: boolean; deleted: SentenceCleanupCounts }>("/admin/content/sentences", {
      body: { confirmation: "DELETE_ALL_SENTENCES" },
    }),
  previewTopikCleanup: () => http.get<TopikCleanupCounts>("/admin/content/topik-questions/cleanup-preview"),
  clearTopik: () =>
    http.del<{ success: boolean; deleted: TopikCleanupCounts }>("/admin/content/topik-questions", {
      body: { confirmation: "DELETE_ALL_TOPIK_QUESTIONS" },
    }),

  // Generated content
  listGenerated: (params: Query) => http.get<Page<GeneratedSummary>>("/admin/generated-content", params),
  getGenerated: (contentId: string) => http.get<GeneratedDetail>(`/admin/generated-content/${contentId}`),
  reviewGenerated: (contentId: string, body: { review_status: "approved" | "rejected" | "pending"; note?: string }) =>
    http.post<GeneratedDetail>(`/admin/generated-content/${contentId}/review`, body),
  deleteGenerated: (contentId: string) => http.del<void>(`/admin/generated-content/${contentId}`),

  // Support
  listFaqs: () => http.get<{ items: AdminFaq[] }>("/admin/support/faqs"),
  createFaq: (body: AdminFaqBody & { category: string; translations: FaqTranslation[] }) =>
    http.post<AdminFaq>("/admin/support/faqs", body),
  updateFaq: (faqId: string, body: AdminFaqBody) => http.patch<AdminFaq>(`/admin/support/faqs/${faqId}`, body),
  deleteFaq: (faqId: string) => http.del<void>(`/admin/support/faqs/${faqId}`),
  /** Sets the order of one category's FAQs. */
  reorderFaqs: (category: string, faqIds: string[]) =>
    http.post<{ items: AdminFaq[] }>("/admin/support/faqs/reorder", { category, faq_ids: faqIds }),
  reorderNotices: (noticeIds: string[]) =>
    http.post<{ items: AdminNotice[] }>("/admin/support/notices/reorder", { notice_ids: noticeIds }),
  deleteFaqTranslation: (faqId: string, locale: string) =>
    http.del<AdminFaq>(`/admin/support/faqs/${faqId}/translations/${locale}`),
  listNotices: () => http.get<{ items: AdminNotice[] }>("/admin/support/notices"),
  // A new notice goes to the end of the list; order is changed by reordering.
  createNotice: (body: { translations: NoticeTranslation[]; pinned?: boolean; published?: boolean }) =>
    http.post<AdminNotice>("/admin/support/notices", body),
  updateNotice: (
    noticeId: string,
    body: {
      translations?: NoticeTranslation[];
      pinned?: boolean;
      published?: boolean;
    },
  ) => http.patch<AdminNotice>(`/admin/support/notices/${noticeId}`, body),
  deleteNotice: (noticeId: string) => http.del<void>(`/admin/support/notices/${noticeId}`),
  deleteNoticeTranslation: (noticeId: string, locale: string) =>
    http.del<AdminNotice>(`/admin/support/notices/${noticeId}/translations/${locale}`),

  // Notifications
  /** Queues a broadcast; the server delivers it in the background (202, or 200 for a key it already has). */
  createBroadcast: (body: BroadcastJobCreate) => http.post<BroadcastJob>("/admin/notifications/broadcasts", body),
  listBroadcasts: (params: { limit?: number; offset?: number }) =>
    http.get<{ items: BroadcastJob[]; total: number }>("/admin/notifications/broadcasts", params),
  getBroadcast: (jobId: string) =>
    http.get<BroadcastJobDetail>(`/admin/notifications/broadcasts/${encodeURIComponent(jobId)}`),
  cancelBroadcast: (jobId: string) =>
    http.post<BroadcastJob>(`/admin/notifications/broadcasts/${encodeURIComponent(jobId)}/cancel`),
  retryBroadcast: (jobId: string) =>
    http.post<BroadcastJob>(`/admin/notifications/broadcasts/${encodeURIComponent(jobId)}/retry`),
  getDailyReminder: () => http.get<DailyReminderSettings>("/admin/notifications/daily-reminder"),
  updateDailyReminder: (body: { daily_reminder_time: string }) =>
    http.put<DailyReminderSettings>("/admin/notifications/daily-reminder", body),

  // Settings page: integrations and server settings. Secrets travel only
  // under `secret` / `secrets`, which the audit trail redacts.
  systemSettings: () => http.get<SettingsPageData>("/admin/system-settings"),
  aiModels: (refresh = false) =>
    http.get<AiModelsData>("/admin/system-settings/models", refresh ? { refresh: "true" } : undefined),
  saveIntegration: (integrationId: string, body: { changes: SettingChange[]; enabled?: boolean }) =>
    http.put<SettingsSaveResult>(`/admin/system-settings/integrations/${integrationId}`, body),
  testIntegration: (
    integrationId: string,
    body: { values?: Record<string, unknown>; secrets?: Record<string, string> } = {},
  ) => http.post<ConnectionTestResult>(`/admin/system-settings/integrations/${integrationId}/test`, body),
};
