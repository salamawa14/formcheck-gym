import React from 'react';
import Recovery from './Recovery';

export default function RecoveryView({ muscles, sessions, onBrowse }) {
  return (
    <div className="overview">
      <div className="page-head">
        <div>
          <h1>Recovery</h1>
          <p>Which muscles are ready for hard work, and which need another day.</p>
        </div>
      </div>
      {!sessions.length && (
        <div className="notice">
          <span>Nothing recorded yet, so every muscle shows as ready.</span>
          <button type="button" className="btn btn-secondary" onClick={onBrowse}>
            Log your first set
          </button>
        </div>
      )}
      <section className="surface-card">
        <Recovery muscles={muscles} />
      </section>
    </div>
  );
}
