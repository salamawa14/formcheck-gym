import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { apiRequest, setStoredToken } from '../api';
import BrandMark from './BrandMark';
import './landing/landing.css'; // the same top bar as the landing page
import './auth.css';

const MIN_PASSWORD = 6;

const COPY = {
  login: {
    title: 'Welcome back',
    text: 'Sign in to see your workout history, posture checks and PDF reports.',
    action: 'Sign in',
  },
  register: {
    title: 'Create your account',
    text: 'It is free. Your sessions stay private to you.',
    action: 'Create my account',
  },
  forgot: {
    title: 'Reset your password',
    text: 'Enter your email. If an account exists, we will send you a reset link.',
    action: 'Send reset link',
  },
  reset: {
    title: 'Choose a new password',
    text: 'Enter a new password for your account. This link works once.',
    action: 'Save new password',
  },
};

export default function AuthGate({ onAuthenticated, theme, onToggleTheme, resetToken = '', onResetDone, initialMode = 'login', onBack }) {
  // mode: login | register | forgot | reset
  const [mode, setMode] = useState(resetToken ? 'reset' : initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fitnessGoal, setFitnessGoal] = useState('Clean Workout Form');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  function switchMode(next) {
    setMode(next);
    setError('');
    setNotice('');
    setShowPassword(false);
  }

  // The browser's Back and Forward buttons move between the sign-in and register addresses
  const [route, setRoute] = useState(initialMode);
  useEffect(() => {
    if (initialMode === route) return;
    setRoute(initialMode);
    // After a password reset the address changes too: keep the confirmation on screen
    if (mode !== 'reset' && mode !== initialMode && !notice) switchMode(initialMode);
  }, [initialMode]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (mode === 'forgot') {
        const data = await apiRequest('/api/auth/forgot-password', { method: 'POST', body: { email } });
        setNotice(data.message);
        return;
      }
      if (mode === 'reset') {
        if (newPassword !== confirmPassword) {
          setError('The two passwords do not match.');
          return;
        }
        const data = await apiRequest('/api/auth/reset-password', {
          method: 'POST',
          body: { token: resetToken, new_password: newPassword },
        });
        setNewPassword('');
        setConfirmPassword('');
        switchMode('login');
        setNotice(data.message);
        onResetDone?.();
        return;
      }
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        mode === 'register'
          ? { full_name: fullName, email, password, fitness_goal: fitnessGoal }
          : { email, password };
      const data = await apiRequest(endpoint, { method: 'POST', body: payload });
      setStoredToken(data.access_token);
      onAuthenticated(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function passwordField(id, label, value, onChange, autoComplete, placeholder) {
    return (
      <div>
        <label className="form-label" htmlFor={id}>{label}</label>
        <div className="auth-password">
          <input
            id={id}
            className="input-field"
            type={showPassword ? 'text' : 'password'}
            required
            minLength={MIN_PASSWORD}
            autoComplete={autoComplete}
            placeholder={placeholder}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          <button
            type="button"
            className="auth-eye"
            onClick={() => setShowPassword(!showPassword)}
            aria-pressed={showPassword}
            aria-label={`Show ${label.toLowerCase()}`}
            title={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
      </div>
    );
  }

  const copy = COPY[mode];
  const hint = `At least ${MIN_PASSWORD} characters`;

  return (
    <div className="lp auth-page">
      <header className="lp-top">
        <div className="brand">
          <BrandMark />
          <span className="brand-title">FormCheck Gym</span>
        </div>
        <div className="lp-top-actions">
          <button
            id="auth-theme-toggle"
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onToggleTheme}
            aria-label="Switch dark or light theme"
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          {onBack && (
            <button type="button" id="auth-back" className="btn btn-secondary" onClick={onBack}>
              <ArrowLeft size={16} />
              Back
            </button>
          )}
        </div>
      </header>

      <main className="auth-main">
        <div className="auth-column">
          <h1>{copy.title}</h1>
          <p className="auth-intro">{copy.text}</p>

          {(mode === 'login' || mode === 'register') && (
            <div className="mode-switch auth-tabs">
              <button
                id="tab-sign-in"
                type="button"
                className={`mode-btn ${mode === 'login' ? 'active' : ''}`}
                aria-pressed={mode === 'login'}
                onClick={() => switchMode('login')}
              >
                Sign in
              </button>
              <button
                id="tab-create-account"
                type="button"
                className={`mode-btn ${mode === 'register' ? 'active' : ''}`}
                aria-pressed={mode === 'register'}
                onClick={() => switchMode('register')}
              >
                Create account
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="form-stack">
            {mode === 'register' && (
              <div>
                <label className="form-label" htmlFor="athlete-name">Your name</label>
                <input
                  id="athlete-name"
                  className="input-field"
                  type="text"
                  required
                  autoComplete="name"
                  placeholder="Alex Rivera"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
            )}

            {mode !== 'reset' && (
              <div>
                <label className="form-label" htmlFor="athlete-email">Email</label>
                <input
                  id="athlete-email"
                  className="input-field"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            )}

            {(mode === 'login' || mode === 'register') &&
              passwordField('athlete-password', 'Password', password, setPassword,
                mode === 'register' ? 'new-password' : 'current-password', mode === 'register' ? hint : '')}

            {mode === 'reset' && (
              <>
                {passwordField('new-password', 'New password', newPassword, setNewPassword, 'new-password', hint)}
                {passwordField('confirm-password', 'Confirm new password', confirmPassword, setConfirmPassword, 'new-password', '')}
              </>
            )}

            {mode === 'register' && (
              <div>
                <label className="form-label" htmlFor="athlete-goal">Main goal</label>
                <select
                  id="athlete-goal"
                  className="input-field"
                  value={fitnessGoal}
                  onChange={(e) => setFitnessGoal(e.target.value)}
                >
                  <option value="Clean Workout Form">Clean workout form</option>
                  <option value="Build Strength Safely">Build strength safely</option>
                  <option value="Better Daily Posture">Better daily posture</option>
                  <option value="Home Fitness & Mobility">Home fitness and mobility</option>
                </select>
              </div>
            )}

            {notice && <div className="cue-banner good" role="status">{notice}</div>}
            {error && <div className="error-banner" role="alert">{error}</div>}

            <button id="auth-submit-btn" type="submit" className="btn btn-primary lp-big" disabled={loading}>
              {loading ? 'Please wait...' : copy.action}
            </button>
          </form>

          {mode === 'login' && (
            <button id="forgot-password-link" type="button" className="btn-link auth-link" onClick={() => switchMode('forgot')}>
              Forgot your password?
            </button>
          )}
          {mode === 'forgot' && (
            <button type="button" className="btn-link auth-link" onClick={() => switchMode('login')}>
              Back to sign in
            </button>
          )}
        </div>
      </main>
    </div>
  );
}
