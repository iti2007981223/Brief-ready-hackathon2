/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy } from 'react';
import { ArrowLeft, Compass, Home } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { ToastContainer } from './components/ToastContainer';
import { WalkthroughGuide } from './components/WalkthroughGuide';
import { AppProvider } from './contexts/AppContext';
import { RouterProvider, useRouter } from './lib/router';
import { LandingPage } from './pages/LandingPage';

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const NewBriefPage = lazy(() =>
  import('./pages/NewBriefPage').then((m) => ({ default: m.NewBriefPage }))
);
const BriefEditorPage = lazy(() =>
  import('./pages/BriefEditorPage').then((m) => ({ default: m.BriefEditorPage }))
);
const ClientSharePage = lazy(() =>
  import('./pages/ClientSharePage').then((m) => ({ default: m.ClientSharePage }))
);

function NotFoundView() {
  const { navigate } = useRouter();
  return (
    <div className="max-w-lg mx-auto px-5 py-24 text-center space-y-5">
      <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
        <Compass className="w-6 h-6" />
      </div>
      <div className="space-y-2">
        <p className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
          404 · PAGE NOT FOUND
        </p>
        <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-slate-100">
          We couldn&apos;t find that page
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          The route you requested doesn&apos;t exist or may have moved. Head back to your
          workspace to manage your briefs.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Workspace
        </button>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
        >
          <Home className="w-4 h-4" />
          Home
        </button>
      </div>
    </div>
  );
}

function AppShell() {
  const { route } = useRouter();

  const renderRoute = () => {
    switch (route.page) {
      case 'landing':
        return <LandingPage />;
      case 'dashboard':
        return <DashboardPage />;
      case 'new':
        return <NewBriefPage />;
      case 'brief':
        return <BriefEditorPage briefId={route.id ?? ''} />;
      case 'share':
        return <ClientSharePage shareId={route.id ?? ''} />;
      default:
        return <NotFoundView />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 transition-colors duration-200">
      <Navbar />
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="max-w-5xl mx-auto px-5 py-16 space-y-4">
              <div className="h-7 w-48 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="h-52 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
            </div>
          }
        >
          {renderRoute()}
        </Suspense>
      </main>
      <Footer />
      <ToastContainer />
      <WalkthroughGuide />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RouterProvider>
        <AppProvider>
          <AppShell />
        </AppProvider>
      </RouterProvider>
    </ErrorBoundary>
  );
}
