import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, Moon, Sun } from 'lucide-react';
import BrandMark from '../BrandMark';
import ExerciseDemoStage from '../ExerciseDemoStage';
import './landing.css';

// What the coach checks in each exercise and from where the camera has to see it.
// Kept in step with CAMERA_CHECKS in backend/app/exercise_analyzer.py.
const LIFTS = [
  { id: 'squat', name: 'Squat', checks: [['Depth', 'side or front'], ['Back lean', 'side'], ['Knees caving in', 'front']] },
  { id: 'pushup', name: 'Push-Up', checks: [['Depth and lockout', 'side'], ['Straight body line', 'side']] },
  { id: 'deadlift', name: 'Deadlift', checks: [['Hip hinge', 'side'], ['Back position', 'side']] },
  { id: 'lunge', name: 'Lunge', checks: [['Knee depth', 'side'], ['Upright torso', 'side']] },
  { id: 'bicep_curl', name: 'Bicep Curl', checks: [['Full curl', 'side'], ['No body swing', 'side']] },
  { id: 'shoulder_press', name: 'Shoulder Press', checks: [['Full lockout', 'side or front'], ['Both arms even', 'front'], ['Lower-back arch', 'side']] },
];

// The camera for each part of the story, and how far through its repetitions the athlete is
// when that part is in the middle of the screen (1 = one full rep, 0.5 = at the bottom).
// yaw 0 = from the side, 90 = from the front. `body` is how solid the see-through body is.
const CHAPTERS = [
  { key: 'intro', yaw: 34, pitch: 9, spread: 0.9, body: 1, exercise: 'squat', rep: 0 },
  { key: 'side', yaw: 0, pitch: 3, spread: 0.16, body: 0.6, exercise: 'squat', rep: 0.5, readouts: true },
  { key: 'front', yaw: 90, pitch: 6, spread: 0, body: 0.6, exercise: 'squat', rep: 0.56, guides: true },
  { key: 'six', yaw: 38, pitch: 11, spread: 0.5, body: 1, rep: 1, repEnd: 2 },
  { key: 'time', yaw: 4, pitch: 7, spread: 1.3, body: 0.45, exercise: 'squat', rep: 2.5 },
  // One full turn around the athlete on the way to the end
  { key: 'start', yaw: -322, pitch: 12, spread: 0.7, body: 1, exercise: 'squat', rep: 4 },
];

const DRUM_STEP = 40; // degrees between two names on the turning list

const sideBySide = () => window.matchMedia('(min-width: 901px)').matches;
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v) => Math.min(1, Math.max(0, v));

/** Angle at `b`, in whole degrees, between the joints of a pose sample. */
function angle(pose, a, b, c) {
  const u = [0, 1, 2].map((k) => pose[a * 3 + k] - pose[b * 3 + k]);
  const v = c === null ? [0, 1, 0] : [0, 1, 2].map((k) => pose[c * 3 + k] - pose[b * 3 + k]);
  const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
  return Math.round((Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI);
}

export default function LandingPage({ theme, onToggleTheme, onSignIn, onRegister }) {
  const [chapter, setChapter] = useState(0);
  const [lift, setLift] = useState(0); // which of the six is on the drum
  const [mistake, setMistake] = useState(false);
  const [noWebGL, setNoWebGL] = useState(false);
  const [ready, setReady] = useState(false);
  const [onStage, setOnStage] = useState('squat');

  const stageRef = useRef(null); // the 3D stage, once loaded
  const boxRef = useRef(null);
  const sectionRefs = useRef([]);
  const drumRef = useRef(null);
  const chapterRef = useRef(0);
  const viewRef = useRef({ ...CHAPTERS[0], shiftX: sideBySide() ? 0.21 : 0 });
  const timing = useRef(null); // turns a rep position into seconds of the movement
  const labels = useRef({});
  const phaseName = useRef(null);
  const depthBar = useRef(null);

  // Where the text is read: the middle of the screen, or of the space under the figure on phones
  function readingLine() {
    const stacked = !sideBySide();
    const box = boxRef.current;
    const top = stacked && box ? box.parentElement.getBoundingClientRect().bottom : 64;
    const half = (window.innerHeight - top) / 2;
    return { half, focus: top + half };
  }

  // Camera and movement from how far the reader has scrolled
  function updateView() {
    const sections = sectionRefs.current.filter(Boolean);
    if (sections.length !== CHAPTERS.length) return;
    const { half, focus } = readingLine();
    const anchors = [];
    sections.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const c = CHAPTERS[i];
      if (c.key === 'six') {
        anchors.push({ y: r.top + half, chapter: i, rep: c.rep });
        anchors.push({ y: r.bottom - half, chapter: i, rep: c.repEnd });
      } else anchors.push({ y: r.top + r.height / 2, chapter: i, rep: c.rep });
    });

    let k = 0;
    while (k < anchors.length - 1 && anchors[k + 1].y <= focus) k += 1;
    let next = Math.min(k + 1, anchors.length - 1);
    let raw = next === k ? 0 : clamp((focus - anchors[k].y) / (anchors[next].y - anchors[k].y));
    // At the very end the last part may sit below the middle of the screen
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
      k = anchors.length - 1;
      next = k;
      raw = 0;
    }

    const from = CHAPTERS[anchors[k].chapter];
    const to = CHAPTERS[anchors[next].chapter];
    // The pinned list of lifts has two anchors, its start and its end; between them it turns
    const listStart = anchors.findIndex((a) => CHAPTERS[a.chapter].key === 'six');
    const browsing = k === listStart;
    let rep = mix(anchors[k].rep, anchors[next].rep, raw);
    let position = k > listStart ? LIFTS.length : 0; // how far along the list
    if (browsing) position = raw * LIFTS.length;
    const liftIndex = Math.min(LIFTS.length - 1, Math.floor(position));
    if (browsing) rep = anchors[k].rep + (position - liftIndex);

    // Hold each camera while its text is being read, and move between them in the middle
    const t = (() => {
      const held = clamp((raw - 0.25) / 0.5);
      return held * held * (3 - 2 * held);
    })();
    const current = t < 0.5 ? from : to;
    const exercise = current.exercise ?? LIFTS[liftIndex].id;
    const view = {
      yaw: mix(from.yaw, to.yaw, t),
      pitch: mix(from.pitch, to.pitch, t),
      spread: mix(from.spread, to.spread, t),
      body: mix(from.body, to.body, t),
      shiftX: sideBySide() ? 0.21 : 0,
      exercise,
      guides: Boolean(current.guides),
      readouts: Boolean(current.readouts),
    };
    viewRef.current = view;

    const drum = drumRef.current;
    if (drum) {
      const shown = browsing ? Math.min(LIFTS.length - 0.5, Math.max(0.5, position)) - 0.5 : Math.min(LIFTS.length - 1, position);
      drum.style.setProperty('--spin', `${(shown * DRUM_STEP).toFixed(2)}deg`);
    }
    setLift(liftIndex);
    setOnStage(exercise);

    const nearest = sections.indexOf(sections[t < 0.5 ? anchors[k].chapter : anchors[next].chapter]);
    const changed = chapterRef.current !== nearest;
    chapterRef.current = nearest;
    if (changed) setChapter(nearest);

    const stage = stageRef.current;
    if (!stage) return;
    stage.setView(view, { newChapter: changed });
    // At the very top the athlete practises by itself; after that the scroll moves it
    stage.scrub(window.scrollY < 8 ? null : timing.current(exercise, rep));
  }

  // Called by the stage after each drawn frame
  function handleFrame({ screen, pose, depth, label }) {
    const view = viewRef.current;
    const J = labels.current.joints;
    const place = (key, at, text, visible, before = false) => {
      const el = labels.current[key];
      if (!el) return;
      el.style.opacity = visible ? '1' : '0';
      if (!visible) return;
      const max = boxRef.current.clientWidth - el.offsetWidth - 4;
      const x = before ? at.x - el.offsetWidth - 18 : at.x + 18; // beside the joint, on the given side
      el.style.transform = `translate(${Math.max(4, Math.min(max, x))}px, ${at.y - 14}px)`;
      if (el.lastChild.textContent !== text) el.lastChild.textContent = text;
    };
    if (J) {
      place('knee', screen.nKnee, `${angle(pose, J.nHip, J.nKnee, J.nAnkle)}°`, view.readouts);
      place('hip', screen.nHip, `${angle(pose, J.nShoulder, J.nHip, J.nKnee)}°`, view.readouts, true);
      place('back', { x: (screen.neck.x + screen.waist.x) / 2, y: (screen.neck.y + screen.waist.y) / 2 }, `${angle(pose, J.neck, J.pelvis, null)}°`, view.readouts, true);
    }
    place('knees', screen.fKnee, '', view.guides);
    if (depthBar.current) depthBar.current.style.setProperty('--depth', depth.toFixed(3));
    if (phaseName.current && phaseName.current.textContent !== label) phaseName.current.textContent = label;
  }

  const frameRef = useRef(handleFrame);
  frameRef.current = handleFrame;

  useEffect(() => {
    let cancelled = false;
    window.scrollTo(0, 0);
    Promise.all([import('../../stage/stage.js'), import('../../stage/poseTrack.js'), import('../../motion/side.js')])
      .then(([{ createStage }, { J }, { MOVEMENTS, cycleSeconds, phaseStart }]) => {
        if (cancelled || !boxRef.current) return;
        labels.current.joints = J;
        // A rep: down in the first half, a short stop at the bottom, then up
        timing.current = (id, rep) => {
          const whole = Math.floor(rep);
          const f = rep - whole;
          const seconds = MOVEMENTS[id].phases.map((p) => p[1]);
          let t;
          if (f <= 0.5) t = phaseStart(id, 1) + (f / 0.5) * seconds[1];
          else if (f <= 0.6) t = phaseStart(id, 2) + ((f - 0.5) / 0.1) * seconds[2];
          else t = phaseStart(id, 3) + ((f - 0.6) / 0.4) * seconds[3];
          return whole * cycleSeconds(id) + t;
        };
        stageRef.current = createStage(boxRef.current, {
          reducedMotion: reducedMotion(),
          onFrame: (data) => frameRef.current(data),
        });
        stageRef.current.setView(viewRef.current);
        stageRef.current.flyIn();
        setReady(true);
        updateView();
        window.dispatchEvent(new Event('formcheck:stage-ready'));
      })
      .catch(() => !cancelled && setNoWebGL(true));
    const onScroll = () => updateView();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelled = true;
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      stageRef.current?.dispose();
      stageRef.current = null;
    };
  }, []);

  useEffect(() => {
    stageRef.current?.setMistake(mistake);
  }, [mistake]);

  const onStageName = LIFTS.find((l) => l.id === onStage).name;

  useEffect(() => {
    stageRef.current?.canvas.setAttribute(
      'aria-label',
      `3D skeleton doing a ${onStageName}. Use the left and right arrow keys to turn it.`,
    );
  }, [onStageName, ready]);

  const calmScroll = () => (reducedMotion() ? 'auto' : 'smooth');

  function goTo(index) {
    sectionRefs.current[index]?.scrollIntoView({ block: 'center', behavior: calmScroll() });
  }

  // Scrolls to the part of the story that shows one lift
  function goToLift(index) {
    const section = sectionRefs.current[CHAPTERS.findIndex((c) => c.key === 'six')];
    if (!section) return;
    const { half, focus } = readingLine();
    const r = section.getBoundingClientRect();
    const start = window.scrollY + r.top + half - focus;
    const end = window.scrollY + r.bottom - half - focus;
    window.scrollTo({ top: start + ((index + 0.55) / LIFTS.length) * (end - start), behavior: calmScroll() });
  }

  const section = (index, extra = '') => ({
    ref: (el) => { sectionRefs.current[index] = el; },
    className: `lp-part ${extra} ${chapter === index ? 'is-current' : ''}`,
  });
  const current = LIFTS[lift];

  return (
    <div className="lp">
      <header className="lp-top">
        <div className="brand">
          <BrandMark />
          <span className="brand-title">FormCheck Gym</span>
        </div>
        <div className="lp-top-actions">
          <button type="button" className="btn btn-secondary btn-icon" onClick={onToggleTheme} aria-label="Switch dark or light theme">
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button type="button" id="lp-sign-in" className="btn btn-secondary" onClick={onSignIn}>Sign in</button>
          <button type="button" id="lp-register" className="btn btn-primary lp-top-register" onClick={onRegister}>Create account</button>
        </div>
      </header>

      <div className="lp-body">
        <div className="lp-stage">
          <div className="lp-view" ref={boxRef}>
            {noWebGL ? (
              <div className="lp-fallback"><ExerciseDemoStage exerciseId={onStage} compact /></div>
            ) : (
              <>
                {[['knee', 'Knee'], ['hip', 'Hip'], ['back', 'Back lean']].map(([key, name]) => (
                  <div key={key} className="lp-label" ref={(el) => { labels.current[key] = el; }} aria-hidden="true">
                    <span>{name}</span>
                    <strong />
                  </div>
                ))}
                <div
                  className={`lp-label lp-label-knees ${mistake ? 'is-bad' : ''}`}
                  ref={(el) => { labels.current.knees = el; }}
                  aria-hidden="true"
                >
                  <span>{mistake ? 'Knees caving in' : 'Knees in line with feet'}</span>
                  <strong />
                </div>
              </>
            )}
          </div>

          {!noWebGL && (
            <div className="lp-hud" aria-hidden="true">
              <strong>{onStageName}</strong>
              <span ref={phaseName} />
              <i ref={depthBar} />
            </div>
          )}
        </div>

        <main className="lp-story">
          <section {...section(0)}>
            <div className="lp-card">
              <h1>Learn the right way to move.</h1>
              <p>
                Watch each lift in 3D from any side, then film your own set. The coach counts your reps and tells you
                what to fix.
              </p>
              <div className="lp-actions">
                <button type="button" className="btn btn-primary lp-big" onClick={onRegister}>Create free account</button>
                <button type="button" id="lp-how" className="btn btn-secondary lp-big" onClick={() => goTo(1)}>
                  <ArrowDown size={17} /> See how it works
                </button>
              </div>
              {!noWebGL && <p className="lp-hint">Scroll down and the skeleton squats with you.</p>}
            </div>
          </section>

          <section {...section(1)}>
            <div className="lp-card">
              <h2>A side camera measures your depth</h2>
              <p>
                Put your camera beside you. The coach reads how far your knees and hips bend and how much your back leans
                forward, frame by frame.
              </p>
            </div>
          </section>

          <section {...section(2)}>
            <div className="lp-card">
              <h2>A front camera watches your knees</h2>
              <p>
                Knees that fold inwards only show when the camera faces you. When a video cannot show something, your
                report says it was not checked.
              </p>
              {!noWebGL && (
                <button type="button" className="btn btn-secondary lp-big" aria-pressed={mistake} onClick={() => setMistake(!mistake)}>
                  {mistake ? 'Show correct form' : 'Show the mistake'}
                </button>
              )}
            </div>
          </section>

          <section {...section(3, 'lp-six')}>
            <div className="lp-pin">
              <h2>Six exercises to practise</h2>
              <p>Keep scrolling. The list turns and the skeleton does each one.</p>
              <div className="lp-drum" ref={drumRef} role="group" aria-label="Exercise">
                <div className="lp-drum-ring">
                  {LIFTS.map((l, i) => (
                    <button
                      key={l.id}
                      type="button"
                      className={lift === i ? 'active' : ''}
                      aria-pressed={lift === i}
                      style={{ '--turn': `${-i * DRUM_STEP}deg` }}
                      onClick={() => goToLift(i)}
                      // A name turned to the back of the drum comes round when the keyboard reaches it
                      onFocus={(e) => e.target.matches(':focus-visible') && goToLift(i)}
                    >
                      {l.name}
                    </button>
                  ))}
                </div>
              </div>
              <table className="lp-checks">
                <thead>
                  <tr><th scope="col">{current.name} check</th><th scope="col">Camera</th></tr>
                </thead>
                <tbody key={current.id}>
                  {current.checks.map(([name, camera], row) => (
                    <tr key={name} style={{ '--row': row }}><td>{name}</td><td>{camera}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section {...section(4)}>
            <div className="lp-card">
              <h2>A rep is a movement, not a picture</h2>
              <p>
                {noWebGL
                  ? 'Use the buttons on the figure to go through the rep one step at a time.'
                  : 'The faded figures are the moments just before this one, and the coloured lines trace the hips and head. Scroll down to lower into the squat, scroll up to rise.'}
              </p>
            </div>
          </section>

          <section {...section(5)}>
            <div className="lp-card">
              <h2>From your video to a clear answer</h2>
              <ol className="lp-steps">
                <li>Record a set, or upload a video you already have.</li>
                <li>The app finds your joints and counts your reps.</li>
                <li>You get advice in everyday words, and a PDF report with the angles.</li>
              </ol>
              <p>Also inside: an exercise library, a weekly plan, a training log, and a posture check from three photos.</p>
              <div className="lp-actions">
                <button type="button" id="lp-start" className="btn btn-primary lp-big" onClick={onRegister}>Create free account</button>
                <button type="button" className="btn btn-secondary lp-big" onClick={onSignIn}>Sign in</button>
              </div>
              <p className="lp-hint">FormCheck Gym is a training aid. It does not diagnose injuries.</p>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
