// The six exercises. For a depth value d (0 = start of the rep, 1 = the far end) each pose
// function describes the posture the athlete is trying to hold. side.js reads the joints from
// it and SkeletonDemo draws them.
import * as THREE from 'three';
import { LEN, HIP_Z, SHOULDER_Z, FOOT, PALM_DEPTH, segments } from './body.js';

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
const RAD = Math.PI / 180;
const Z = V(0, 0, 1);
const Y = V(0, 1, 0);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (t) => t * t * (3 - 2 * t);
const qz = (a) => new THREE.Quaternion().setFromAxisAngle(Z, a);
const qy = (a) => new THREE.Quaternion().setFromAxisAngle(Y, a);
const SEGMENTS = segments();
const ANKLE_Y = -FOOT.soleY;
const ARM = LEN.upperArm + LEN.forearm;
const SIDES = [['R', 1], ['L', -1]];

// ---------------------------------------------------------------- geometry helpers

// Quaternion for a segment whose -y axis points along `dir` and whose z axis is `hinge`.
function orient(dir, hinge) {
  const y = dir.clone().normalize().negate();
  const z = hinge.clone().addScaledVector(y, -hinge.dot(y)).normalize();
  const x = y.clone().cross(z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

// Two-bone inverse kinematics: middle joint between a and b, bent towards `pole`.
function twoBone(a, b, l1, l2, pole) {
  const d = b.clone().sub(a);
  const dist = Math.min(d.length(), l1 + l2 - 1e-5);
  d.normalize();
  const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const height = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return { mid: a.clone().addScaledVector(d, along).addScaledVector(p, height), d, p };
}

const at = (frame, local) => V(...local).applyQuaternion(frame.q).add(frame.p);

// Find the value that makes a rising function reach `target`.
function solve(lo, hi, value, target) {
  for (let i = 0; i < 22; i += 1) {
    const mid = (lo + hi) / 2;
    if (value(mid) < target) lo = mid;
    else hi = mid;
  }
  return lo;
}

// Build pelvis -> chest -> head from the pelvis frame.
function trunk(f, pelvisPos, pelvisQ, headQ) {
  f.pelvis = { p: pelvisPos, q: pelvisQ };
  f.chest = { p: at(f.pelvis, [0, LEN.pelvis, 0]), q: pelvisQ.clone() };
  f.head = { p: at(f.chest, [0, LEN.chest + 0.03, 0]), q: headQ };
}

// Thigh, shank and foot from a planted ankle to a hip. `pole` says where the knee points.
function leg(f, side, ankle, hip, pole, footQ) {
  const ik = twoBone(ankle, hip, LEN.shank, LEN.thigh, pole);
  // One shared axis for thigh and shank: the knee is a hinge, so both bones must lie in
  // the same plane. It points to the athlete's right.
  const hinge = ik.p.clone().cross(ik.d);
  f[`thigh${side}`] = { p: hip, q: orient(ik.mid.clone().sub(hip), hinge) };
  f[`shank${side}`] = { p: ik.mid, q: orient(ankle.clone().sub(ik.mid), hinge) };
  f[`foot${side}`] = { p: ankle, q: footQ };
}

// Arm given by the upper-arm direction and how much the elbow is bent.
function armByAngles(f, side, shoulder, upperDir, bend) {
  const upperQ = orient(upperDir, Z);
  const elbow = at({ p: shoulder, q: upperQ }, [0, -LEN.upperArm, 0]);
  const foreQ = upperQ.clone().multiply(qz(bend));
  f[`upperArm${side}`] = { p: shoulder, q: upperQ };
  f[`forearm${side}`] = { p: elbow, q: foreQ };
  f[`hand${side}`] = { p: at({ p: elbow, q: foreQ }, [0, -LEN.forearm, 0]), q: foreQ.clone() };
}

// Arm given by where the wrist should be.
function armByWrist(f, side, shoulder, wrist, pole, handQ) {
  const ik = twoBone(shoulder, wrist, LEN.upperArm, LEN.forearm, pole);
  const hinge = ik.p.clone().cross(ik.d);
  f[`upperArm${side}`] = { p: shoulder, q: orient(ik.mid.clone().sub(shoulder), hinge) };
  const foreQ = orient(wrist.clone().sub(ik.mid), hinge);
  f[`forearm${side}`] = { p: ik.mid, q: foreQ };
  f[`hand${side}`] = { p: wrist, q: handQ ?? foreQ.clone() };
}

const shoulderOf = (f, s) => at(f.chest, [0, LEN.chest, s * SHOULDER_Z]);
// Arm direction: `flex` forwards from hanging, `out` sideways away from the body.
const armDir = (flex, out, s) =>
  V(Math.sin(flex) * Math.cos(out), -Math.cos(flex) * Math.cos(out), s * Math.sin(out));

// ---------------------------------------------------------------- hands and weights

// How each hand is turned around the forearm (radians). Only the look of the hand and the
// place of the weight depend on it, so it is not a physics joint.
const TWIST = {
  neutral: (s) => -s * 90 * RAD, // thumbs forward, palms facing each other
  forward: () => Math.PI, // palms forward (curl, press)
  back: () => 0, // overhand grip (deadlift), flat palm (push-up)
};
export const handTwist = (exercise, s) => TWIST[EXERCISES[exercise].grip](s);
export const gripPoint = (exercise, s) =>
  V(-0.02, -0.075, 0).applyAxisAngle(Y, handTwist(exercise, s));

// Where the dumbbells or the bar are for a given posture.
export function loadsFor(exercise, f) {
  const load = EXERCISES[exercise].load;
  if (!load) return [];
  const hands = SIDES.map(([side, s]) => {
    const hand = f[`hand${side}`];
    const grip = gripPoint(exercise, s);
    return { side, s, grip, p: at(hand, grip.toArray()), q: hand.q.clone().multiply(qy(handTwist(exercise, s))) };
  });
  if (load.type === 'dumbbells') {
    return hands.map((h) => ({ name: `dumbbell${h.side}`, mass: load.mass, p: h.p, q: h.q, hands: [h] }));
  }
  const p = hands[0].p.clone().add(hands[1].p).multiplyScalar(0.5);
  return [{ name: 'barbell', mass: load.mass, p, q: new THREE.Quaternion(), hands }];
}

export function centreOfMass(f, loads = []) {
  const com = V(0, 0, 0);
  let mass = 0;
  for (const seg of SEGMENTS) {
    com.addScaledVector(at(f[seg.name], seg.shape.c), seg.mass);
    mass += seg.mass;
  }
  for (const load of loads) {
    com.addScaledVector(load.p, load.mass);
    mass += load.mass;
  }
  return com.divideScalar(mass);
}
const balanceX = (exercise, f) => centreOfMass(f, loadsFor(exercise, f)).x;

// ---------------------------------------------------------------- 1. Squat
const SQUAT_Z = 0.17;
const TOE_OUT = 15 * RAD;

// How far the knee is outside (+) the line running from the ankle towards the toes.
const outsideToeLine = (knee, ankle, s) => s * (knee.z - ankle.z) - (knee.x - ankle.x) * Math.tan(TOE_OUT);

// Choose which way the knee points so that, once bent, it sits over the toe line.
function kneeTowards(ankle, hip, s, amount) {
  const pole = (yaw) => V(Math.cos(yaw), 0, s * Math.sin(yaw));
  if (amount <= 0) return pole(TOE_OUT);
  const yaw = solve(TOE_OUT, 75 * RAD, (y) => outsideToeLine(twoBone(ankle, hip, LEN.shank, LEN.thigh, pole(y)).mid, ankle, s), 0.016);
  return pole(lerp(TOE_OUT, yaw, amount));
}

function squatFrames(d, lean) {
  const f = {};
  const hip = V(lerp(0.0, -0.268, d), lerp(0.932, 0.457, d), 0);
  trunk(f, hip, qz(-lean), qz(-lean * 0.45));
  const reach = lerp(3, 90, smooth(clamp01(d * 1.6))) * RAD;
  const out = lerp(9, 3, clamp01(d * 2)) * RAD;
  for (const [side, s] of SIDES) {
    const ankle = V(0, ANKLE_Y, s * SQUAT_Z);
    const h = V(hip.x, hip.y, s * HIP_Z);
    leg(f, side, ankle, h, kneeTowards(ankle, h, s, clamp01(d * 2)), qy(-s * TOE_OUT));
    armByAngles(f, side, shoulderOf(f, s), armDir(reach, out, s), 4 * RAD);
  }
  return f;
}

function squatPose(d) {
  // Balance: pick the torso lean that keeps the centre of mass over the feet.
  const target = lerp(0.048, 0.055, clamp01(d * 2));
  const lean = solve(-8 * RAD, 65 * RAD, (a) => balanceX('squat', squatFrames(d, a)), target);
  return { frames: squatFrames(d, lean), comTarget: target };
}

// ---------------------------------------------------------------- 2. Push-up
const WRIST_Z = 0.31;
const SHOULDER_TOP_Y = 0.596; // elbows end very slightly soft, never slammed straight
const SHOULDER_BOTTOM_Y = 0.178;
const LINE = LEN.shank + LEN.thigh + LEN.pelvis + LEN.chest; // ankle -> shoulder

// Feet stand on the toe tips; the ankle rocks slightly forward as the body goes down.
function toeStand(pitch) {
  const footQ = qz(pitch);
  const tip = V(FOOT.toeX, FOOT.soleY, 0).applyQuaternion(footQ);
  return { footQ, ankle: tip.negate() }; // ankle position when the toe tip is at the origin
}
const bodyAngle = (shoulderY, ankleY) => Math.asin((shoulderY - ankleY) / LINE);
// Hands stay where the shoulders are at the top (4 cm behind them).
const HAND_X = (() => {
  const { ankle } = toeStand(-70 * RAD);
  return ankle.x + LINE * Math.cos(bodyAngle(SHOULDER_TOP_Y, ankle.y)) - 0.04;
})();

function pushupPose(d) {
  const f = {};
  const { footQ, ankle } = toeStand(lerp(-70, -82, d) * RAD);
  const angle = bodyAngle(lerp(SHOULDER_TOP_Y, SHOULDER_BOTTOM_Y, d), ankle.y);
  const up = V(Math.cos(angle), Math.sin(angle), 0); // ankle -> head
  const lineQ = qz(angle - Math.PI / 2); // one straight line: shank, thigh, pelvis, chest
  const hipPos = ankle.clone().addScaledVector(up, LEN.shank + LEN.thigh);
  trunk(f, hipPos, lineQ, lineQ.clone().multiply(qz(14 * RAD)));

  for (const [side, s] of SIDES) {
    const a = V(ankle.x, ankle.y, s * HIP_Z);
    f[`foot${side}`] = { p: a, q: footQ };
    f[`shank${side}`] = { p: a.clone().addScaledVector(up, LEN.shank), q: lineQ.clone() };
    f[`thigh${side}`] = { p: V(hipPos.x, hipPos.y, s * HIP_Z), q: lineQ.clone() };
    // Elbows travel back and out at about 45 degrees (not flared at 90).
    armByWrist(f, side, shoulderOf(f, s), V(HAND_X, PALM_DEPTH, s * WRIST_Z), V(-0.74, 0, s * 0.67), qz(Math.PI / 2));
  }
  return { frames: f, comTarget: null };
}

// ---------------------------------------------------------------- 3. Deadlift (hip hinge)
function deadliftFrames(d, thighBack) {
  const f = {};
  const shin = lerp(1, 6, d) * RAD;
  const lean = lerp(1, 61, d) * RAD;
  const knee = V(LEN.shank * Math.sin(shin), ANKLE_Y + LEN.shank * Math.cos(shin), 0);
  const hip = knee.clone().add(V(-LEN.thigh * Math.sin(thighBack), LEN.thigh * Math.cos(thighBack), 0));
  trunk(f, hip, qz(-lean), qz(-lean * 0.62));
  const barX = lerp(0.132, 0.106, d);
  for (const [side, s] of SIDES) {
    leg(f, side, V(0, ANKLE_Y, s * 0.115), V(hip.x, hip.y, s * HIP_Z), V(1, 0, s * 0.12), qy(-s * 6 * RAD));
    // Arms hang straight; the shoulders sit a little ahead of the bar.
    const shoulder = shoulderOf(f, s);
    const flex = -Math.asin(Math.min(0.9, Math.max(-0.9, (shoulder.x - barX) / (ARM + 0.07))));
    armByAngles(f, side, shoulder, armDir(flex, 6 * RAD, s), 2 * RAD);
  }
  return f;
}

function deadliftPose(d) {
  // Balance: how far back the hips travel is whatever keeps the weight over the mid-foot.
  const target = 0.062;
  const back = solve(-4 * RAD, 62 * RAD, (a) => -balanceX('deadlift', deadliftFrames(d, a)), -target);
  return { frames: deadliftFrames(d, back), comTarget: target };
}

// ---------------------------------------------------------------- 4. Lunge (split stance)
const BACK_TOE_X = -0.86;

function lungePose(d) {
  const f = {};
  const lean = lerp(8, 7, d) * RAD;
  // The support area of a split stance is a narrow diagonal, so the hips sit a little
  // towards the front leg to keep the centre of mass well inside it.
  const hip = V(lerp(-0.368, -0.35, d), lerp(0.836, 0.56, d), 0.04);
  trunk(f, hip, qz(-lean), qz(-lean * 0.3));
  const back = toeStand(lerp(-50, -62, d) * RAD);
  for (const [side, s] of SIDES) {
    const h = V(hip.x, hip.y, hip.z + s * HIP_Z);
    if (s > 0) {
      leg(f, side, V(0, ANKLE_Y, s * 0.13), h, V(1, 0, 0), qz(0)); // front leg
    } else {
      const ankle = V(BACK_TOE_X + back.ankle.x, back.ankle.y, s * 0.13);
      leg(f, side, ankle, h, V(0.55, -0.83, 0), back.footQ); // back knee drops to the floor
    }
    armByAngles(f, side, shoulderOf(f, s), armDir(1 * RAD, 9 * RAD, s), 8 * RAD);
  }
  return { frames: f, comTarget: null };
}

// ---------------------------------------------------------------- 5 and 6. Standing work
// Straight legs, upright trunk; the whole body tips very slightly from the ankles to balance.
function standing(tip, headQ) {
  const f = {};
  const length = LEN.shank + LEN.thigh - 0.004;
  const hip = V(length * Math.sin(tip), ANKLE_Y + length * Math.cos(tip), 0);
  trunk(f, hip, qz(-tip), headQ);
  for (const [side, s] of SIDES) {
    leg(f, side, V(0, ANKLE_Y, s * 0.12), V(hip.x, hip.y, s * HIP_Z), V(1, 0, s * 0.1), qy(-s * 7 * RAD));
  }
  return f;
}

function balancedStanding(exercise, arms, headQ, target = 0.062) {
  const make = (tip) => {
    const f = standing(tip, headQ.clone());
    arms(f);
    return f;
  };
  const tip = solve(-9 * RAD, 11 * RAD, (a) => balanceX(exercise, make(a)), target);
  return { frames: make(tip), comTarget: target };
}

function curlPose(d) {
  return balancedStanding('bicep_curl', (f) => {
    for (const [side, s] of SIDES) {
      // The upper arm stays by the ribs; only the elbow bends.
      armByAngles(f, side, shoulderOf(f, s), armDir(lerp(0, 8, d) * RAD, lerp(10, 8, d) * RAD, s), lerp(8, 136, d) * RAD);
    }
  }, new THREE.Quaternion());
}

function pressPose(d) {
  // The head moves back a little while the bar passes the face.
  const passing = Math.sin(Math.PI * clamp01(d / 0.8));
  return balancedStanding('shoulder_press', (f) => {
    for (const [side, s] of SIDES) {
      const shoulder = shoulderOf(f, s);
      // Out and around the face on the way up, then back over the shoulders at the top
      const forward = lerp(0.155, 0.004, smooth(clamp01((d - 0.55) / 0.42)))
        + 0.04 * Math.sin(Math.PI * clamp01(d / 0.85));
      const wrist = shoulder.clone().add(V(forward, lerp(0.04, 0.5715, d), s * 0.09));
      armByWrist(f, side, shoulder, wrist, V(0.72, -0.5, s * 0.48));
    }
  }, qz(18 * RAD * passing));
}

// ---------------------------------------------------------------- catalogue
// phases: [label shown on screen, seconds, depth at start, depth at end]
// Lowering the weight takes longer than lifting it, with a short stop at the turn.
export const EXERCISES = {
  squat: {
    title: 'Squat', pose: squatPose, grip: 'neutral', load: { type: 'dumbbells', mass: 5 }, contacts: 'feet',
    phases: [['Stand tall', 0.9, 0, 0], ['Sit back and down', 2.6, 0, 1], ['Hips at knee level', 0.55, 1, 1], ['Drive up', 1.7, 1, 0], ['Stand fully', 0.5, 0, 0]],
  },
  pushup: {
    title: 'Push-Up', pose: pushupPose, grip: 'back', load: null, contacts: 'pushup',
    phases: [['Straight plank', 0.9, 0, 0], ['Lower the chest', 2.4, 0, 1], ['Chest near the floor', 0.45, 1, 1], ['Press up', 1.5, 1, 0], ['Arms straight', 0.5, 0, 0]],
  },
  deadlift: {
    title: 'Deadlift', pose: deadliftPose, grip: 'back', load: { type: 'barbell', mass: 30 }, contacts: 'feet',
    phases: [['Stand tall', 0.9, 0, 0], ['Hips back', 2.5, 0, 1], ['Flat back, soft knees', 0.5, 1, 1], ['Hips forward', 1.7, 1, 0], ['Lock out', 0.6, 0, 0]],
  },
  lunge: {
    title: 'Lunge', pose: lungePose, grip: 'neutral', load: null, contacts: 'split',
    phases: [['Split stance', 0.9, 0, 0], ['Lower straight down', 2.4, 0, 1], ['Front knee at 90', 0.5, 1, 1], ['Drive up', 1.7, 1, 0], ['Stand tall', 0.5, 0, 0]],
  },
  bicep_curl: {
    title: 'Bicep Curl', pose: curlPose, grip: 'forward', load: { type: 'dumbbells', mass: 8 }, contacts: 'feet',
    phases: [['Arms long', 0.7, 0, 0], ['Curl up, elbows still', 1.5, 0, 1], ['Squeeze', 0.5, 1, 1], ['Lower slowly', 2.3, 1, 0], ['Full extension', 0.4, 0, 0]],
  },
  shoulder_press: {
    title: 'Shoulder Press', pose: pressPose, grip: 'forward', load: { type: 'barbell', mass: 20 }, contacts: 'feet',
    phases: [['Bar at shoulders', 0.8, 0, 0], ['Press up', 1.6, 0, 1], ['Lock out overhead', 0.5, 1, 1], ['Lower with control', 2.2, 1, 0], ['Reset', 0.4, 0, 0]],
  },
};
