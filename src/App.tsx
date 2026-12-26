import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router';
import { LoaderCircle } from 'lucide-react';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { ChatProvider } from './chat/ChatProvider';
import { ToastProvider } from './components/Toast';
import { Sidebar } from './components/Sidebar';
import { ChatView } from './components/ChatView';
import { AuthPage } from './pages/AuthPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { SettingsPage } from './pages/SettingsPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { ConfirmPage } from './pages/ConfirmPage';
import { AdminPage } from './pages/AdminPage';
import { GamesPage } from './pages/GamesPage';
import { PendingPage } from './pages/PendingPage';
import { APP_NAME } from './lib/config';
import { NativeBridge } from './components/NativeBridge';
import { Logo } from './components/Logo';
import { tr, useLang } from './lib/i18n';

export function App() {
  const lang = useLang();
  return (
    <ToastProvider>
      <AuthProvider>
        {/* A new language redraws every screen. */}
        <BrowserRouter key={lang}>
          <NativeBridge />
          <Routes>
            <Route path="/login" element={<SignedOutOnly><AuthPage /></SignedOutOnly>} />
            <Route path="/join/:code" element={<JoinRedirect />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/auth/confirm" element={<ConfirmPage />} />
            <Route element={<RequireAuth><ChatProvider><AppLayout /></ChatProvider></RequireAuth>}>
              <Route index element={<NoChatSelected />} />
              <Route path="c/:conversationId" element={<ChatView />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="admin" element={<AdminPage />} />
              <Route path="games" element={<GamesPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

/** Personal invite links look like /join/EMIL-7K2Q9A. */
function JoinRedirect() {
  const { code = '' } = useParams();
  return <Navigate to={`/login?invite=${encodeURIComponent(code)}`} replace />;
}

function Splash() {
  return (
    <div className="flex h-full items-center justify-center">
      <LoaderCircle className="size-6 animate-spin text-zinc-400" aria-label={tr('Loading')} />
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { session, profile, loading, recovering } = useAuth();
  if (loading) return <Splash />;
  if (recovering) return <Navigate to="/reset-password" replace />;
  if (!session) return <Navigate to="/login" replace />;
  if (profile?.pending_since) return <PendingPage />;
  return children;
}

function SignedOutOnly({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) return <Splash />;
  if (session) return <Navigate to="/" replace />;
  return children;
}

/** Two panes on desktop; on phones, the list and the chat take turns. */
function AppLayout() {
  const { pathname } = useLocation();
  const onList = pathname === '/';
  return (
    <div className="flex h-full overflow-hidden">
      <div className={`w-full shrink-0 border-zinc-200 md:block md:w-80 md:border-r lg:w-96 dark:border-zinc-800 ${onList ? 'block' : 'hidden'}`}>
        <Sidebar />
      </div>
      <main className={`min-w-0 flex-1 md:flex ${onList ? 'hidden' : 'flex'}`}>
        <Outlet />
      </main>
    </div>
  );
}

function NoChatSelected() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-zinc-50 text-center dark:bg-zinc-900/40">
      <Logo className="size-16" />
      <h2 className="text-lg font-semibold">{APP_NAME}</h2>
      <p className="max-w-xs text-sm text-zinc-500">{tr('Pick a conversation on the left, or start a new one.')}</p>
    </div>
  );
}
