import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Gauge, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { JOINT_LABELS, MOVEMENTS, READOUTS, measure, phaseStart } from '../../motion/side.js';
import { MUSCLE_LABELS, WORKING_MUSCLES } from '../../motion/muscles.js';
import { placeCallouts } from './callouts.js';
import './motion-stage.css';

// The flat drawing, for browsers that cannot draw 3D
const SkeletonDemo = lazy(() => import('../SkeletonDemo'));

const SPEEDS = [1, 0.5, 0.25];
// Where each angle is written, and on which side of its joint
const SPOT = {
  knee: ['nKnee', 1], frontKnee: ['nKnee', 1], backKnee: ['fKnee', -1], hip: ['nHip', -1],
  torso: ['waist', -1], elbow: ['nElbow', 1], body: ['nHip', 1], upperArm: ['nShoulder', -1],
};
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
// Camera views. yaw 0 looks at the athlete's side, yaw 90 head-on.
const VIEWS = [['hero', '3/4'], ['side', 'Side'], ['front', 'Front']];
const KNEES_OVER_TOES = new Set(['squat', 'lunge']); // worth a plumb line from the front

function angles(exercise, view, still) {
  const low = exercise === 'pushup'; // long and close to the floor
  if (view === 'side') return { yaw: 0, pitch: 4 };
  if (view === 'front') return { yaw: low ? 74 : 90, pitch: low ? 16 : 6 };
  if (still) return { yaw: 40, pitch: 11 };
  return { yaw: low ? 18 : 32, pitch: 9 };
}

/** The joints of a stage posture as vectors, which is what the angle measurements take. */
function vectors(pose, J) {
  const at = (name) => new THREE.Vector3().fromArray(pose, J[name] * 3);
  const side = (s) => Object.fromEntries(
    ['Hip', 'Knee', 'Ankle', 'Shoulder', 'Elbow', 'Wrist'].map((part) => [part.toLowerCase(), at(`${s}${part}`)]),
  );
  return { near: side('n'), far: side('f'), pelvis: at('pelvis'), neck: at('neck') };
}

/** The movement as a 3D body: `dimension` '3d' holds one position and turns it, '4d' plays it. */
export default function MotionStage({ exerciseId = 'squat', compact = false, dimension = '4d' }) {
  const [flat, setFlat] = useState(false);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(() => !reducedMotion());
  const [speed, setSpeed] = useState(0);
  const [moment, setMoment] = useState({ label: '', rep: 1, index: 0 });
  const [view, setView] = useState('hero');
  const spots = useRef(new WeakMap()); // where each angle box is now
  const leaders = useRef({});
  const boxRef = useRef(null);
  const stage = useRef(null);
  const joints = useRef(null);
  const labels = useRef({});
  const latest = useRef(moment);
  const exercise = useRef(exerciseId);
  exercise.current = exerciseId;

  // The angle boxes beside their joints. Returns true while one is still gliding into place.
  function place(screen, pose, dt) {
    const box = boxRef.current;
    if (!box || !joints.current) return false;
    const body = vectors(pose, joints.current);
    const items = READOUTS[exercise.current]
      .filter((name) => labels.current[name])
      .map((name) => {
        const [joint, side] = SPOT[name];
        return {
          el: labels.current[name],
          line: leaders.current[name],
          joint,
          side,
          value: `${Math.round(measure(name, body))}°`,
        };
      });
    return placeCallouts(items, {
      view: { w: box.clientWidth, h: box.clientHeight },
      now: screen,
      frames: screen.rep,
      memory: spots.current,
      dt,
      still: reducedMotion(),
    });
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([import('../../stage/stage.js'), import('../../stage/poseTrack.js')])
      .then(([{ createStage }, { J }]) => {
        if (cancelled) return;
        joints.current = J;
        stage.current = createStage(boxRef.current, {
          reducedMotion: reducedMotion(),
          freeCamera: true,
          onFrame: (frame) => {
            const moving = place(frame.screen, frame.pose, frame.dt);
            const next = latest.current;
            if (frame.label !== next.label || frame.rep !== next.rep) {
              latest.current = { label: frame.label, rep: frame.rep, index: frame.index };
              setMoment(latest.current);
            }
            return moving;
          },
        });
        setReady(true);
      })
      .catch(() => !cancelled && setFlat(true));
    return () => {
      cancelled = true;
      stage.current?.dispose();
      stage.current = null;
    };
  }, []);

  // Scrolling the page turns the athlete, like a turntable. Side and front views stay put,
  // since they are there to check form.
  useEffect(() => {
    if (!ready || reducedMotion() || view !== 'hero') return undefined;
    let last = window.scrollY;
    const spin = () => {
      const moved = window.scrollY - last;
      last = window.scrollY;
      stage.current?.turn(moved * 0.3);
    };
    window.addEventListener('scroll', spin, { passive: true });
    return () => window.removeEventListener('scroll', spin);
  }, [ready, view]);

  useEffect(() => {
    if (!ready) return;
    const still = dimension === '3d';
    const front = view === 'front';
    stage.current.setView(
      {
        exercise: exerciseId,
        ...angles(exerciseId, view, still),
        hold: still ? 0.8 : null,
        spread: still ? 0 : (compact ? 0.55 : 0.95) * (front ? 0.6 : 1),
        trail: front ? 'side' : 'back',
        // From the front the earlier poses would crowd the knees, so only their paths show
        echo: front ? 0 : 1,
        fill: exerciseId === 'pushup' ? 0.92 : 1,
        guides: front && KNEES_OVER_TOES.has(exerciseId),
        orbit: still && view === 'hero' ? 20 : 0, // side and front stay put
      },
      { newChapter: true },
    );
    stage.current.canvas.setAttribute(
      'aria-label',
      `3D skeleton doing a ${MOVEMENTS[exerciseId].title}. Drag or use the arrow keys to turn it, plus and minus to zoom.`,
    );
    window.dispatchEvent(new Event('formcheck:stage-ready'));
  }, [exerciseId, dimension, compact, ready, view]);

  if (flat) {
    return (
      <Suspense fallback={<div className="motion-demo"><div className="motion-stage motion-loading">Loading movement…</div></div>}>
        <SkeletonDemo exerciseId={exerciseId} compact={compact} />
      </Suspense>
    );
  }

  const movement = MOVEMENTS[exerciseId];
  const still = dimension === '3d';

  // Choosing the view already shown brings the camera back after turning or zooming
  function look(id) {
    if (id === view) stage.current?.recenter();
    else setView(id);
  }

  function play(value) {
    stage.current?.setPlaying(value);
    setPlaying(value);
  }

  function jump(direction) {
    const count = movement.phases.length;
    const next = (latest.current.index + direction + count) % count;
    stage.current?.seek(phaseStart(exerciseId, next) + 0.001);
    setPlaying(false);
  }

  function slower() {
    const next = (speed + 1) % SPEEDS.length;
    stage.current?.setSpeed(SPEEDS[next]);
    setSpeed(next);
  }

  return (
    <div className={`m3d ${compact ? 'compact' : ''}`}>
      <div className="m3d-view" ref={boxRef}>
        {!ready && <p className="m3d-loading" role="status">Loading movement…</p>}
        <svg className="m3d-leaders" aria-hidden="true">
          {READOUTS[exerciseId].map((name) => (
            <line key={`${exerciseId}-${name}`} ref={(el) => { leaders.current[name] = el; }} />
          ))}
        </svg>
        {READOUTS[exerciseId].map((name) => (
          <div key={`${exerciseId}-${name}`} className="m3d-label" aria-hidden="true" ref={(el) => { labels.current[name] = el; }}>
            <span>{JOINT_LABELS[name]}</span>
            <strong />
          </div>
        ))}
        <div className="m3d-tags">
          <span className="chip strong">{movement.title}</span>
          {!still && <span className="chip" data-testid="motion-phase">{moment.label}</span>}
        </div>
      </div>
      <div className="m3d-bar">
        {!still && (
          <div className="m3d-play">
            <span className="chip">Rep {moment.rep}</span>
            <span className="motion-buttons">
              <button type="button" className="chip-btn" onClick={() => jump(-1)} aria-label="Previous step">
                <SkipBack size={13} />
              </button>
              <button type="button" className="chip-btn" onClick={() => play(!playing)} aria-label={playing ? 'Pause' : 'Play'}>
                {playing ? <Pause size={13} /> : <Play size={13} />}
              </button>
              <button type="button" className="chip-btn" onClick={() => jump(1)} aria-label="Next step">
                <SkipForward size={13} />
              </button>
              <button type="button" className="chip-btn" onClick={slower} aria-label="Change speed">
                <Gauge size={13} />
                <span>{SPEEDS[speed]}x</span>
              </button>
              <button
                type="button"
                className="chip-btn"
                onClick={() => {
                  stage.current?.seek(0);
                  play(true);
                }}
                aria-label="Restart"
              >
                <RotateCcw size={13} />
              </button>
            </span>
          </div>
        )}
        <div className="m3d-views" role="group" aria-label="Camera view">
          {VIEWS.map(([id, name]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => look(id)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="m3d-foot">
        <p className="motion-muscles">
          <i aria-hidden="true" />
          Working: {WORKING_MUSCLES[exerciseId].map((m) => MUSCLE_LABELS[m]).join(', ')}
        </p>
        <p className="m3d-hint">
          <span className="with-mouse">Drag to turn. Ctrl + scroll to zoom.</span>
          <span className="with-touch">Swipe sideways to turn. Pinch to zoom.</span>
        </p>
      </div>
    </div>
  );
}
