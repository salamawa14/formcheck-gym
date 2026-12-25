import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../api';

const EMPTY = { favorites: [], plan: {}, logs: [] };

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const today = () => DAYS[(new Date().getDay() + 6) % 7];

export function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Favourites, plan and weight log, saved in the signed-in account.
export function useTraining(user) {
  const [data, setData] = useState(EMPTY);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(EMPTY);
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    latest.current = EMPTY;
    setData(EMPTY);
    setReady(false);
    setError('');
    if (!user) return undefined;
    let alive = true;
    apiRequest('/api/training')
      .then((saved) => {
        if (!alive) return;
        latest.current = saved;
        setData(saved);
        setReady(true);
      })
      .catch(() => alive && setError('Could not load your saved plan. Reload the page.'));
    return () => {
      alive = false;
    };
  }, [user]);

  function update(change) {
    // Never save before loading: that would replace the saved data with an empty one.
    if (!ready) return;
    const next = change(latest.current);
    latest.current = next;
    setData(next);
    queue.current = queue.current
      .then(() => apiRequest('/api/training', { method: 'PUT', body: next }))
      .then(() => setError(''))
      .catch(() => setError('Your last change was not saved. Check the connection.'));
  }

  return {
    ...data,
    ready,
    error,
    toggleFavorite: (id) =>
      update((d) => ({
        ...d,
        favorites: d.favorites.includes(id) ? d.favorites.filter((x) => x !== id) : [...d.favorites, id],
      })),
    addToPlan: (day, id) =>
      update((d) => ({ ...d, plan: { ...d.plan, [day]: [...new Set([...(d.plan[day] || []), id])] } })),
    removeFromPlan: (day, id) =>
      update((d) => ({ ...d, plan: { ...d.plan, [day]: (d.plan[day] || []).filter((x) => x !== id) } })),
    // One entry per exercise per day: each saved set joins it (the server allows 30 per entry).
    addSet: (exerciseId, date, set, note) =>
      update((d) => {
        const open = d.logs.find((l) => l.exercise_id === exerciseId && l.date === date && l.sets.length < 30);
        if (!open) {
          const entry = { id: `${Date.now()}`, exercise_id: exerciseId, date, sets: [set], notes: note };
          return { ...d, logs: [entry, ...d.logs].sort((a, b) => b.date.localeCompare(a.date)) };
        }
        const notes = [open.notes, note].filter(Boolean).join('. ').slice(0, 500);
        return { ...d, logs: d.logs.map((l) => (l === open ? { ...l, sets: [...l.sets, set], notes } : l)) };
      }),
    // Removing the last set of an entry removes the entry.
    removeSet: (logId, index) =>
      update((d) => ({
        ...d,
        logs: d.logs.flatMap((l) => {
          if (l.id !== logId) return [l];
          const sets = l.sets.filter((_, i) => i !== index);
          return sets.length ? [{ ...l, sets }] : [];
        }),
      })),
    removeLog: (logId) => update((d) => ({ ...d, logs: d.logs.filter((l) => l.id !== logId) })),
  };
}
