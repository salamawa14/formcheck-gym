import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Gauge, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { JOINT_LABELS, MOVEMENTS, READOUTS, measure, momentAt, phaseStart, skeletonAt } from '../motion/side.js';
import { MUSCLE_LABELS, WORKING_MUSCLES } from '../motion/muscles.js';

const S = 200; // drawing units per metre
const HEAD_R = 0.105 * S;
const SPEEDS = [0.25, 0.5, 1];
const PLATE = { deadlift: 0.2 * S, shoulder_press: 0.13 * S };
// The squat reaches its arms forward for balance, so it is drawn without weights.
const BARE_HANDS = new Set(['squat']);
const LEFT_SIDE = new Set(['hip', 'upperArm', 'backKnee']);

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The space the whole rep needs, so the figure never jumps while it moves. */
function bounds(id) {
  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const take = (p, r = 0) => {
    minX = Math.min(minX, p.x * S - r);
    maxX = Math.max(maxX, p.x * S + r);
    maxY = Math.max(maxY, p.y * S + r);
  };
  for (const depth of [0, 0.25, 0.5, 0.75, 1]) {
    const pose = skeletonAt(id, depth);
    for (const side of [pose.near, pose.far]) Object.values(side).forEach((p) => take(p));
    take(pose.head, HEAD_R);
    pose.loads.forEach((load) => take(load.p, load.name === 'barbell' ? PLATE[id] || 0 : 16));
  }
  return { width: maxX - minX, height: maxY, project: (p) => ({ x: p.x * S - minX, y: maxY - p.y * S }) };
}

/**
 * Fit the figure into the stage. The figure scales with the stage, while the angle numbers are
 * placed in screen pixels so they read the same size in every exercise and on every screen.
 */
function layout(id, box, size) {
  const prone = id === 'pushup';
  const narrow = size.w < 360;
  const column = narrow ? 66 : 92;
  const left = !prone && READOUTS[id].some((j) => LEFT_SIDE.has(j)) ? column : 14;
  const right = prone ? 14 : column;
  const top = prone ? 56 : 8;
  const bottom = 10;
  const k = Math.max(0.2, Math.min((size.w - left - right) / box.width, (size.h - top - bottom) / box.height, 1.6));
  const x = left + (size.w - left - right - box.width * k) / 2;
  const y = top + (size.h - top - bottom - box.height * k) / 2;
  const screen = (p) => ({ x: x + p.x * k, y: y + p.y * k });
  return { ...size, prone, narrow, column, k, x, y, floor: y + box.height * k, right: x + box.width * k, screen };
}

const toward = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Unit vector at right angles to a segment, on the side that `hint` points to. */
function sideNormal(a, b, hint) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const n = { x: -dy / length, y: dx / length };
  return n.x * hint.x + n.y * hint.y >= 0 ? n : { x: -n.x, y: -n.y };
}

/** A muscle belly: an ellipse lying along part of a segment, pushed to one side of the bone. */
function belly(a, b, normal, { from = 0.12, to = 0.88, offset = 7, width = 8 }) {
  const start = toward(a, b, from);
  const end = toward(a, b, to);
  const cx = (start.x + end.x) / 2 + normal.x * offset;
  const cy = (start.y + end.y) / 2 + normal.y * offset;
  const rx = Math.hypot(end.x - start.x, end.y - start.y) / 2;
  const angle = (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI;
  return { cx, cy, rx, ry: width, angle };
}

function muscleShapes(id, j) {
  const list = [];
  const front = (v) => ({ x: v.x, y: -v.y });
  const back = (v) => ({ x: -v.x, y: v.y });
  // Biceps sit on the side the forearm folds towards; triceps on the other.
  const arm = () => {
    const bend = { x: j.wrist.x - j.elbow.x, y: j.wrist.y - j.elbow.y };
    const straight = sideNormal(j.shoulder, j.elbow, front(j.front.upperArm));
    const folded = sideNormal(j.shoulder, j.elbow, bend);
    const cross = Math.abs((j.elbow.x - j.shoulder.x) * bend.y - (j.elbow.y - j.shoulder.y) * bend.x);
    const biceps = cross > 250 ? folded : straight;
    return { biceps, triceps: { x: -biceps.x, y: -biceps.y } };
  };
  for (const name of WORKING_MUSCLES[id]) {
    if (name === 'quads') list.push(belly(j.hip, j.knee, sideNormal(j.hip, j.knee, front(j.front.thigh)), { offset: 7, width: 8 }));
    if (name === 'hamstrings') list.push(belly(j.hip, j.knee, sideNormal(j.hip, j.knee, back(j.front.thigh)), { offset: 7, width: 7 }));
    if (name === 'glutes') list.push(belly(j.hip, j.knee, sideNormal(j.hip, j.knee, back(j.front.thigh)), { offset: 6, width: 11, from: -0.14, to: 0.2 }));
    if (name === 'lowerBack') {
      const end = toward(j.waist, j.neck, 0.35);
      list.push(belly(j.pelvis, end, sideNormal(j.pelvis, end, back(j.front.chest)), { offset: 8, width: 6, from: 0.15, to: 1 }));
    }
    if (name === 'chest') list.push(belly(j.neck, j.waist, sideNormal(j.neck, j.waist, front(j.front.chest)), { offset: 10, width: 9, from: 0.08, to: 0.55 }));
    if (name === 'delts') list.push({ cx: j.shoulder.x, cy: j.shoulder.y, rx: 11, ry: 11, angle: 0 });
    if (name === 'biceps') list.push(belly(j.shoulder, j.elbow, arm().biceps, { offset: 5.5, width: 6.5 }));
    if (name === 'triceps') list.push(belly(j.shoulder, j.elbow, arm().triceps, { offset: 5.5, width: 6 }));
  }
  return list;
}

function arcPath(at, a, b, r) {
  const start = Math.atan2(a.y - at.y, a.x - at.x);
  const end = Math.atan2(b.y - at.y, b.x - at.x);
  let delta = end - start;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  while (delta < -Math.PI) delta += 2 * Math.PI;
  const p = (angle) => `${at.x + r * Math.cos(angle)} ${at.y + r * Math.sin(angle)}`;
  return `M ${p(start)} A ${r} ${r} 0 0 ${delta > 0 ? 1 : 0} ${p(end)}`;
}

/** Put the angle numbers beside the figure, level with their joint, without overlapping. */
function placeLabels(items, view) {
  const half = view.column / 2;
  if (view.prone) {
    const y = Math.max(20, view.y - 34);
    const row = [...items].sort((a, b) => a.at.x - b.at.x);
    let last = -Infinity;
    return row.map((item) => {
      const x = Math.min(view.w - 46, Math.max(46, item.at.x, last + 92));
      last = x;
      return { ...item, x, y };
    });
  }
  return ['left', 'right'].flatMap((side) => {
    const inColumn = items.filter((item) => LEFT_SIDE.has(item.joint) === (side === 'left')).sort((a, b) => a.at.y - b.at.y);
    const x = side === 'left' ? Math.max(half, view.x - half) : Math.min(view.w - half, view.right + half);
    let last = -Infinity;
    return inColumn.map((item) => {
      const y = Math.min(view.h - 28, Math.max(20, item.at.y - 4, last + 46));
      last = y;
      return { ...item, x, y };
    });
  });
}

function Figure({ id, box, view, depth, barPath }) {
  const pose = skeletonAt(id, depth);
  const project = box.project;
  const px = (n) => n / view.k; // n screen pixels, in drawing units
  const side = (limbs) => Object.fromEntries(Object.entries(limbs).map(([k, p]) => [k, project(p)]));
  const near = side(pose.near);
  const far = side(pose.far);
  const pelvis = project(pose.pelvis);
  const waist = project(pose.waist);
  const neck = project(pose.neck);
  const head = project(pose.head);
  const joints = { ...near, pelvis, waist, neck, front: pose.front };

  const bone = (a, b, key) => <line key={key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
  const leg = (l) => [
    bone(l.hip, l.knee, 'thigh'),
    bone(l.knee, l.ankle, 'shank'),
    bone(l.ankle, { x: l.toe.x, y: l.toe.y - 2 }, 'foot'),
  ];
  const arm = (l) => [bone(l.shoulder, l.elbow, 'upper'), bone(l.elbow, l.wrist, 'fore'), bone(l.wrist, l.hand, 'hand')];

  const geometry = {
    knee: [near.knee, near.hip, near.ankle],
    frontKnee: [near.knee, near.hip, near.ankle],
    backKnee: [far.knee, far.hip, far.ankle],
    hip: [near.hip, near.shoulder, near.knee],
    elbow: [near.elbow, near.shoulder, near.wrist],
    body: [near.hip, near.shoulder, near.ankle],
    torso: [pelvis, { x: pelvis.x, y: pelvis.y - 60 }, neck],
    upperArm: [near.shoulder, { x: near.shoulder.x, y: near.shoulder.y + 60 }, near.elbow],
  };
  const readouts = placeLabels(
    READOUTS[id].map((joint) => ({ joint, at: view.screen(geometry[joint][0]), value: Math.round(measure(joint, pose)) })),
    view,
  );

  const loads = BARE_HANDS.has(id) ? [] : pose.loads.map((load) => ({ ...load, at: project(load.p) }));
  const bar = loads.find((l) => l.name === 'barbell');
  const dumbbell = (name, className) => {
    const l = loads.find((x) => x.name === name);
    return l ? (
      <g className={className}>
        <circle cx={l.at.x} cy={l.at.y} r="14" />
        <circle cx={l.at.x} cy={l.at.y} r={px(3.5)} />
      </g>
    ) : null;
  };

  return (
    <>
      <line className="sk-floor" x1={Math.max(4, view.x - 36)} y1={view.floor + 2} x2={Math.min(view.w - 4, view.right + 36)} y2={view.floor + 2} />
      <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
        {barPath && <path className="sk-path" d={barPath} />}
        <g className="sk-far">
          {leg(far)}
          {arm(far)}
        </g>
        {dumbbell('dumbbellL', 'sk-weight far')}
        {bar && (
          <g className="sk-weight">
            <circle cx={bar.at.x} cy={bar.at.y} r={PLATE[id] || 28} />
            <circle cx={bar.at.x} cy={bar.at.y} r={px(3.5)} />
          </g>
        )}
        <g className="sk-bone">
          {bone(pelvis, waist, 'low')}
          {bone(waist, neck, 'up')}
          {bone(neck, toward(neck, head, 0.45), 'nape')}
          <circle cx={head.x} cy={head.y} r={HEAD_R - 3} />
        </g>
        <g className="sk-muscle">
          {muscleShapes(id, joints).map((m, i) => (
            <ellipse key={i} cx={m.cx} cy={m.cy} rx={m.rx} ry={m.ry} transform={`rotate(${m.angle} ${m.cx} ${m.cy})`} />
          ))}
        </g>
        <g className="sk-bone">
          {leg(near)}
          {arm(near)}
        </g>
        <g className="sk-joint">
          {[near.ankle, near.knee, near.hip, near.shoulder, near.elbow, near.wrist].map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={px(4.5)} />
          ))}
        </g>
        {dumbbell('dumbbellR', 'sk-weight')}
        {readouts.map(({ joint }) => {
          const [at, a, b] = geometry[joint];
          return (
            <g key={joint}>
              {(joint === 'torso' || joint === 'upperArm') && <line className="sk-reference" x1={at.x} y1={at.y} x2={a.x} y2={a.y} />}
              {joint !== 'body' && <path className="sk-arc" d={arcPath(at, a, b, joint === 'torso' ? 40 : 21)} />}
              {joint === 'body' && <line className="sk-reference accent" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />}
            </g>
          );
        })}
      </g>
      {readouts.map(({ joint, x, y, value }) => (
        <g key={joint}>
          <text className="sk-label" x={x} y={y}>{JOINT_LABELS[joint]}</text>
          <text className="sk-value" x={x} y={y + (view.narrow ? 19 : 22)}>{value}°</text>
        </g>
      ))}
    </>
  );
}

export default function SkeletonDemo({ exerciseId = 'squat', compact = false }) {
  const id = MOVEMENTS[exerciseId] ? exerciseId : 'squat';
  const movement = MOVEMENTS[id];
  const box = useMemo(() => bounds(id), [id]);
  const figureRef = useRef(null);
  const [size, setSize] = useState({ w: 420, h: 360 });
  useLayoutEffect(() => {
    const element = figureRef.current;
    const read = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width && height) setSize({ w: Math.round(width), h: Math.round(height) });
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const view = layout(id, box, size);
  // The path a barbell should follow, drawn once behind the figure.
  const barPath = useMemo(() => {
    if (movement.load?.type !== 'barbell') return '';
    return Array.from({ length: 21 }, (_, i) => {
      const load = skeletonAt(id, i / 20).loads[0];
      const p = box.project(load.p);
      return `${i ? 'L' : 'M'} ${p.x} ${p.y}`;
    }).join(' ');
  }, [id, movement, box]);

  const stageRef = useRef(null);
  const clock = useRef(0);
  const [playing, setPlaying] = useState(() => !reducedMotion());
  const [speedIndex, setSpeedIndex] = useState(2);
  const [time, setTime] = useState(0);

  useEffect(() => {
    // With reduced motion on, show the key position and let the person press play.
    clock.current = reducedMotion() ? phaseStart(id, 2) : 0;
    setTime(clock.current);
  }, [id]);

  useEffect(() => {
    if (!playing) return undefined;
    let frame = 0;
    let previous = performance.now();
    let drawn = 0;
    let visible = true;
    const watcher =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
          })
        : null;
    watcher?.observe(stageRef.current);
    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      const elapsed = Math.min(0.1, (now - previous) / 1000);
      previous = now;
      if (!visible) return;
      clock.current += elapsed * SPEEDS[speedIndex];
      if (now - drawn > 30) {
        drawn = now;
        setTime(clock.current);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      watcher?.disconnect();
    };
  }, [playing, speedIndex, id]);

  const moment = momentAt(id, time);

  function jump(direction) {
    const count = movement.phases.length;
    const next = (moment.index + direction + count) % count;
    clock.current = phaseStart(id, next) + 0.001;
    setTime(clock.current);
    setPlaying(false);
  }

  function restart() {
    clock.current = 0;
    setTime(0);
    setPlaying(true);
  }

  return (
    <div className={`motion-demo ${compact ? 'compact' : ''}`}>
      <div className="motion-stage" ref={stageRef}>
        <div className="motion-row">
          <span className="chip strong">{movement.title}</span>
          <span className="chip" data-testid="motion-phase">{moment.label}</span>
        </div>
        <svg
          ref={figureRef}
          viewBox={`0 0 ${view.w} ${view.h}`}
          role="img"
          aria-label={`Skeleton performing ${movement.title}, side view`}
          className={`motion-figure ${view.narrow ? 'narrow' : ''}`}
        >
          <Figure id={id} box={box} view={view} depth={moment.depth} barPath={barPath} />
        </svg>
        <div className="motion-row controls">
          <span className="chip">Rep {moment.rep}</span>
          <span className="motion-buttons">
            <button type="button" className="chip-btn" onClick={() => jump(-1)} aria-label="Previous step">
              <SkipBack size={13} />
            </button>
            <button type="button" className="chip-btn" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
              {playing ? <Pause size={13} /> : <Play size={13} />}
            </button>
            <button type="button" className="chip-btn" onClick={() => jump(1)} aria-label="Next step">
              <SkipForward size={13} />
            </button>
            <button type="button" className="chip-btn" onClick={() => setSpeedIndex((i) => (i + 1) % SPEEDS.length)} aria-label="Change speed">
              <Gauge size={13} />
              <span>{SPEEDS[speedIndex]}x</span>
            </button>
            <button type="button" className="chip-btn" onClick={restart} aria-label="Restart">
              <RotateCcw size={13} />
            </button>
          </span>
        </div>
      </div>
      <p className="motion-muscles">
        <i aria-hidden="true" />
        Working: {WORKING_MUSCLES[id].map((m) => MUSCLE_LABELS[m]).join(', ')}
      </p>
    </div>
  );
}
