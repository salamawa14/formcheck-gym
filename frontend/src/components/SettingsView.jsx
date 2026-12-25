import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Trash2 } from 'lucide-react';
import { apiRequest } from '../api';

export default function SettingsView({ user }) {
  const [status, setStatus] = useState({ configured: false, source: 'none', masked_key: '' });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null); // { type: 'ok' | 'error', text }

  useEffect(() => {
    loadStatus();
  }, []);

  async function loadStatus() {
    try {
      setStatus(await apiRequest('/api/settings/gemini'));
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      const saved = await apiRequest('/api/settings/gemini', { method: 'PUT', body: { api_key: draft.trim() } });
      setStatus(saved);
      setDraft('');
      setMessage(
        saved.check === 'untested'
          ? { type: 'warn', text: 'Key saved, but Google could not be reached to test it. Check the internet connection.' }
          : saved.check === 'off'
            ? { type: 'warn', text: 'Key saved. Gemini is switched off on this server, so built-in tips are used.' }
            : { type: 'ok', text: 'Google accepted your key. Only you can use it.' },
      );
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    setBusy(true);
    setMessage(null);
    try {
      setStatus(await apiRequest('/api/settings/gemini', { method: 'DELETE' }));
      setMessage({ type: 'ok', text: 'Your Gemini key was removed. Coaching now uses the built-in tips.' });
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-view" aria-labelledby="settings-title">
      <header className="settings-header">
        <h2 id="settings-title">Settings</h2>
        <p className="settings-sub">Signed in as {user.full_name} · {user.email}</p>
      </header>

      <div className="settings-card">
        <div className="settings-card-head">
          <KeyRound size={18} />
          <div>
            <h3>AI Coach (Google Gemini)</h3>
            <p>
              Optional. With a key, the coach writes personal feedback in plain language. Without it, you still get
              clear built-in tips. Your key is stored encrypted and is only used for your own sessions.
            </p>
          </div>
        </div>

        <div className={`settings-status ${status.configured ? 'on' : 'off'}`}>
          {status.configured ? (
            <>
              <CheckCircle2 size={16} />
              <span>
                Connected {status.source === 'user' ? '(your key)' : '(server key)'} · {status.masked_key}
              </span>
            </>
          ) : (
            <span>Not connected</span>
          )}
        </div>

        <form onSubmit={handleSave} className="settings-form">
          <label className="form-label" htmlFor="gemini-key-input">
            {status.source === 'user' ? 'Replace your key' : 'Paste your Gemini API key'}
          </label>
          <input
            id="gemini-key-input"
            className="input-field"
            type="password"
            autoComplete="off"
            placeholder="Paste the whole key"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="settings-actions">
            {status.source === 'user' && (
              <button type="button" className="btn btn-secondary" onClick={handleRemove} disabled={busy}>
                <Trash2 size={14} /> Remove my key
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy || !draft.trim()}>
              {busy ? 'Testing with Google...' : 'Save key'}
            </button>
          </div>
        </form>

        <p className="settings-help">
          Get a free key at aistudio.google.com/apikey (new keys start with “AQ.”). Never share it with others.
        </p>

        {message && (
          <div className={message.type === 'error' ? 'error-banner' : `cue-banner ${message.type === 'ok' ? 'good' : 'warn'}`} role="status">
            {message.text}
          </div>
        )}
      </div>
    </section>
  );
}
