import { useEffect, useState } from 'react';

// Library exercises that the camera coach can also check.
export const FORM_CHECK = {
  '0413': 'squat',
  3470: 'lunge',
  1456: 'shoulder_press',
  '0043': 'squat',
  1436: 'squat',
  '0662': 'pushup',
  '0032': 'deadlift',
  '0336': 'lunge',
  '0054': 'lunge',
  '0294': 'bicep_curl',
  '0416': 'bicep_curl',
  '0031': 'bicep_curl',
  '0405': 'shoulder_press',
  '0426': 'shoulder_press',
  '0091': 'shoulder_press',
};

// Exercises the skeleton demo performs with the same equipment.
export const MOTION_DEMO = {
  '0413': 'squat',
  '0662': 'pushup',
  '0032': 'deadlift',
  3470: 'lunge',
  '0294': 'bicep_curl',
  1456: 'shoulder_press',
};

export const mediaPath = (file) => `/library/${file}`;

export const describeSet = (s) =>
  `${s.weight} kg × ${s.reps}${s.difficulty ? `, difficulty ${s.difficulty}/10` : ''}${s.rest ? `, ${s.rest} s rest` : ''}`;

let cache = null;

export function useCatalog() {
  const [state, setState] = useState({ list: [], byId: new Map(), loading: true, error: '' });

  useEffect(() => {
    let alive = true;
    cache =
      cache ||
      fetch('/library/exercises.json').then((r) => {
        if (!r.ok) throw new Error('library');
        return r.json();
      });
    cache
      .then((list) => alive && setState({ list, byId: new Map(list.map((x) => [x.id, x])), loading: false, error: '' }))
      .catch(() => {
        cache = null;
        if (alive) setState((s) => ({ ...s, loading: false, error: 'Could not load the exercise library.' }));
      });
    return () => {
      alive = false;
    };
  }, []);

  return state;
}
