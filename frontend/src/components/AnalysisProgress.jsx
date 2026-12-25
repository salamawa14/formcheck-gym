import React, { useEffect, useState } from 'react';

// Shows what the server is doing while a check runs.
// Video analysis passes the real step, percentage and note reported by the server.
// Without them (posture check, one quick request) the steps advance on a timer.
export default function AnalysisProgress({ steps, title = 'Working on it…', stepMs = 2200, activeStep, percent, note }) {
  const [timerStep, setTimerStep] = useState(0);
  const controlled = activeStep !== undefined;

  useEffect(() => {
    if (controlled) return undefined;
    setTimerStep(0);
    const id = setInterval(() => {
      setTimerStep((a) => Math.min(a + 1, steps.length - 1));
    }, stepMs);
    return () => clearInterval(id);
  }, [steps, stepMs, controlled]);

  const active = controlled ? activeStep : timerStep;
  const known = typeof percent === 'number';

  return (
    <div className="progress-panel" role="status" aria-live="polite">
      <strong>
        {title}
        {known ? ` · ${percent}%` : ''}
      </strong>
      <div className={`progress-bar ${known ? 'measured' : ''}`}>
        <span style={known ? { width: `${percent}%` } : undefined} />
      </div>
      {note && <p className="progress-note">{note}</p>}
      <ul className="progress-steps">
        {steps.map((label, i) => (
          <li key={label} className={i < active ? 'done' : i === active ? 'active' : ''}>
            {i < active ? '✓ ' : i === active ? '… ' : '• '}
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
