// The 3D stage draws the same movement model as the demos in the app. Solving a pose takes
// many iterations (balance, knee tracking), so each exercise is solved once at fixed depths
// and every frame afterwards only blends between two neighbours.
import * as THREE from 'three';
import { skeletonAt } from '../motion/side.js';

const PARTS = ['hip', 'knee', 'ankle', 'heel', 'toe', 'shoulder', 'elbow', 'wrist', 'hand'];

/** Index of every joint inside a sample. n = right side (nearest in the side view), f = left. */
export const J = { pelvis: 0, waist: 1, neck: 2, head: 3 };
['n', 'f'].forEach((side, s) => {
  PARTS.forEach((part, i) => {
    J[`${side}${part[0].toUpperCase()}${part.slice(1)}`] = 4 + s * PARTS.length + i;
  });
});
export const JOINT_COUNT = 4 + PARTS.length * 2;
export const LOAD_OFFSET = JOINT_COUNT * 3; // then two weights: centre (3) and axis (3)
export const SAMPLE_SIZE = LOAD_OFFSET + 12;

const STEPS = 36;
// The squat reaches its arms forward for balance, so it is shown without weights.
const BARE_HANDS = new Set(['squat']);
const cache = new Map();

function solve(id, depth) {
  const pose = skeletonAt(id, depth);
  const out = new Float32Array(SAMPLE_SIZE);
  const put = (index, v) => out.set([v.x, v.y, v.z], index * 3);
  put(J.pelvis, pose.pelvis);
  put(J.waist, pose.waist);
  put(J.neck, pose.neck);
  put(J.head, pose.head);
  PARTS.forEach((part) => {
    const key = `${part[0].toUpperCase()}${part.slice(1)}`;
    put(J[`n${key}`], pose.near[part]);
    put(J[`f${key}`], pose.far[part]);
  });
  const loads = BARE_HANDS.has(id) ? [] : pose.loads;
  loads.slice(0, 2).forEach((load, i) => {
    const axis = new THREE.Vector3(0, 0, 1).applyQuaternion(load.q);
    out.set([load.p.x, load.p.y, load.p.z, axis.x, axis.y, axis.z], LOAD_OFFSET + i * 6);
  });
  return { data: out, loadType: loads.length ? (loads[0].name === 'barbell' ? 'barbell' : 'dumbbells') : null };
}

export function track(id) {
  if (cache.has(id)) return cache.get(id);
  const solved = Array.from({ length: STEPS + 1 }, (_, i) => solve(id, i / STEPS));
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  solved.forEach(({ data }) => {
    for (let i = 0; i < JOINT_COUNT; i += 1) box.expandByPoint(point.fromArray(data, i * 3));
    point.fromArray(data, J.head * 3);
    point.y += 0.13;
    box.expandByPoint(point);
  });
  box.min.y = Math.min(0, box.min.y);
  const result = { samples: solved.map((s) => s.data), loadType: solved[0].loadType, box };
  cache.set(id, result);
  return result;
}

/** Writes the posture at `depth` (0 to 1) into `out`. */
export function sample(id, depth, out) {
  const { samples } = track(id);
  const x = Math.min(1, Math.max(0, depth)) * STEPS;
  const i = Math.min(STEPS - 1, Math.floor(x));
  const t = x - i;
  const a = samples[i];
  const b = samples[i + 1];
  for (let k = 0; k < SAMPLE_SIZE; k += 1) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

// Every bone as [parent, child], listed from the hips outwards
const BONES = [
  ['pelvis', 'waist'], ['waist', 'neck'], ['neck', 'head'],
  ...['n', 'f'].flatMap((s) => [
    ['neck', `${s}Shoulder`], [`${s}Shoulder`, `${s}Elbow`], [`${s}Elbow`, `${s}Wrist`], [`${s}Wrist`, `${s}Hand`],
    ['pelvis', `${s}Hip`], [`${s}Hip`, `${s}Knee`], [`${s}Knee`, `${s}Ankle`], [`${s}Ankle`, `${s}Heel`], [`${s}Ankle`, `${s}Toe`],
  ]),
].map(([a, b]) => [J[a], J[b]]);

const u = new THREE.Vector3();
const v = new THREE.Vector3();
const w = new THREE.Vector3();
const turn = new THREE.Quaternion();
const part = new THREE.Quaternion();

/** The hand or hands that hold weight `i`, in a posture. */
function grip(pose, i, loadType, out) {
  if (loadType === 'barbell') return out.fromArray(pose, J.nHand * 3).add(w.fromArray(pose, J.fHand * 3)).multiplyScalar(0.5);
  return out.fromArray(pose, (i === 0 ? J.nHand : J.fHand) * 3);
}

/**
 * The posture a share `t` of the way from `a` to `b`. Each bone turns about its parent
 * instead of its ends sliding in straight lines, so limbs never shrink on the way.
 */
export function blend(a, b, t, out, loadA, loadB) {
  for (let k = 0; k < 3; k += 1) out[k] = a[k] + (b[k] - a[k]) * t;
  BONES.forEach(([parent, child]) => {
    u.fromArray(a, child * 3).sub(v.fromArray(a, parent * 3));
    w.fromArray(b, child * 3).sub(v.fromArray(b, parent * 3));
    const from = u.length();
    const to = w.length();
    if (from < 1e-5 || to < 1e-5) u.lerp(w, t);
    else {
      turn.setFromUnitVectors(u.divideScalar(from), w.divideScalar(to));
      part.identity().slerp(turn, t);
      u.applyQuaternion(part).multiplyScalar(from + (to - from) * t);
    }
    u.add(v.fromArray(out, parent * 3)).toArray(out, child * 3);
  });

  // Keep the lowest joint where it belongs, so that nothing sinks through the floor
  const lowest = (pose) => {
    let y = Infinity;
    for (let i = 0; i < JOINT_COUNT; i += 1) y = Math.min(y, pose[i * 3 + 1]);
    return y;
  };
  const lift = lowest(a) + (lowest(b) - lowest(a)) * t - lowest(out);
  for (let i = 0; i < JOINT_COUNT; i += 1) out[i * 3 + 1] += lift;

  // Weights travel with the hands that hold them
  for (let i = 0; i < 2; i += 1) {
    const o = LOAD_OFFSET + i * 6;
    if (!loadB) {
      for (let k = 0; k < 6; k += 1) out[o + k] = b[o + k];
      continue;
    }
    u.fromArray(b, o).sub(grip(b, i, loadB, v));
    if (loadA === loadB) {
      w.fromArray(a, o).sub(grip(a, i, loadA, v));
      u.lerp(w, 1 - t);
    }
    u.add(grip(out, i, loadB, v)).toArray(out, o);
    u.fromArray(b, o + 3);
    if (loadA === loadB) u.lerp(w.fromArray(a, o + 3), 1 - t).normalize();
    u.toArray(out, o + 3);
  }
  return out;
}
