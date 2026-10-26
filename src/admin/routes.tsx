import { Navigate, Route, createRoutesFromElements } from "react-router-dom";
import { Compass } from "lucide-react";
import { AdminLayout } from "./components/Layout";
import { EmptyState } from "./components/kit";
import { HomeRoute, RequireAdmin, RequireScope } from "./components/RouteGates";
import { LoginPage } from "./pages/Login";
import { InsightsShell } from "./components/insights";
import { PageError, ShellError } from "./components/RouteError";
import { lazyPage } from "./lazyPage";

const UsersPage = lazyPage(() => import("./pages/Users"), "UsersPage");
const UserDetailPage = lazyPage(() => import("./pages/UserDetail"), "UserDetailPage");
const AdminsPage = lazyPage(() => import("./pages/Admins"), "AdminsPage");
const AuditLogsPage = lazyPage(() => import("./pages/AuditLogs"), "AuditLogsPage");
const LeaguesPage = lazyPage(() => import("./pages/Leagues"), "LeaguesPage");
const LeagueDetailPage = lazyPage(() => import("./pages/Leagues"), "LeagueDetailPage");
const UnassignedMembersPage = lazyPage(() => import("./pages/Leagues"), "UnassignedMembersPage");
const PlansPage = lazyPage(() => import("./pages/Plans"), "PlansPage");
const CouponsPage = lazyPage(() => import("./pages/Coupons"), "CouponsPage");
const SubscriptionsPage = lazyPage(() => import("./pages/Subscriptions"), "SubscriptionsPage");
const PaymentsPage = lazyPage(() => import("./pages/Payments"), "PaymentsPage");
const OperationsPage = lazyPage(() => import("./pages/Operations"), "OperationsPage");
// NOTE: the banner-management page lives in pages/homeCards (via
// HomeCards.tsx) — in dev mode every source file is a browser-visible URL, and
// a path containing "banner" gets blocked by common adblocker lists, which
// kills the whole module graph.
const BannersPage = lazyPage(() => import("./pages/HomeCards"), "BannersPage");
const NoticesPage = lazyPage(() => import("./pages/Notices"), "NoticesPage");
const FaqsPage = lazyPage(() => import("./pages/Faqs"), "FaqsPage");
const NotificationsPage = lazyPage(() => import("./pages/Notifications"), "NotificationsPage");
const NotificationSettingsPage = lazyPage(() => import("./pages/NotificationSettings"), "NotificationSettingsPage");
const CoursesPage = lazyPage(() => import("./pages/Courses"), "CoursesPage");
const LecturesPage = lazyPage(() => import("./pages/Lectures"), "LecturesPage");
const LectureWorkspacePage = lazyPage(() => import("./pages/LectureWorkspace"), "LectureWorkspacePage");
const SentencesPage = lazyPage(() => import("./pages/Sentences"), "SentencesPage");
const QuizzesPage = lazyPage(() => import("./pages/Quizzes"), "QuizzesPage");
const AiContentPage = lazyPage(() => import("./pages/AiContent"), "AiContentPage");
const LearningOverviewPage = lazyPage(() => import("./pages/learning/Overview"), "LearningOverviewPage");
const LearnersPage = lazyPage(() => import("./pages/learning/Learners"), "LearnersPage");
const LearnerDetailPage = lazyPage(() => import("./pages/learning/LearnerDetail"), "LearnerDetailPage");
const ProficiencyLearnersPage = lazyPage(() => import("./pages/learning/Proficiency"), "ProficiencyLearnersPage");
const ProficiencyDetailPage = lazyPage(() => import("./pages/learning/ProficiencyDetail"), "ProficiencyDetailPage");
const ProficiencyPolicyPage = lazyPage(() => import("./pages/learning/ProficiencyPolicy"), "ProficiencyPolicyPage");
const CohortsPage = lazyPage(() => import("./pages/learning/Cohorts"), "CohortsPage");
const ContentQualityPage = lazyPage(() => import("./pages/learning/ContentQuality"), "ContentQualityPage");
const RecommendationsPage = lazyPage(() => import("./pages/learning/Recommendations"), "RecommendationsPage");
const AiOpsPage = lazyPage(() => import("./pages/learning/AiOps"), "AiOpsPage");
const DataHealthPage = lazyPage(() => import("./pages/learning/DataHealth"), "DataHealthPage");
const CatalogImportPage = lazyPage(() => import("./pages/CatalogImport"), "CatalogImportPage");
const SystemSettingsPage = lazyPage(() => import("./pages/SystemSettings"), "SystemSettingsPage");
const SpeechTestPage = lazyPage(() => import("./pages/speech/SpeechTestPage"), "SpeechTestPage");

// The portal's routes: App.tsx mounts them in the browser router, the tests in
// a memory router.
export const adminRoutes = createRoutesFromElements(
  <>
    <Route path="/login" element={<LoginPage />} errorElement={<ShellError />} />
    <Route
      element={
        <RequireAdmin>
          <AdminLayout />
        </RequireAdmin>
      }
      errorElement={<ShellError />}
    >
      {/* Pathless, so a page's crash renders inside the layout's outlet: the
          sidebar and logout stay usable, and leaving the page clears it. */}
      <Route errorElement={<PageError />}>
        <Route path="/" element={<HomeRoute />} />
        <Route
          path="/users"
          element={
            <RequireScope scope="users:read">
              <UsersPage />
            </RequireScope>
          }
        />
        <Route
          path="/users/:userId"
          element={
            <RequireScope scope="users:read">
              <UserDetailPage />
            </RequireScope>
          }
        />
        <Route
          path="/leagues"
          element={
            <RequireScope scope="users:read">
              <LeaguesPage />
            </RequireScope>
          }
        />
        <Route
          path="/leagues/unassigned"
          element={
            <RequireScope scope="users:read">
              <UnassignedMembersPage />
            </RequireScope>
          }
        />
        <Route
          path="/leagues/:seasonId/:groupId"
          element={
            <RequireScope scope="users:read">
              <LeagueDetailPage />
            </RequireScope>
          }
        />
        <Route
          path="/courses"
          element={
            <RequireScope scope="content:read">
              <CoursesPage />
            </RequireScope>
          }
        />
        <Route
          path="/lectures"
          element={
            <RequireScope scope="content:read">
              <LecturesPage />
            </RequireScope>
          }
        />
        <Route
          path="/lectures/:lectureId"
          element={
            <RequireScope scope="content:read">
              <LectureWorkspacePage />
            </RequireScope>
          }
        />
        <Route
          path="/sentences"
          element={
            <RequireScope scope="content:read">
              <SentencesPage />
            </RequireScope>
          }
        />
        <Route
          path="/quizzes"
          element={
            <RequireScope scope="content:read">
              <QuizzesPage />
            </RequireScope>
          }
        />
        <Route
          path="/ai-content"
          element={
            <RequireScope scope="content:read">
              <AiContentPage />
            </RequireScope>
          }
        />
        <Route
          path="/plans"
          element={
            <RequireScope scope="commerce:read">
              <PlansPage />
            </RequireScope>
          }
        />
        <Route
          path="/coupons"
          element={
            <RequireScope scope="commerce:read">
              <CouponsPage />
            </RequireScope>
          }
        />
        <Route
          path="/subscriptions"
          element={
            <RequireScope scope="commerce:read">
              <SubscriptionsPage />
            </RequireScope>
          }
        />
        <Route
          path="/payments"
          element={
            <RequireScope scope="commerce:read">
              <PaymentsPage />
            </RequireScope>
          }
        />
        {/* Not "/banners": a reload there requests a URL ad blockers block.
            The old address (a bookmark) still lands on the page. */}
        <Route
          path="/home-cards"
          element={
            <RequireScope scope="ops:read">
              <BannersPage />
            </RequireScope>
          }
        />
        <Route path="/banners" element={<Navigate to="/home-cards" replace />} />
        <Route
          path="/notices"
          element={
            <RequireScope scope="ops:read">
              <NoticesPage />
            </RequireScope>
          }
        />
        <Route
          path="/faqs"
          element={
            <RequireScope scope="ops:read">
              <FaqsPage />
            </RequireScope>
          }
        />
        <Route
          path="/notifications"
          element={
            <RequireScope scope="ops:write">
              <NotificationsPage />
            </RequireScope>
          }
        />
        {/* Each tab checks its own scope (webhooks/outbox: commerce:read, scoring: learners:read). */}
        <Route path="/operations" element={<OperationsPage />} />
        {/* ops:read, unlike the send page above: the reminder time is worth
            seeing for anyone who can read ops, and the form itself is what
            gates on ops:write. */}
        <Route
          path="/notification-settings"
          element={
            <RequireScope scope="ops:read">
              <NotificationSettingsPage />
            </RequireScope>
          }
        />
        {/* 학습 인사이트 pages (and 콘텐츠 업데이트) share one wrapper: card
            spacing, and the tabs that join related pages. */}
        <Route element={<InsightsShell />}>
          <Route
            path="/learning"
            element={
              <RequireScope scope="analytics:read">
                <LearningOverviewPage />
              </RequireScope>
            }
          />
          <Route
            path="/learning/learners"
            element={
              <RequireScope scope="learners:read">
                <LearnersPage />
              </RequireScope>
            }
          />
          <Route
            path="/learning/learners/:userId"
            element={
              <RequireScope scope="learners:read">
                <LearnerDetailPage />
              </RequireScope>
            }
          />
          <Route
            path="/learning/proficiency"
            element={
              <RequireScope scope="learners:read">
                <ProficiencyLearnersPage />
              </RequireScope>
            }
          />
          <Route
            path="/learning/proficiency/:userId"
            element={
              <RequireScope scope="learners:read">
                <ProficiencyDetailPage />
              </RequireScope>
            }
          />
          <Route
            path="/learning/proficiency-policy"
            element={
              <RequireScope scope="analytics:read">
                <ProficiencyPolicyPage />
              </RequireScope>
            }
          />
          <Route
            path="/learning/cohorts"
            element={
              <RequireScope scope="analytics:read">
                <CohortsPage />
              </RequireScope>
            }
          />
          <Route
            path="/learning/content"
            element={
              <RequireScope scope="content:read">
                <ContentQualityPage />
              </RequireScope>
            }
          />
          <Route
            path="/learning/recommendations"
            element={
              <RequireScope scope="analytics:read">
                <RecommendationsPage />
              </RequireScope>
            }
          />
          <Route
            path="/learning/ai"
            element={
              <RequireScope scope="ai:read">
                <AiOpsPage />
              </RequireScope>
            }
          />
          <Route
            path="/learning/data-health"
            element={
              <RequireScope scope="ops:read">
                <DataHealthPage />
              </RequireScope>
            }
          />
          <Route
            path="/content-updates"
            element={
              <RequireScope scope="admins:manage">
                <CatalogImportPage />
              </RequireScope>
            }
          />
          {/* The page's old address, from bookmarks and earlier docs. */}
          <Route path="/catalog-import" element={<Navigate to="/content-updates" replace />} />
        </Route>
        <Route
          path="/settings"
          element={
            <RequireScope scope="settings:read">
              <SystemSettingsPage />
            </RequireScope>
          }
        />
        <Route
          path="/speech-test"
          element={
            <RequireScope scope="settings:read">
              <SpeechTestPage />
            </RequireScope>
          }
        />
        <Route
          path="/audit-logs"
          element={
            <RequireScope scope="audit:read">
              <AuditLogsPage />
            </RequireScope>
          }
        />
        <Route
          path="/admins"
          element={
            <RequireScope scope="admins:manage">
              <AdminsPage />
            </RequireScope>
          }
        />
        <Route
          path="*"
          element={<EmptyState icon={<Compass size={28} strokeWidth={1.75} />} title="페이지를 찾을 수 없습니다" />}
        />
      </Route>
    </Route>
  </>,
);
