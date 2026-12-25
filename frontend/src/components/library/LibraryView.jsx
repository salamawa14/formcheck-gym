import React, { useMemo, useRef, useState } from 'react';
import { ArrowLeft, Camera, Heart, Plus, Trash2 } from 'lucide-react';
import ExerciseDemoStage from '../ExerciseDemoStage';
import { transition } from '../../motion3d/transition';
import { FORM_CHECK, MOTION_DEMO, describeSet, mediaPath, useCatalog } from './catalog';
import { DAYS, localDate, today } from './useTraining';

const NEW_SET = { weight: '', reps: '', difficulty: '', rest: '90' };
const FIELDS = [
  { key: 'weight', label: 'Weight kg', min: 0, max: 1000, step: 0.5 },
  { key: 'reps', label: 'Reps', min: 1, max: 1000, step: 1 },
  { key: 'difficulty', label: 'Difficulty 1-10', min: 1, max: 10, step: 1 },
  { key: 'rest', label: 'Rest sec', min: 0, max: 3600, step: 5 },
];

const PAGE = 48;

function Picture({ src, alt }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <span className="lib-missing">Picture not added yet</span>;
  return <img src={src} alt={alt} loading="lazy" onError={() => setMissing(true)} />;
}

function Favorite({ training, id }) {
  const on = training.favorites.includes(id);
  return (
    <button
      type="button"
      className={`lib-fav ${on ? 'on' : ''}`}
      onClick={() => training.toggleFavorite(id)}
      disabled={!training.ready}
      aria-pressed={on}
      aria-label="Favorite"
    >
      <Heart size={16} fill={on ? 'currentColor' : 'none'} />
    </button>
  );
}

function Detail({ item, training, onBack, onCheckForm }) {
  const [day, setDay] = useState(today());
  const [set, setSet] = useState(NEW_SET); // the set being typed; kept after saving for the next one
  const [date, setDate] = useState(localDate());
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState('');
  const check = FORM_CHECK[item.id];
  const history = training.logs.filter((l) => l.exercise_id === item.id);
  const inPlan = (training.plan[day] || []).includes(item.id);
  // The sets already saved for the chosen day, in the order they were done
  const dayLogs = history.filter((l) => l.date === date).reverse();
  const daySets = dayLogs.flatMap((log) => log.sets.map((done, index) => ({ done, log, index })));
  const dayNotes = dayLogs.map((l) => l.notes).filter(Boolean).join('. ');
  const number = daySets.length + 1;
  const otherDays = history.filter((l) => l.date !== date);
  const open = history.find((l) => l.date === date && l.sets.length < 30);
  const noteRoom = 500 - (open?.notes ? open.notes.length + 2 : 0);

  function save(e) {
    e.preventDefault();
    const valid = FIELDS.every(({ key, min, max, step }) => {
      if (set[key] === '') return true;
      const n = Number(set[key]);
      return n >= min && n <= max && (key === 'weight' || step === 5 || Number.isInteger(n));
    });
    if (set.reps === '' || !valid || !date || date > localDate()) {
      setMessage('Each set needs reps. Difficulty is 1 to 10 and the date cannot be in the future.');
      return;
    }
    const optional = (v) => (v === '' ? null : Math.round(Number(v)));
    training.addSet(
      item.id,
      date,
      { weight: Number(set.weight || 0), reps: Number(set.reps), difficulty: optional(set.difficulty), rest: optional(set.rest) },
      notes.trim()
    );
    setNotes('');
    setMessage(`Set ${number} saved. The numbers stay here for your next set.`);
  }

  const best = (log) => Math.max(...log.sets.map((s) => s.weight));
  const stats = history.length
    ? [
        ['Last weight', best(history[0])],
        ['Best weight', Math.max(...history.map(best))],
        ['Since first log', best(history[0]) - best(history[history.length - 1])],
      ]
    : [];

  return (
    <div>
      <button type="button" className="btn btn-secondary" onClick={onBack}>
        <ArrowLeft size={16} /> Library
      </button>
      <div className="lib-detail">
        <section className="surface-card">
          {MOTION_DEMO[item.id] ? (
            <ExerciseDemoStage exerciseId={MOTION_DEMO[item.id]} />
          ) : (
            <>
              <div className="lib-demo">
                <Picture src={mediaPath(item.gif)} alt={`${item.name} demonstration`} />
              </div>
              <p className="lib-credit">{item.attribution}</p>
            </>
          )}
          <div className="lib-title">
            <h1 className="exercise-name lib-detail-title">{item.name}</h1>
            <Favorite training={training} id={item.id} />
          </div>
          <p className="lib-meta">
            {item.equipment}. Works {item.target}
            {item.secondary.length ? `, also ${item.secondary.join(', ')}` : ''}.
          </p>
          {check && (
            <button type="button" id="lib-check-form" className="btn btn-primary" onClick={() => onCheckForm(check)}>
              <Camera size={16} /> Check my form
            </button>
          )}
          <h2>How to do it</h2>
          <ol className="lib-steps">
            {item.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>

        <div className="lib-side">
          <section className="surface-card">
            <h2>Weekly plan</h2>
            <div className="lib-row">
              <select className="input-field" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Day">
                {DAYS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
              <button
                type="button"
                id="lib-add-plan"
                className="btn btn-secondary"
                disabled={!training.ready || inPlan}
                onClick={() => training.addToPlan(day, item.id)}
              >
                <Plus size={16} /> {inPlan ? 'In plan' : 'Add to plan'}
              </button>
            </div>
          </section>

          <section className="surface-card">
            <h2>Log a session</h2>
            <form onSubmit={save} noValidate>
              <label className="lib-field">
                Date
                <input
                  className="input-field"
                  type="date"
                  max={localDate()}
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setMessage('');
                  }}
                />
              </label>
              {daySets.length > 0 && (
                <ol className="lib-history lib-day" aria-label="Sets saved for this day">
                  {daySets.map(({ done, log, index }, i) => (
                    <li key={`${log.id}-${index}`}>
                      <b>Set {i + 1}</b>
                      <span>{describeSet(done)}</span>
                      <button
                        type="button"
                        className="lib-fav"
                        aria-label={`Delete set ${i + 1}`}
                        onClick={() => window.confirm(`Delete set ${i + 1}? This cannot be undone.`) && training.removeSet(log.id, index)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {dayNotes && <p className="lib-meta">Notes: {dayNotes}</p>}
              <h3 className="lib-set-title">Set {number}</h3>
              <div className="lib-set">
                {FIELDS.map((f) => (
                  <label className="lib-field" key={f.key}>
                    {f.label}
                    <input
                      className="input-field"
                      type="number"
                      min={f.min}
                      max={f.max}
                      step={f.step}
                      aria-label={`Set ${number} ${f.label}`}
                      value={set[f.key]}
                      onChange={(e) => setSet({ ...set, [f.key]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <label className="lib-field">
                Notes
                <input className="input-field" maxLength={Math.max(0, noteRoom)} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
              <div className="lib-row">
                <button type="submit" className="btn btn-primary" disabled={!training.ready}>
                  Save set {number}
                </button>
              </div>
            </form>
            {message && <p className="lib-meta" role="status">{message}</p>}
            {stats.length > 0 && (
              <div className="lib-stats">
                {stats.map(([label, value]) => (
                  <div key={label}>
                    <b>{value} kg</b>
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            )}
            {otherDays.length > 0 && <h3 className="lib-set-title">Other days</h3>}
            <ul className="lib-history">
              {otherDays.slice(0, 8).map((log) => (
                <li key={log.id}>
                  <b>{log.date}</b>
                  <span>
                    {log.sets.map(describeSet).join('; ')}
                    {log.notes ? `. ${log.notes}` : ''}
                  </span>
                  <button
                    type="button"
                    className="lib-fav"
                    onClick={() => window.confirm('Delete this logged session? This cannot be undone.') && training.removeLog(log.id)}
                    aria-label="Delete log"
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

export default function LibraryView({ training, openId, onOpen, onCheckForm }) {
  const { list, byId, loading, error } = useCatalog();
  const [query, setQuery] = useState('');
  const [part, setPart] = useState('');
  const [equipment, setEquipment] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyCheckable, setOnlyCheckable] = useState(false);
  const [onlyDemo, setOnlyDemo] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const listScroll = useRef(0); // where the list was, to come back to the same card

  const thumbOf = (id) => document.querySelector(`[data-exercise="${CSS.escape(id)}"] .lib-thumb`);

  // The picture on the card grows into the exercise page, and shrinks back onto it
  function show(id) {
    listScroll.current = window.scrollY;
    transition(() => onOpen(id), 'deeper', { media: thumbOf(id), after: () => window.scrollTo(0, 0) });
  }

  function backFrom(id) {
    transition(() => onOpen(null), 'back', {
      media: true,
      after: () => {
        window.scrollTo(0, listScroll.current);
        return thumbOf(id);
      },
    });
  }

  const options = (key) => [...new Set(list.map((x) => x[key]))].sort();
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter(
      (x) =>
        (!part || x.part === part) &&
        (!equipment || x.equipment === equipment) &&
        (!onlyFavorites || training.favorites.includes(x.id)) &&
        (!onlyCheckable || FORM_CHECK[x.id]) &&
        (!onlyDemo || MOTION_DEMO[x.id]) &&
        (!q || `${x.name} ${x.equipment} ${x.target}`.toLowerCase().includes(q))
    );
  }, [list, query, part, equipment, onlyFavorites, onlyCheckable, onlyDemo, training.favorites]);

  const filter = (setter) => (value) => {
    setter(value);
    setLimit(PAGE);
  };

  if (loading) return <p className="lib-meta">Loading exercises...</p>;
  if (error) return <div className="error-banner">{error}</div>;

  const open = openId && byId.get(openId);

  return (
    <div>
      {training.error && <div className="error-banner">{training.error}</div>}
      {open ? (
        <Detail key={open.id} item={open} training={training} onBack={() => backFrom(open.id)} onCheckForm={onCheckForm} />
      ) : (
        <>
          <div className="section-header">
            <div>
              <h1>Exercise Library</h1>
              <p className="section-sub">Find an exercise, see how it is done, then check your own form.</p>
            </div>
          </div>
          <div className="lib-filters">
            <input
              id="lib-search"
              className="input-field"
              type="search"
              placeholder="Search by name, equipment or muscle"
              aria-label="Search exercises"
              value={query}
              onChange={(e) => filter(setQuery)(e.target.value)}
            />
            <select className="input-field" aria-label="Body part" value={part} onChange={(e) => filter(setPart)(e.target.value)}>
              <option value="">All body parts</option>
              {options('part').map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <select className="input-field" aria-label="Equipment" value={equipment} onChange={(e) => filter(setEquipment)(e.target.value)}>
              <option value="">All equipment</option>
              {options('equipment').map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <div className="mode-switch lib-toggles" role="group" aria-label="Show only">
              {[
                ['lib-only-favorites', 'Favorites', onlyFavorites, setOnlyFavorites],
                ['lib-only-check', 'Camera check', onlyCheckable, setOnlyCheckable],
                ['lib-only-demo', 'Movement demo', onlyDemo, setOnlyDemo],
              ].map(([id, label, on, set]) => (
                <button
                  key={id}
                  id={id}
                  type="button"
                  className={`mode-btn ${on ? 'active' : ''}`}
                  aria-pressed={on}
                  onClick={() => filter(set)(!on)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <p className="lib-meta">{results.length} exercises</p>
          <div className="lib-grid">
            {results.slice(0, limit).map((x) => (
              <article className="exercise-card lib-card" key={x.id} data-exercise={x.id}>
                <button type="button" className="lib-open" onClick={() => show(x.id)}>
                  <span className="lib-thumb">
                    <Picture src={mediaPath(x.image)} alt="" />
                  </span>
                  <strong className="exercise-name">{x.name}</strong>
                  <span className="exercise-cat">{x.equipment}, {x.target}</span>
                  {FORM_CHECK[x.id] && (
                    <em>
                      <Camera size={12} /> {MOTION_DEMO[x.id] ? 'Movement demo and camera check' : 'Camera check'}
                    </em>
                  )}
                </button>
                <Favorite training={training} id={x.id} />
              </article>
            ))}
          </div>
          {results.length === 0 && <p className="lib-meta">Nothing matches. Clear a filter.</p>}
          {results.length > limit && (
            <button type="button" className="btn btn-secondary" onClick={() => setLimit(limit + PAGE)}>
              Show more
            </button>
          )}
        </>
      )}
    </div>
  );
}
