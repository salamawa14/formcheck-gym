import React, { useState } from 'react';
import { BACK, FRONT, OUTLINE } from '../../recovery/bodyPaths';
import { MUSCLE_NAMES, STATE_LABELS, STATE_NOTES, daysAgo, stateOf } from '../../recovery/model';

const MIRROR = 'matrix(-1 0 0 1 200 0)';
const whenLabel = (date) => {
  const age = daysAgo(date);
  if (age === 0) return 'today';
  if (age === 1) return 'yesterday';
  return `${age} days ago`;
};

function Figure({ parts, caption, muscles, selected, onSelect }) {
  const byId = new Map(muscles.map((m) => [m.id, m]));
  const hatch = `hatch-${caption}`;
  return (
    <figure className="bodymap-figure">
      <svg viewBox="20 2 160 408">
        <defs>
          <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line className="bodymap-hatch" x1="0" y1="0" x2="0" y2="6" />
          </pattern>
        </defs>
        <ellipse className="bodymap-skin" cx="100" cy="31" rx="16" ry="21" />
        <path className="bodymap-skin" d={OUTLINE} />
        <path className="bodymap-skin" d={OUTLINE} transform={MIRROR} />
        {parts.map(([id, d]) => {
          const muscle = byId.get(id);
          const state = stateOf(muscle.readiness);
          return (
            <g
              key={id}
              role="button"
              tabIndex={0}
              aria-pressed={id === selected}
              aria-label={`${MUSCLE_NAMES[id]}: ${STATE_LABELS[state]}, ${muscle.readiness}%`}
              className={`bodymap-muscle ${state} ${id === selected ? 'active' : ''}`}
              onClick={() => onSelect(id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(id);
                }
              }}
            >
              <title>{MUSCLE_NAMES[id]}</title>
              {[undefined, MIRROR].map((transform, i) => (
                <g key={i} transform={transform}>
                  <path className="fill" d={d} />
                  {state === 'fatigued' && <path d={d} fill={`url(#${hatch})`} />}
                </g>
              ))}
            </g>
          );
        })}
      </svg>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

/** Body map beside the details of the chosen muscle. */
export default function Recovery({ muscles }) {
  // Start on the most tired muscle: it is the one worth reading about.
  const sorted = [...muscles].sort((a, b) => a.readiness - b.readiness);
  const [picked, setPicked] = useState(null);
  const selected = picked || sorted[0].id;
  const muscle = muscles.find((m) => m.id === selected);
  const state = stateOf(muscle.readiness);

  return (
    <div className="recovery-grid">
      <div>
        <div className="bodymap">
          <Figure parts={FRONT} caption="Front" muscles={muscles} selected={selected} onSelect={setPicked} />
          <Figure parts={BACK} caption="Back" muscles={muscles} selected={selected} onSelect={setPicked} />
        </div>
        <div className="legend">
          {Object.entries(STATE_LABELS).map(([key, label]) => (
            <span key={key}>
              <i className={`swatch ${key}`} />
              {label}
            </span>
          ))}
        </div>
      </div>

      <div className="muscle-detail">
        <div className="muscle-card" aria-live="polite">
          <div className="muscle-head">
            <div>
              <h3>{MUSCLE_NAMES[muscle.id]}</h3>
              <p className={`state-text ${state}`}>{STATE_LABELS[state]}</p>
            </div>
            <p className="muscle-percent">{muscle.readiness}%</p>
          </div>
          <p className="muscle-note">{STATE_NOTES[state]}</p>
          <dl>
            <dt>Ready for heavy work</dt>
            <dd>{muscle.daysToReady ? `in about ${muscle.daysToReady} day${muscle.daysToReady > 1 ? 's' : ''}` : 'now'}</dd>
            <dt>Last trained</dt>
            <dd>
              {muscle.last ? (
                <>
                  <span className="capitalize">{muscle.last.title}</span>, {whenLabel(muscle.last.date)}
                </>
              ) : (
                'not recorded yet'
              )}
            </dd>
          </dl>
        </div>

        <ul className="muscle-list">
          {sorted.map((m) => (
            <li key={m.id}>
              <button type="button" aria-pressed={m.id === selected} onClick={() => setPicked(m.id)}>
                <i className={`dot ${stateOf(m.readiness)}`} />
                <span>{MUSCLE_NAMES[m.id]}</span>
                <b>{m.readiness}%</b>
              </button>
            </li>
          ))}
        </ul>
        <p className="estimate-note">
          Estimated from the sets you log and the reps the camera counts. It is a training guide, not a medical measurement.
        </p>
      </div>
    </div>
  );
}
