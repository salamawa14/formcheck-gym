// Human body description: segment sizes, masses and anatomical joint limits.
//
// World axes (metres): x = the way the athlete faces, y = up, z = athlete's right.
// Every segment's local frame equals the world frame in the neutral standing pose
// (arms hanging). The origin of a segment is its proximal joint.

export const LEN = {
  shank: 0.43,
  thigh: 0.43,
  pelvis: 0.12, // hip joints -> lumbar joint
  chest: 0.4, // lumbar joint -> shoulder line
  upperArm: 0.31,
  forearm: 0.27,
};
export const HIP_Z = 0.095;
export const SHOULDER_Z = 0.18;

// Foot box in the foot frame (origin = ankle). The sole is 8 cm below the ankle.
export const FOOT = { heelX: -0.055, toeX: 0.195, soleY: -0.08, topY: -0.015, halfW: 0.05 };
// Hand box in the hand frame (origin = wrist, fingers along -y, palm towards -x)
export const PALM_DEPTH = 0.035;

const RAD = Math.PI / 180;
const box = (cx, cy, cz, hx, hy, hz) => ({ type: 'box', c: [cx, cy, cz], half: [hx, hy, hz] });
const capsule = (len, r) => ({ type: 'capsule', c: [0, -len / 2, 0], halfHeight: len / 2 - r, radius: r });

// Masses follow published male segment fractions (de Leva 1996) for a ~75 kg person.
export function segments() {
  const list = [
    { name: 'pelvis', mass: 8.4, shape: box(0, 0.04, 0, 0.09, 0.08, 0.14) },
    { name: 'chest', mass: 24.2, shape: box(0, 0.22, 0, 0.1, 0.18, 0.155) },
    { name: 'head', mass: 5.2, shape: { type: 'ball', c: [0, 0.14, 0], radius: 0.105 } },
  ];
  for (const [side, s] of [['R', 1], ['L', -1]]) {
    list.push(
      { name: `upperArm${side}`, side: s, mass: 2.0, shape: capsule(LEN.upperArm, 0.045) },
      { name: `forearm${side}`, side: s, mass: 1.2, shape: capsule(LEN.forearm, 0.035) },
      {
        name: `hand${side}`,
        side: s,
        mass: 0.46,
        shape: box(-(PALM_DEPTH - 0.018), -0.085, 0, 0.018, 0.085, 0.045),
      },
      { name: `thigh${side}`, side: s, mass: 10.6, shape: capsule(LEN.thigh, 0.07) },
      { name: `shank${side}`, side: s, mass: 3.25, shape: capsule(LEN.shank, 0.048) },
      {
        name: `foot${side}`,
        side: s,
        mass: 1.0,
        shape: box(
          (FOOT.heelX + FOOT.toeX) / 2,
          (FOOT.soleY + FOOT.topY) / 2,
          0,
          (FOOT.toeX - FOOT.heelX) / 2,
          (FOOT.topY - FOOT.soleY) / 2,
          FOOT.halfW
        ),
      }
    );
  }
  return list;
}

// Strongest torque each motor may apply, N·m (roughly a fit adult, one side).
export const MAX_TORQUE = {
  lumbar: 450, neck: 60, shoulder: 160, elbow: 110, wrist: 70, hip: 320, knee: 300, ankle: 220,
};

// Joint list. Angles: z = flexion/extension axis, x = side bend/abduction, y = twist.
// Limits are anatomical ranges in radians. `k` = motor stiffness (N·m/rad), `c` = damping.
export function joints() {
  const list = [
    {
      name: 'lumbar', parent: 'pelvis', child: 'chest', at: [0, LEN.pelvis, 0], type: 'ball',
      k: 3500, c: 300, limits: { x: [-30, 30], y: [-35, 35], z: [-55, 25] },
    },
    {
      name: 'neck', parent: 'chest', child: 'head', at: [0, LEN.chest + 0.03, 0], type: 'ball',
      k: 400, c: 40, limits: { x: [-35, 35], y: [-70, 70], z: [-55, 65] },
    },
  ];
  for (const [side, s] of [['R', 1], ['L', -1]]) {
    // Abduction is a negative x rotation on the right side and positive on the left.
    const abd = (inward, outward) => (s > 0 ? [-outward, inward] : [-inward, outward]);
    list.push(
      {
        name: `shoulder${side}`, parent: 'chest', child: `upperArm${side}`,
        at: [0, LEN.chest, s * SHOULDER_Z], type: 'ball', k: 1800, c: 110,
        // Angles are measured from a rest frame with the arm raised 80 degrees forward,
        // which keeps overhead work away from the 180-degree singularity of the motors.
        rest: 80, limits: { x: [-150, 150], y: [-150, 150], z: [-150, 110] },
      },
      {
        name: `elbow${side}`, parent: `upperArm${side}`, child: `forearm${side}`,
        at: [0, -LEN.upperArm, 0], type: 'hinge', k: 1400, c: 70, limits: { z: [0, 145] },
      },
      {
        name: `wrist${side}`, parent: `forearm${side}`, child: `hand${side}`,
        at: [0, -LEN.forearm, 0], type: 'ball', k: 600, c: 25,
        limits: { x: [-45, 45], y: [-110, 110], z: [-95, 95] },
      },
      {
        name: `hip${side}`, parent: 'pelvis', child: `thigh${side}`, at: [0, 0, s * HIP_Z],
        type: 'ball', k: 3000, c: 220, limits: { x: abd(30, 50), y: [-45, 45], z: [-30, 135] },
      },
      {
        name: `knee${side}`, parent: `thigh${side}`, child: `shank${side}`,
        at: [0, -LEN.thigh, 0], type: 'hinge', k: 3000, c: 180, limits: { z: [-145, 0] },
      },
      {
        name: `ankle${side}`, parent: `shank${side}`, child: `foot${side}`,
        at: [0, -LEN.shank, 0], type: 'ball', k: 2200, c: 160,
        limits: { x: [-30, 30], y: [-35, 35], z: [-50, 45] },
      }
    );
  }
  for (const j of list) {
    for (const axis of Object.keys(j.limits)) j.limits[axis] = j.limits[axis].map((v) => v * RAD);
  }
  return list;
}
