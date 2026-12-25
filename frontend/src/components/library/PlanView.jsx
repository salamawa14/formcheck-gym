import React from 'react';
import { X } from 'lucide-react';
import { describeSet, useCatalog } from './catalog';
import { DAYS, today } from './useTraining';

export default function PlanView({ training, onOpen }) {
  const { byId, loading, error } = useCatalog();
  if (loading) return <p className="lib-meta">Loading your plan...</p>;
  if (error) return <div className="error-banner">{error}</div>;

  const name = (id) => byId.get(id)?.name || id;

  return (
    <div>
      {training.error && <div className="error-banner">{training.error}</div>}
      <div className="section-header">
        <div>
          <h1>Weekly Plan</h1>
          <p className="section-sub">Add exercises from the Library.</p>
        </div>
      </div>
      <div className="lib-days">
        {DAYS.map((day) => (
          <section className={`surface-card lib-day ${day === today() ? 'is-today' : ''}`} key={day}>
            <h2>{day === today() ? `${day} (today)` : day}</h2>
            {(training.plan[day] || []).length === 0 && <p className="lib-meta">Rest day</p>}
            <ul className="lib-history">
              {(training.plan[day] || []).map((id) => (
                <li key={id}>
                  <button type="button" className="lib-link" onClick={() => onOpen(id)}>
                    {name(id)}
                  </button>
                  <button type="button" className="lib-fav" onClick={() => training.removeFromPlan(day, id)} aria-label="Remove">
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <h2 className="lib-subheading">Weight log</h2>
      {training.logs.length === 0 && <p className="lib-meta">Nothing logged yet.</p>}
      {training.logs.length > 0 && (
      <ul className="lib-history surface-card">
        {training.logs.slice(0, 30).map((log) => (
          <li key={log.id}>
            <b>{log.date}</b>
            <button type="button" className="lib-link" onClick={() => onOpen(log.exercise_id)}>
              {name(log.exercise_id)}
            </button>
            <span>{log.sets.map(describeSet).join('; ')}</span>
          </li>
        ))}
      </ul>
      )}
    </div>
  );
}
