import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { Spinner } from './components/ui/Spinner.jsx';
import ProtectedRoute from './auth/ProtectedRoute.jsx';
import AppShell from './layouts/AppShell.jsx';
import { NAV_ITEMS } from './config/navigation.js';
import LoginPage from './pages/LoginPage.jsx';
import ChangePasswordPage from './pages/ChangePasswordPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import StudentsPage from './pages/StudentsPage.jsx';
import ProfilePage from './pages/student/ProfilePage.jsx';
import DocumentsPage from './pages/student/DocumentsPage.jsx';
import OpportunitiesPage from './pages/student/OpportunitiesPage.jsx';
import MyMarksPage from './pages/student/MyMarksPage.jsx';
import UsersPage from './pages/staff/UsersPage.jsx';
import ReviewQueuePage from './pages/staff/ReviewQueuePage.jsx';
import AssignmentsPage from './pages/staff/AssignmentsPage.jsx';
import DeadlinesPage from './pages/staff/DeadlinesPage.jsx';
import MarksPage from './pages/staff/MarksPage.jsx';
import MarkingPolicyPage from './pages/staff/MarkingPolicyPage.jsx';
// The charts library is big, so the analytics page is only downloaded when someone opens it.
const AnalyticsPage = lazy(() => import('./pages/staff/AnalyticsPage.jsx'));
import AuditLogPage from './pages/staff/AuditLogPage.jsx';
import ComingSoonPage from './pages/ComingSoonPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import SiteEvaluationPage from './pages/site/SiteEvaluationPage.jsx';

// Pages that are already built. Menu items without one show "arrives in Step N".
const PAGES = {
  '/': DashboardPage,
  '/students': StudentsPage,
  '/profile': ProfilePage,
  '/documents': DocumentsPage,
  '/opportunities': OpportunitiesPage,
  '/my-marks': MyMarksPage,
  '/reviews': ReviewQueuePage,
  '/assignments': AssignmentsPage,
  '/marks': MarksPage,
  '/deadlines': DeadlinesPage,
  '/users': UsersPage,
  '/marking-policy': MarkingPolicyPage,
  '/analytics': AnalyticsPage,
  '/audit': AuditLogPage,
};

export default function App() {
  return (
    <Routes>
      {/* Public */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/evaluate/:token" element={<SiteEvaluationPage />} />

      {/* Logged in, password may still be temporary */}
      <Route element={<ProtectedRoute />}>
        <Route path="/change-password" element={<ChangePasswordPage />} />
      </Route>

      {/* Logged in: every menu item is a route guarded by the same permissions as its menu entry */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          {NAV_ITEMS.map((item) => {
            const Page = PAGES[item.path];
            return (
              <Route key={item.path} element={<ProtectedRoute permissions={item.permissions} />}>
                <Route path={item.path} element={Page ? (
                    <Suspense fallback={<Spinner />}>
                      <Page />
                    </Suspense>
                  ) : (
                    <ComingSoonPage title={item.label} step={item.step} />
                  )} />
              </Route>
            );
          })}
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
