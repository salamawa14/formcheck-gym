import React, { Suspense, lazy, useState } from 'react';
import { ArrowUpRight, BookOpen, Play } from 'lucide-react';
import { MOTION_DEMO } from '../library/catalog';
import { today } from '../library/useTraining';
import { MUSCLE_NAMES, dayKey, daysAgo, serverDate, stateOf } from '../../recovery/model';
import Recovery from './Recovery';
import './lab.css';

// The 3D pieces are downloaded when first shown
const MotionStage = lazy(() => import('../stage/MotionStage'));

const LAB = [
  ['squat', 'Squat'],
  ['pushup', 'Push-up'],
  ['deadlift', 'Deadlift'],
  ['lunge', 'Lunge'],
  ['bicep_curl', 'Bicep curl'],
  ['shoulder_press', 'Shoulder press'],
];

const START = 135;
const SWEEP = 270;
const polar = (radius, deg) => ({ x: 100 + radius * Math.cos((deg * Math.PI) / 180), y: 100 + radius * Math.sin((deg * Math.PI) / 180) });

/** The dial borrows its ticks from a goniometer, the tool used to measure joint angles. */
function Dial({ score }) {
  const ticks = 55;
  return (
    <svg viewBox="0 0 200 172" role="img" aria-label={score == null ? 'No form score' : `Form score ${score} out of 100`} className="dial">
      {Array.from({ length: ticks }, (_, i) => {
        const deg = START + (SWEEP * i) / (ticks - 1);
        const major = i % 9 === 0;
        const a = polar(major ? 76 : 80, deg);
        const b = polar(92, deg);
        const lit = score != null && (i / (ticks - 1)) * 100 <= score;
        return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={lit ? 'lit' : ''} strokeWidth={major ? 2.5 : 1.8} />;
      })}
      <text x="100" y="116">{score == null ? '—' : Math.round(score)}</text>
    </svg>
  );
}

function FormScore({ workouts, onStartCheck }) {
  const counted = workouts.filter((w) => w.total_reps);
  const latest = counted[0];
  if (!latest) {
    return (
      <div className="empty-state">
        <p className="empty-title">No score yet</p>
        <p>Record or upload one set and the coach scores your form.</p>
        <button type="button" className="btn btn-secondary" onClick={onStartCheck}>
          Check a set
        </button>
      </div>
    );
  }
  const partial = latest.form_score == null; // a squat seen from the front or at an angle
  const previous = counted.slice(1).find((w) => w.exercise_id === latest.exercise_id && w.form_score != null);
  const delta = !partial && previous ? Math.round(latest.form_score - previous.form_score) : null;
  // Say which set the number is from, so an old result is not mistaken for today's.
  const when = serverDate(latest.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <div>
      <Dial score={latest.form_score} />
      <p className="dial-note">
        From your {latest.exercise_name.toLowerCase()} check, {when}
        {partial && <span>{latest.details?.partial_label || 'Partial check'}: film a set from the side to get a score</span>}
        {delta !== null && (
          <span>
            <b className={delta >= 0 ? 'text-good' : 'text-warn'}>{delta > 0 ? `+${delta}` : delta}</b> since the one before
          </span>
        )}
      </p>
      <dl className="score-parts">
        <div>
          <dt>{partial ? 'Partly checked' : 'Good reps'}</dt>
          <dd>{partial ? latest.total_reps - latest.incorrect_reps : latest.correct_reps}</dd>
        </div>
        <div>
          <dt>Needs fix</dt>
          <dd className={latest.incorrect_reps ? 'text-warn' : ''}>{latest.incorrect_reps}</dd>
        </div>
      </dl>
    </div>
  );
}

/** Sets per day over the last two weeks. */
function TrainingLoad({ sessions }) {
  const days = Array.from({ length: 14 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() - (13 - i));
    const key = dayKey(date);
    return { key, date, sets: sessions.filter((s) => s.date === key).reduce((sum, s) => sum + s.sets, 0) };
  });
  const peak = Math.max(4, ...days.map((d) => d.sets));
  return (
    <ol className="load-chart">
      {days.map((d, i) => {
        const name = d.date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
        return (
          <li key={d.key} title={`${name}: ${d.sets} set${d.sets === 1 ? '' : 's'}`}>
            <span className="load-value">{d.sets || ''}</span>
            <span className="load-track">
              <span className={`load-bar ${i === 13 ? 'today' : ''}`} style={{ height: `${(d.sets / peak) * 100}%` }} />
            </span>
            <span className="load-day">{d.date.getDate()}</span>
            <span className="sr-only">{`${name}: ${d.sets} sets`}</span>
          </li>
        );
      })}
    </ol>
  );
}

export default function OverviewView({ user, training, workouts, sessions, muscles, byId, onStartCheck, onBrowse, onRecovery, onOpenExercise }) {
  const firstName = (user.full_name || '').trim().split(/\s+/)[0] || 'Your';
  const week = sessions.filter((s) => {
    const age = daysAgo(s.date);
    return age >= 0 && age < 7;
  });
  const trainingDays = new Set(week.map((s) => s.date)).size;
  const tired = muscles
    .filter((m) => stateOf(m.readiness) !== 'ready')
    .sort((a, b) => a.readiness - b.readiness)
    .slice(0, 3);
  const insight = !sessions.length
    ? 'Log a set in the library or check one on camera, and your week shows up here.'
    : `${trainingDays} training day${trainingDays === 1 ? '' : 's'} in the last week. ${
        tired.length ? `Still recovering: ${tired.map((m) => MUSCLE_NAMES[m.id].toLowerCase()).join(', ')}.` : 'Every muscle is ready.'
      }`;

  const day = today();
  const planned = (training.plan[day] || []).map((id) => byId.get(id)).filter(Boolean);
  // Preview the next thing you are likely to do: today's plan, then your last check.
  const fromPlan = planned.map((x) => MOTION_DEMO[x.id]).find(Boolean);
  const fromLast = workouts.find((w) => w.total_reps)?.exercise_id;
  const previewId = fromPlan || fromLast || 'squat';

  const [chosen, setChosen] = useState(null);
  const [dimension, setDimension] = useState('4d');
  const labId = chosen || previewId;
  const labName = LAB.find(([id]) => id === labId)?.[1] || 'Squat';
  let why = 'Exercise demo';
  if (labId === fromPlan) why = 'Planned for today';
  else if (labId === fromLast) why = 'Your last form check';

  return (
    <div className="overview">
      <div className="page-head">
        <div>
          <h1>{firstName}&rsquo;s week</h1>
          <p>{insight}</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={onStartCheck}>
            <Play size={15} /> Start form check
          </button>
          <button type="button" className="btn btn-secondary" onClick={onBrowse}>
            <BookOpen size={15} /> Browse exercises
          </button>
          <button type="button" className="btn-link" onClick={onRecovery}>
            View recovery
          </button>
        </div>
      </div>

      <section className="lab" aria-labelledby="lab-title">
        <header className="lab-head">
          <div>
            <h2 id="lab-title">{labName}</h2>
            <p>{why}. Drag the figure to see it from any side.</p>
          </div>
          <div className="lab-dimensions" role="group" aria-label="View">
            <button type="button" aria-pressed={dimension === '3d'} onClick={() => setDimension('3d')}>
              <strong>3D</strong> body
            </button>
            <button type="button" aria-pressed={dimension === '4d'} onClick={() => setDimension('4d')}>
              <strong>4D</strong> over time
            </button>
          </div>
        </header>

        <Suspense fallback={<div className="lab-wait" role="status">Loading movement…</div>}>
          <MotionStage exerciseId={labId} dimension={dimension} />
        </Suspense>

        <div className="lab-lifts">
          <div role="group" aria-label="Exercise">
            {LAB.map(([id, name]) => (
              <button key={id} type="button" aria-pressed={labId === id} onClick={() => setChosen(id)}>
                {name}
              </button>
            ))}
          </div>
          <button type="button" className="btn-link" onClick={onBrowse}>
            All exercises <ArrowUpRight size={14} />
          </button>
        </div>
      </section>

      {/* One faceplate: the cells share hairlines instead of floating as separate cards. */}
      <div className="faceplate">
        <section className="face-cell">
          <h2>Form score</h2>
          <FormScore workouts={workouts} onStartCheck={onStartCheck} />
        </section>
        <section className="face-cell">
          <h2>Last 7 days</h2>
          <dl className="week-stats">
            <div>
              <dt>Training days</dt>
              <dd>{trainingDays}</dd>
            </div>
            <div>
              <dt>Sets</dt>
              <dd>{week.reduce((sum, s) => sum + s.sets, 0)}</dd>
            </div>
            <div>
              <dt>Weight lifted</dt>
              <dd>
                {Math.round(week.reduce((sum, s) => sum + s.volume, 0)).toLocaleString()} <small>kg</small>
              </dd>
            </div>
          </dl>
          <h3 className="plan-title">Planned for today</h3>
          {planned.length ? (
            <ul className="plan-list">
              {planned.map((x) => (
                <li key={x.id}>
                  <button type="button" onClick={() => onOpenExercise(x.id)}>
                    {x.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted-note">Nothing planned. Open an exercise and add it to your plan.</p>
          )}
        </section>
      </div>

      <section className="surface-card">
        <div className="card-head">
          <h2>Training load</h2>
          <span className="muted-note">Sets per day, last 14 days</span>
        </div>
        <TrainingLoad sessions={sessions} />
      </section>

      <section className="surface-card">
        <div className="card-head">
          <h2>Muscle recovery</h2>
        </div>
        <Recovery muscles={muscles} />
      </section>
    </div>
  );
}
