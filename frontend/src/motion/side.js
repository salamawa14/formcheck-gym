// The skeleton is a side view of the same movement model the coach was tuned with:
// poses.js describes where every segment should be at a given depth of the rep, and this
// file picks out the joints seen from the athlete's right side (x = forwards, y = up).
import * as THREE from 'three';
import { EXERCISES, loadsFor } from './poses.js';
import { FOOT, LEN } from './body.js';

export const MOVEMENTS = EXERCISES;

const point = (frame, x, y, z = 0) => new THREE.Vector3(x, y, z).applyQuaternion(frame.q).add(frame.p);
const degrees = (a, b) => THREE.MathUtils.radToDeg(a.angleTo(b));
const jointAngle = (a, b, c) => degrees(a.clone().sub(b), c.clone().sub(b));
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

function limbs(f, side) {
  return {
    hip: f[`thigh${side}`].p,
    knee: f[`shank${side}`].p,
    ankle: f[`foot${side}`].p,
    heel: point(f[`foot${side}`], FOOT.heelX, FOOT.soleY),
    toe: point(f[`foot${side}`], FOOT.toeX, FOOT.soleY),
    shoulder: f[`upperArm${side}`].p,
    elbow: f[`forearm${side}`].p,
    wrist: f[`hand${side}`].p,
    hand: point(f[`hand${side}`], -0.02, -0.08),
  };
}

/** Which way the front of a body part faces, as seen from the side. */
const facing = (frame) => new THREE.Vector3(1, 0, 0).applyQuaternion(frame.q);

export function skeletonAt(id, depth) {
  const { frames: f } = EXERCISES[id].pose(depth);
  const near = limbs(f, 'R');
  const far = limbs(f, 'L');
  return {
    near,
    far,
    pelvis: f.pelvis.p,
    waist: f.chest.p,
    neck: point(f.chest, 0, LEN.chest),
    head: point(f.head, 0, 0.14),
    front: { pelvis: facing(f.pelvis), chest: facing(f.chest), thigh: facing(f.thighR), upperArm: facing(f.upperArmR) },
    loads: loadsFor(id, f),
  };
}

// The joints worth watching in each movement, measured in three dimensions.
export const READOUTS = {
  squat: ['knee', 'hip', 'torso'],
  pushup: ['elbow', 'body'],
  deadlift: ['hip', 'knee', 'torso'],
  lunge: ['frontKnee', 'backKnee', 'torso'],
  bicep_curl: ['elbow', 'upperArm'],
  shoulder_press: ['elbow', 'torso'],
};

export const JOINT_LABELS = {
  knee: 'Knee',
  hip: 'Hip',
  torso: 'Torso lean',
  elbow: 'Elbow',
  body: 'Body line',
  frontKnee: 'Front knee',
  backKnee: 'Back knee',
  upperArm: 'Upper arm',
};

export function measure(joint, pose) {
  const { near, far, pelvis, neck } = pose;
  switch (joint) {
    case 'knee':
    case 'frontKnee':
      return jointAngle(near.hip, near.knee, near.ankle);
    case 'backKnee':
      return jointAngle(far.hip, far.knee, far.ankle);
    case 'hip':
      return jointAngle(near.shoulder, near.hip, near.knee);
    case 'torso':
      return degrees(neck.clone().sub(pelvis), UP);
    case 'elbow':
      return jointAngle(near.shoulder, near.elbow, near.wrist);
    case 'body':
      return jointAngle(near.shoulder, near.hip, near.ankle);
    case 'upperArm':
      return degrees(near.elbow.clone().sub(near.shoulder), DOWN);
    default:
      return 0;
  }
}

const smooth = (t) => t * t * (3 - 2 * t);
const ramp = (a, b, x) => smooth(Math.min(1, Math.max(0, (x - a) / (b - a))));

/** The share of a movement covered after a share `t` of its time, given a curve of its speed. */
function travel(speed, steps = 120) {
  const total = [0];
  for (let i = 0; i < steps; i += 1) total.push(total[i] + speed((i + 0.5) / steps));
  return (t) => {
    const x = Math.min(1, Math.max(0, t)) * steps;
    const i = Math.min(steps - 1, Math.floor(x));
    return (total[i] + (total[i + 1] - total[i]) * (x - i)) / total[steps];
  };
}
// Lowering a weight is controlled: ease in, hold a steady speed, ease out
const lowering = travel((t) => ramp(0, 0.3, t) * (1 - ramp(0.66, 1, t)));
// Lifting is quick off the mark, slows a little at the sticking point, then settles at the top
const lifting = travel((t) => ramp(0, 0.16, t) * (1 - ramp(0.6, 1, t)) * (1 - 0.3 * Math.exp(-(((t - 0.42) / 0.1) ** 2))));

// The curl and the press lift as the depth grows; the others lift on the way back
const LIFTS_OUTWARD = new Set(['bicep_curl', 'shoulder_press']);

/** How hard the working muscles pull, 0 to 1: most while lifting out of the far end. */
function effortOf(id, from, to, lifts, depth, t) {
  if (from === to) {
    if (to === 0) return id === 'shoulder_press' ? 0.45 : 0.18; // at the start (the press holds the bar)
    return id === 'bicep_curl' ? 1 : id === 'shoulder_press' ? 0.55 : 0.85; // paused at the far end
  }
  if (!lifts) return 0.25 + 0.5 * (id === 'shoulder_press' ? 1 - depth : depth);
  return id === 'bicep_curl' ? 0.6 + 0.4 * ramp(0, 0.7, t) : 1 - 0.55 * ramp(0.55, 1, t);
}

export const cycleSeconds = (id) => EXERCISES[id].phases.reduce((sum, p) => sum + p[1], 0);
export const phaseStart = (id, index) => EXERCISES[id].phases.slice(0, index).reduce((sum, p) => sum + p[1], 0);

/** Where the rep is after `time` seconds. */
export function momentAt(id, time) {
  const { phases } = EXERCISES[id];
  const total = cycleSeconds(id);
  let t = ((time % total) + total) % total;
  for (let index = 0; index < phases.length; index += 1) {
    const [label, seconds, from, to] = phases[index];
    if (t < seconds || index === phases.length - 1) {
      const u = Math.min(1, t / seconds);
      const lifts = from !== to && (to > from) === LIFTS_OUTWARD.has(id);
      const depth = from === to ? from : from + (to - from) * (lifts ? lifting : lowering)(u);
      return { index, label, depth, effort: effortOf(id, from, to, lifts, depth, u), rep: Math.floor(time / total) + 1 };
    }
    t -= seconds;
  }
  return { index: 0, label: phases[0][0], depth: 0, effort: 0.18, rep: 1 };
}
