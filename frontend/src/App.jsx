import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, Moon, Settings as SettingsIcon, Sun } from 'lucide-react';
import { apiRequest, getStoredToken, setStoredToken } from './api';
import AuthGate from './components/AuthGate';
import LandingPage from './components/landing/LandingPage';
import ExerciseAnalyzerView from './components/ExerciseAnalyzerView';
import HistoryView from './components/HistoryView';
import PostureCheckView from './components/PostureCheckView';
import SettingsView from './components/SettingsView';
import LibraryView from './components/library/LibraryView';
import PlanView from './components/library/PlanView';
import { useTraining } from './components/library/useTraining';
import { useCatalog } from './components/library/catalog';
import BrandMark from './components/BrandMark';
import OverviewView from './components/dashboard/OverviewView';
import RecoveryView from './components/dashboard/RecoveryView';
import { buildSessions, muscleStatuses } from './recovery/model';
import { transition } from './motion3d/transition';
import './motion3d/motion3d.css';

const TABS = [
  { key: 'overview', id: 'nav-overview', label: 'Overview' },
  { key: 'exercise', id: 'nav-exercise-analyzer', label: 'Workout' },
  { key: 'library', id: 'nav-library', label: 'Library' },
  { key: 'plan', id: 'nav-plan', label: 'Plan' },
  { key: 'recovery', id: 'nav-recovery', label: 'Recovery' },
  { key: 'posture', id: 'nav-posture-check', label: 'Posture' },
  { key: 'history', id: 'nav-history', label: 'Log' },
];
// Where each page sits from left to right: going right turns the room one way, going left the other
const ORDER = [...TABS.map((tab) => tab.key), 'settings'];
// Pages with the 3D figure near the top, so it can travel from one to the other
const STAGED = new Set(['overview', 'exercise']);

// Signed out there are two screens: the landing page, and the sign-in form behind #signin or
// #register, so that the browser's Back button returns to the landing page.
function readAuthRoute() {
  if (typeof window === 'undefined') return '';
  const hash = window.location.hash.replace('#', '');
  return hash === 'signin' || hash === 'register' ? hash : '';
}

function readResetTokenFromUrl() {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('reset_token') || '';
}

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('formcheck_theme') || 'dark');
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [activeTab, setActiveTab] = useState('overview'); // one of TABS, or 'settings'
  const [resetToken, setResetToken] = useState(readResetTokenFromUrl);
  const [authRoute, setAuthRoute] = useState(readAuthRoute);

  const [exercises, setExercises] = useState([]);
  const [checkExercise, setCheckExercise] = useState('squat');
  const [openExercise, setOpenExercise] = useState(null);
  const route = useRef(authRoute); // the sign-in route on screen
  route.current = authRoute;
  const training = useTraining(user);
  const catalog = useCatalog();
  const [historyData, setHistoryData] = useState({ workouts: [], posture_scans: [] });
  const [historyLoading, setHistoryLoading] = useState(false);

  const sessions = useMemo(
    () => buildSessions(training.logs, historyData.workouts, catalog.byId),
    [training.logs, historyData.workouts, catalog.byId],
  );
  const muscles = muscleStatuses(sessions);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('formcheck_theme', theme);
  }, [theme]);

  useEffect(() => {
    bootstrapSession();
    window.addEventListener('formcheck:signed-out', handleExpired);
    return () => window.removeEventListener('formcheck:signed-out', handleExpired);
  }, []);

  useEffect(() => {
    const onHash = () => {
      const next = readAuthRoute();
      if (next === route.current) return; // one change fires both events below
      route.current = next;
      transition(() => setAuthRoute(next), 'flip', { after: () => window.scrollTo(0, 0) });
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('popstate', onHash);
    };
  }, []);

  // Once signed in, the address no longer needs to say which form was open
  function clearAuthRoute() {
    if (readAuthRoute()) window.history.replaceState({}, '', window.location.pathname + window.location.search);
    setAuthRoute('');
  }

  // On a phone the tabs scroll sideways: keep the current one in view.
  useEffect(() => {
    document.querySelector('.nav-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [activeTab, user]);

  async function bootstrapSession() {
    setBooting(true);
    try {
      const exData = await apiRequest('/api/exercises');
      setExercises(exData.exercises || []);
      if (getStoredToken()) {
        const me = await apiRequest('/api/auth/me');
        setUser(me.user);
        await refreshHistory();
      }
    } catch {
      setStoredToken('');
      setUser(null);
    } finally {
      setBooting(false);
    }
  }

  async function refreshHistory() {
    if (!getStoredToken()) return;
    setHistoryLoading(true);
    try {
      const data = await apiRequest('/api/history');
      setHistoryData(data);
    } catch {
      // ignore: the history tab shows its own empty state
    } finally {
      setHistoryLoading(false);
    }
  }

  function handleToggleTheme() {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }

  async function handleAuthenticated(loggedInUser) {
    transition(() => {
      clearAuthRoute();
      setUser(loggedInUser);
    }, 'enter', { after: () => window.scrollTo(0, 0) });
    await refreshHistory();
  }

  function handleLogout() {
    setStoredToken('');
    setUser(null);
    setActiveTab('overview');
    setHistoryData({ workouts: [], posture_scans: [] });
  }

  // A session that ran out goes straight to the sign-in form, not to the landing page
  function handleExpired() {
    handleLogout();
    window.location.hash = 'signin';
    setAuthRoute('signin');
  }

  function showLanding() {
    window.history.pushState({}, '', window.location.pathname);
    route.current = '';
    transition(() => setAuthRoute(''), 'flip', { after: () => window.scrollTo(0, 0) });
  }

  function handleResetDone() {
    // Remove the one-time token from the address bar so it is not kept in history.
    window.history.replaceState({}, '', `${window.location.pathname}#signin`);
    setResetToken('');
    setAuthRoute('signin');
  }

  // Changes page with the room turning towards it
  function go(key, update) {
    const change = () => {
      update?.();
      setActiveTab(key);
    };
    const top = () => window.scrollTo(0, 0);
    if (key === activeTab) {
      // Pressing Library while an exercise is open steps back out to the list
      if (key === 'library' && openExercise) transition(change, 'back', { after: top });
      else {
        change();
        top();
      }
      return;
    }
    const kind = ORDER.indexOf(key) > ORDER.indexOf(activeTab) ? 'next' : 'prev';
    transition(change, kind, { athlete: STAGED.has(activeTab) && STAGED.has(key), after: top });
  }

  function handleCheckForm(exerciseId) {
    go('exercise', () => {
      setCheckExercise(exerciseId);
      setOpenExercise(null);
    });
  }

  function openTab(key) {
    if (key === 'history' || key === 'overview' || key === 'recovery') refreshHistory();
    go(key, key === 'library' ? () => setOpenExercise(null) : undefined);
  }

  function handleOpenExercise(id) {
    go('library', () => setOpenExercise(id));
  }

  if (booting) {
    return (
      <div className="auth-wrapper">
        <div style={{ color: 'var(--text-secondary)', fontWeight: 700 }}>Loading FormCheck Gym...</div>
      </div>
    );
  }

  if (!user && !resetToken && !authRoute) {
    return (
      <LandingPage
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onSignIn={() => { window.location.hash = 'signin'; }}
        onRegister={() => { window.location.hash = 'register'; }}
      />
    );
  }

  if (!user) {
    return (
      <AuthGate
        initialMode={authRoute === 'register' ? 'register' : 'login'}
        onBack={resetToken ? undefined : showLanding}
        onAuthenticated={handleAuthenticated}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        resetToken={resetToken}
        onResetDone={handleResetDone}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <BrandMark />
            <span className="brand-title">FormCheck</span>
            <span className="brand-tag">Gym</span>
          </div>

          <nav className="nav-tabs" aria-label="Primary sections">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                id={tab.id}
                type="button"
                className={`nav-tab ${activeTab === tab.key ? 'active' : ''}`}
                aria-current={activeTab === tab.key ? 'page' : undefined}
                onClick={() => openTab(tab.key)}
              >
                {tab.label}
                {activeTab === tab.key && <span className="nav-line" aria-hidden="true" />}
              </button>
            ))}
          </nav>

          <div className="topbar-actions">
            <button
              id="nav-settings"
              type="button"
              className={`btn btn-secondary btn-icon ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => go('settings')}
              title="Settings"
              aria-label="Settings"
            >
              <SettingsIcon size={17} />
            </button>

            <button
              id="theme-toggle-btn"
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={handleToggleTheme}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>

            <button
              id="logout-btn"
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => transition(handleLogout, 'leave', { after: () => window.scrollTo(0, 0) })}
              title="Sign Out"
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {activeTab === 'overview' && (
          <OverviewView
            user={user}
            training={training}
            workouts={historyData.workouts}
            sessions={sessions}
            muscles={muscles}
            byId={catalog.byId}
            onStartCheck={() => openTab('exercise')}
            onBrowse={() => openTab('library')}
            onRecovery={() => openTab('recovery')}
            onOpenExercise={handleOpenExercise}
          />
        )}
        {activeTab === 'recovery' && (
          <RecoveryView muscles={muscles} sessions={sessions} onBrowse={() => openTab('library')} />
        )}
        {activeTab === 'exercise' && (
          <ExerciseAnalyzerView
            exercises={exercises}
            theme={theme}
            onSessionSaved={refreshHistory}
            initialExercise={checkExercise}
          />
        )}
        {activeTab === 'library' && (
          <LibraryView training={training} openId={openExercise} onOpen={setOpenExercise} onCheckForm={handleCheckForm} />
        )}
        {activeTab === 'plan' && <PlanView training={training} onOpen={handleOpenExercise} />}
        {activeTab === 'posture' && <PostureCheckView theme={theme} onSessionSaved={refreshHistory} />}
        {activeTab === 'history' && (
          <HistoryView
            historyData={historyData}
            loading={historyLoading}
            onRefresh={refreshHistory}
            training={training}
            byId={catalog.byId}
            onOpenExercise={handleOpenExercise}
          />
        )}
        {activeTab === 'settings' && <SettingsView user={user} />}
      </main>
    </div>
  );
}
