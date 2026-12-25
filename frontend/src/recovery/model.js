// A simple recovery estimate from the training you actually recorded: every hard set adds
// fatigue to the muscles it works, and that fatigue fades over about a day and a half.
// It is a training aid, not a medical measurement.
import { FORM_CHECK } from '../components/library/catalog';

export const MUSCLE_NAMES = {
  shoulders: 'Shoulders',
  chest: 'Chest',
  biceps: 'Biceps',
  forearms: 'Forearms',
  core: 'Core',
  quads: 'Quadriceps',
  upperBack: 'Upper back',
  triceps: 'Triceps',
  lowerBack: 'Lower back',
  glutes: 'Glutes',
  hamstrings: 'Hamstrings',
  calves: 'Calves',
};
export const MUSCLE_IDS = Object.keys(MUSCLE_NAMES);

export const STATE_LABELS = { ready: 'Ready', recovering: 'Recovering', fatigued: 'Fatigued' };
export const STATE_NOTES = {
  ready: 'Fine for a hard session today.',
  recovering: 'Train it at a moderate effort, around 6 out of 10.',
  fatigued: 'Skip heavy sets. Walking or mobility work is enough.',
};

const READY = 80;
export const stateOf = (readiness) => (readiness >= READY ? 'ready' : readiness >= 55 ? 'recovering' : 'fatigued');

// Muscle names used by the exercise library, grouped into the twelve areas on the body map.
const FROM_LIBRARY = {
  abs: 'core', obliques: 'core', core: 'core', abdominals: 'core', 'lower abs': 'core',
  pectorals: 'chest', chest: 'chest', 'upper chest': 'chest', 'serratus anterior': 'chest',
  biceps: 'biceps', brachialis: 'biceps', triceps: 'triceps',
  forearms: 'forearms', 'wrist flexors': 'forearms', 'wrist extensors': 'forearms', 'grip muscles': 'forearms',
  delts: 'shoulders', shoulders: 'shoulders', deltoids: 'shoulders', 'rear deltoids': 'shoulders', 'rotator cuff': 'shoulders',
  'upper back': 'upperBack', back: 'upperBack', lats: 'upperBack', 'latissimus dorsi': 'upperBack',
  traps: 'upperBack', trapezius: 'upperBack', rhomboids: 'upperBack', 'levator scapulae': 'upperBack',
  spine: 'lowerBack', 'lower back': 'lowerBack',
  quads: 'quads', quadriceps: 'quads', adductors: 'quads', 'inner thighs': 'quads',
  glutes: 'glutes', abductors: 'glutes', hamstrings: 'hamstrings', calves: 'calves', soleus: 'calves',
};

// The same for the movements the camera coach counts.
const FROM_CAMERA = {
  squat: { primary: ['quads', 'glutes'], secondary: ['hamstrings', 'lowerBack', 'core'] },
  pushup: { primary: ['chest', 'triceps'], secondary: ['shoulders', 'core'] },
  deadlift: { primary: ['glutes', 'hamstrings', 'lowerBack'], secondary: ['upperBack', 'forearms', 'quads'] },
  lunge: { primary: ['quads', 'glutes'], secondary: ['hamstrings', 'calves'] },
  bicep_curl: { primary: ['biceps'], secondary: ['forearms'] },
  shoulder_press: { primary: ['shoulders'], secondary: ['triceps', 'upperBack', 'core'] },
};

/** The server stores UTC times without saying so. */
export const serverDate = (value) => new Date(/(z|[+-]\d\d:?\d\d)$/i.test(value) ? value : `${value}Z`);

export function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
const dayNumber = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};
export const daysAgo = (key, today = dayKey()) => Math.round(dayNumber(today) - dayNumber(key));

/** One list of training entries, from the set log and from camera-checked sets. */
export function buildSessions(logs = [], workouts = [], byId = new Map()) {
  const sessions = logs.map((log) => {
    const exercise = byId.get(log.exercise_id);
    const primary = exercise ? [FROM_LIBRARY[exercise.target]].filter(Boolean) : [];
    const secondary = [...new Set((exercise?.secondary || []).map((s) => FROM_LIBRARY[s]))].filter(
      (m) => m && !primary.includes(m),
    );
    return {
      date: log.date,
      title: exercise?.name || 'Exercise',
      primary,
      secondary,
      effort: log.sets.reduce((sum, s) => sum + (Number(s.difficulty) || 7) / 10, 0),
      sets: log.sets.length,
      volume: log.sets.reduce((sum, s) => sum + (Number(s.weight) || 0) * (Number(s.reps) || 0), 0),
      source: 'log',
    };
  });
  // A set that was both written down and checked on camera is only counted once.
  const logged = new Set(logs.map((l) => `${l.date}:${FORM_CHECK[l.exercise_id]}`));
  for (const w of workouts) {
    const date = dayKey(serverDate(w.created_at));
    const muscles = FROM_CAMERA[w.exercise_id];
    if (!muscles || !w.total_reps || logged.has(`${date}:${w.exercise_id}`)) continue;
    sessions.push({
      date,
      title: w.exercise_name,
      ...muscles,
      effort: Math.min(4, w.total_reps / 10) * 0.7,
      sets: 1,
      volume: 0,
      source: 'camera',
    });
  }
  return sessions.sort((a, b) => b.date.localeCompare(a.date));
}

export function muscleStatuses(sessions, today = dayKey()) {
  return MUSCLE_IDS.map((id) => {
    let fatigue = 0;
    let last = null;
    for (const session of sessions) {
      const points = session.primary.includes(id) ? 12 : session.secondary.includes(id) ? 5 : 0;
      const age = daysAgo(session.date, today);
      if (!points || age < 0) continue;
      fatigue += points * session.effort * Math.exp((-age * 24) / 36);
      if (!last || session.date > last.date) last = session;
    }
    const readiness = Math.round(Math.max(10, 100 - fatigue));
    const limit = 100 - READY;
    const daysToReady = readiness < READY ? Math.ceil((36 * Math.log(fatigue / limit)) / 24) || 1 : 0;
    return { id, readiness, daysToReady, last };
  });
}
