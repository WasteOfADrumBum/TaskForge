import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/auth/ProtectedRoute';
import { ToastProvider } from '@onesmall/ui';
import { ToastBridge } from './components/ui/toaster';

const LandingPage = lazy(() => import('./pages/LandingPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'));
const OAuthCallbackPage = lazy(() => import('./pages/OAuthCallbackPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const AppShell = lazy(() => import('./components/layout/AppShell'));
const CommandCenterPage = lazy(() => import('./pages/CommandCenterPage'));
const WorkPage = lazy(() => import('./pages/WorkPage'));
const ProjectsPage = lazy(() => import('./pages/ProjectsPage'));
const ProjectDetailPage = lazy(() => import('./pages/ProjectDetailPage'));
const WorkforcePage = lazy(() => import('./pages/WorkforcePage'));
const AgentDetailPage = lazy(() => import('./pages/AgentDetailPage'));
const RunActivityPage = lazy(() => import('./pages/RunActivityPage'));
const RunDetailPage = lazy(() => import('./pages/RunDetailPage'));
const KnowledgePage = lazy(() => import('./pages/KnowledgePage'));
const KnowledgeDetailPage = lazy(() => import('./pages/KnowledgeDetailPage'));
const AskPage = lazy(() => import('./pages/AskPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const ProgressPage = lazy(() => import('./pages/ProgressPage'));
const ReviewsPage = lazy(() => import('./pages/ReviewsPage'));
const GoalsPage = lazy(() => import('./pages/GoalsPage'));
const CareerPage = lazy(() => import('./pages/CareerPage'));
const LearningPage = lazy(() => import('./pages/LearningPage'));
const BrandPage = lazy(() => import('./pages/BrandPage'));

// Public: `/` (landing), `/login`, `/register`, `/forgot-password`, `/reset-password`.
// Authenticated, inside the app shell: `/home` (Command Center), `/work` (tasks),
// `/work/projects`, `/work/projects/:id`, `/workforce` (Agent Registry), `/workforce/:id`,
// `/workforce/runs`, `/workforce/runs/:id`, `/knowledge`, `/knowledge/ask` (Ask TaskForge),
// `/knowledge/:id`, `/progress` (Phase 5 progress analytics), `/reviews` (daily and weekly reviews), `/goals`, `/career` (skills, saved jobs and skill gaps), `/learning` (learning roadmap), `/brand` (Brand Studio), `/settings`.
export const AppRoutes = () => (
  <Suspense fallback={<div>Loading...</div>}>
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/oauth/callback" element={<OAuthCallbackPage />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/home" element={<CommandCenterPage />} />
          <Route path="/work" element={<WorkPage />} />
          <Route path="/work/projects" element={<ProjectsPage />} />
          <Route path="/work/projects/:id" element={<ProjectDetailPage />} />
          <Route path="/workforce" element={<WorkforcePage />} />
          <Route path="/workforce/runs" element={<RunActivityPage />} />
          <Route path="/workforce/runs/:id" element={<RunDetailPage />} />
          <Route path="/workforce/:id" element={<AgentDetailPage />} />
          <Route path="/knowledge" element={<KnowledgePage />} />
          <Route path="/knowledge/ask" element={<AskPage />} />
          <Route path="/knowledge/:id" element={<KnowledgeDetailPage />} />
          <Route path="/progress" element={<ProgressPage />} />
          <Route path="/reviews" element={<ReviewsPage />} />
          <Route path="/goals" element={<GoalsPage />} />
          <Route path="/career" element={<CareerPage />} />
          <Route path="/learning" element={<LearningPage />} />
          <Route path="/brand" element={<BrandPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  </Suspense>
);

const App = () => {
  return (
    <Router>
      <ToastProvider placement="bottom-right" label="Notifications">
        <ToastBridge />
        <AppRoutes />
      </ToastProvider>
    </Router>
  );
};

export default App;
