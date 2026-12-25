// A see-through body around the skeleton, and the muscles that are working inside it.
// The body is drawn twice: depth first, then colour, so that only its outer surface shows
// and the bones and muscles stay visible through it.
import * as THREE from 'three';
import { J } from './poseTrack.js';

const UP = new THREE.Vector3(0, 1, 0);

const VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vHeight;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vHeight = world.y;
    vec4 view = viewMatrix * world;
    vNormal = normalize(normalMatrix * normal);
    vView = -view.xyz;
    gl_Position = projectionMatrix * view;
  }
`;

// Bright at the edges, almost clear face-on, with slow scan lines rising through it.
const SHELL = /* glsl */ `
  uniform vec3 color;
  uniform float strength;
  uniform float time;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vHeight;
  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    float rim = pow(1.0 - facing, 2.1);
    float scan = smoothstep(0.9, 1.0, sin(vHeight * 90.0 - time * 2.4));
    float alpha = strength * (0.075 + rim * 0.85 + scan * (0.055 + rim * 0.14));
    gl_FragColor = vec4(color, min(alpha, 1.0));
    #include <colorspace_fragment>
  }
`;

// Brightest face-on, so a muscle reads as glowing from inside.
const GLOW = /* glsl */ `
  uniform vec3 color;
  uniform float strength;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    float alpha = strength * (0.18 + 0.82 * facing * facing);
    gl_FragColor = vec4(color, min(alpha, 1.0));
    #include <colorspace_fragment>
  }
`;

function material(fragmentShader, extra = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader,
    uniforms: { color: { value: new THREE.Color() }, strength: { value: 1 }, time: { value: 0 } },
    transparent: true,
    depthWrite: false,
    ...extra,
  });
}

/** A rounded limb: [distance along the bone (0 to 1), radius in metres]. */
const limb = (profile) => new THREE.LatheGeometry(profile.map(([y, r]) => new THREE.Vector2(r, y)), 22);

const SEGMENTS = [
  // from, to, profile
  ['Hip', 'Knee', [[-0.04, 0.001], [-0.01, 0.052], [0.09, 0.084], [0.3, 0.082], [0.62, 0.065], [0.86, 0.05], [1, 0.05], [1.05, 0.001]]],
  ['Knee', 'Ankle', [[-0.04, 0.001], [0, 0.046], [0.22, 0.058], [0.45, 0.047], [0.76, 0.03], [0.94, 0.029], [1.04, 0.001]]],
  ['Shoulder', 'Elbow', [[-0.04, 0.001], [0.03, 0.047], [0.28, 0.05], [0.58, 0.042], [0.92, 0.032], [1.04, 0.001]]],
  ['Elbow', 'Wrist', [[-0.04, 0.001], [0.02, 0.033], [0.2, 0.039], [0.56, 0.029], [0.93, 0.021], [1.03, 0.001]]],
];
const BALLS = [['Hip', 0.07], ['Knee', 0.052], ['Ankle', 0.031], ['Elbow', 0.033], ['Shoulder', 0.052]];

// The trunk, from the seat to the base of the neck:
// [position along the spine (0 to 1), half depth, half width, shift forwards]
const TRUNK = [
  [-0.08, 0.02, 0.035, 0],
  [-0.03, 0.08, 0.118, 0],
  [0.07, 0.1, 0.148, 0],
  [0.2, 0.088, 0.128, 0.008],
  [0.34, 0.08, 0.117, 0.014],
  [0.5, 0.096, 0.138, 0.022],
  [0.66, 0.122, 0.165, 0.028],
  [0.8, 0.124, 0.18, 0.024],
  [0.91, 0.098, 0.188, 0.012],
  [0.98, 0.062, 0.12, 0.004],
  [1.05, 0.02, 0.035, 0],
];
const RINGS = 36;
const AROUND = 32;

/** Smooth values between the rows of TRUNK. */
function trunkProfile(i) {
  const first = TRUNK[0][0];
  const last = TRUNK[TRUNK.length - 1][0];
  const t = first + ((last - first) * i) / RINGS;
  let k = 0;
  while (k < TRUNK.length - 2 && TRUNK[k + 1][0] < t) k += 1;
  const at = (j) => TRUNK[Math.min(TRUNK.length - 1, Math.max(0, j))];
  const u = (t - at(k)[0]) / (at(k + 1)[0] - at(k)[0]);
  const spline = (c) => {
    const [p0, p1, p2, p3] = [at(k - 1)[c], at(k)[c], at(k + 1)[c], at(k + 2)[c]];
    return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u);
  };
  return { t, depth: Math.max(0.004, spline(1)), width: Math.max(0.004, spline(2)), shift: spline(3) };
}

function trunkGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RINGS + 1) * (AROUND + 1) * 3), 3));
  const index = [];
  for (let i = 0; i < RINGS; i += 1) {
    for (let j = 0; j < AROUND; j += 1) {
      const a = i * (AROUND + 1) + j;
      const b = a + 1;
      const c = a + AROUND + 1;
      index.push(a, c, b, b, c, c + 1);
    }
  }
  geometry.setIndex(index);
  return geometry;
}

// Muscles on the limbs: the stretch of the bone they cover (a to b), which side of it they
// lie on, how far out, and their half thickness (x) and half width (z).
const LIMB_MUSCLES = {
  quads: { from: 'Hip', to: 'Knee', a: 0.08, b: 0.95, side: 'front', off: 0.033, x: 0.04, z: 0.056 },
  hamstrings: { from: 'Hip', to: 'Knee', a: 0.16, b: 0.92, side: 'back', off: 0.033, x: 0.033, z: 0.05 },
  glutes: { from: 'Hip', to: 'Knee', a: -0.2, b: 0.24, side: 'back', off: 0.048, x: 0.052, z: 0.064 },
  delts: { from: 'Shoulder', to: 'Elbow', a: -0.16, b: 0.42, side: 'out', off: 0.01, x: 0.048, z: 0.05 },
  biceps: { from: 'Shoulder', to: 'Elbow', a: 0.2, b: 0.95, side: 'front', off: 0.018, x: 0.029, z: 0.031 },
  triceps: { from: 'Shoulder', to: 'Elbow', a: 0.14, b: 0.9, side: 'back', off: 0.018, x: 0.029, z: 0.031 },
};
// Muscles on the trunk: stretch of the spine, offset forwards and sideways, half thickness and width.
const TRUNK_MUSCLES = {
  chest: [
    { a: 0.6, b: 0.9, front: 0.1, side: 0.068, x: 0.036, z: 0.068 },
    { a: 0.6, b: 0.9, front: 0.1, side: -0.068, x: 0.036, z: 0.068 },
  ],
  lowerBack: [
    { a: 0.05, b: 0.5, front: -0.055, side: 0.036, x: 0.03, z: 0.032 },
    { a: 0.05, b: 0.5, front: -0.055, side: -0.036, x: 0.03, z: 0.032 },
  ],
};
export const ALL_MUSCLES = [...Object.keys(LIMB_MUSCLES), ...Object.keys(TRUNK_MUSCLES)];

export function createBody() {
  const shellColor = material(SHELL);
  // Depth only: it hides the far side of the body from its own colour pass
  const shellDepth = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, depthWrite: true });
  const group = new THREE.Group();

  const part = (geometry) => {
    const mesh = new THREE.Mesh(geometry, shellColor);
    const depth = new THREE.Mesh(geometry, shellDepth);
    depth.renderOrder = 1;
    depth.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    mesh.add(depth);
    group.add(mesh);
    return mesh;
  };

  const limbs = [];
  SEGMENTS.forEach(([from, to, profile]) => {
    const geometry = limb(profile);
    ['n', 'f'].forEach((s) => limbs.push({ mesh: part(geometry), from: J[`${s}${from}`], to: J[`${s}${to}`] }));
  });
  const ball = new THREE.SphereGeometry(1, 20, 14);
  const balls = [];
  BALLS.forEach(([name, radius]) => {
    ['n', 'f'].forEach((s) => {
      const mesh = part(ball);
      mesh.scale.setScalar(radius);
      balls.push({ mesh, at: J[`${s}${name}`] });
    });
  });
  const trunk = part(trunkGeometry());
  const profile = Array.from({ length: RINGS + 1 }, (_, i) => trunkProfile(i));
  const head = part(new THREE.SphereGeometry(1, 30, 22));
  head.scale.set(0.12, 0.138, 0.106);
  const neck = part(limb([[0, 0.058], [0.5, 0.046], [1, 0.05]]));
  const hands = ['n', 'f'].map((s) => ({ mesh: part(ball), wrist: J[`${s}Wrist`], tip: J[`${s}Hand`] }));
  const feet = ['n', 'f'].map((s) => ({ mesh: part(ball), heel: J[`${s}Heel`], toe: J[`${s}Toe`] }));

  // ------------------------------------------------------------------ muscles
  const muscleGroup = new THREE.Group();
  const spindle = limb([[0, 0.001], [0.1, 0.55], [0.32, 0.94], [0.52, 1], [0.74, 0.8], [0.92, 0.36], [1, 0.001]]);
  const muscles = {};
  const muscle = () => {
    const mesh = new THREE.Mesh(spindle, null);
    mesh.frustumCulled = false;
    muscleGroup.add(mesh);
    return mesh;
  };
  Object.entries(LIMB_MUSCLES).forEach(([name, spec]) => {
    const glow = material(GLOW);
    muscles[name] = {
      glow,
      items: ['n', 'f'].map((s) => ({ ...spec, mesh: muscle(), from: J[`${s}${spec.from}`], to: J[`${s}${spec.to}`], out: s === 'n' ? 1 : -1 })),
    };
  });
  Object.entries(TRUNK_MUSCLES).forEach(([name, specs]) => {
    const glow = material(GLOW);
    muscles[name] = { glow, onTrunk: true, items: specs.map((spec) => ({ ...spec, mesh: muscle() })) };
  });
  Object.values(muscles).forEach(({ glow, items }) => items.forEach(({ mesh }) => {
    mesh.material = glow;
    mesh.visible = false;
  }));

  let bulge = 1; // a working muscle thickens a little as it pulls

  // ------------------------------------------------------------------ posing
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const x = new THREE.Vector3();
  const y = new THREE.Vector3();
  const z = new THREE.Vector3();
  const front = new THREE.Vector3();
  const side = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const pelvis = new THREE.Vector3();
  const waist = new THREE.Vector3();
  const collar = new THREE.Vector3();
  const low = new THREE.Vector3();
  const high = new THREE.Vector3();
  const hips = new THREE.Vector3();
  const shoulders = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const read = (pose, index, out) => out.fromArray(pose, index * 3);

  /** Local y runs along `up`, local z as close to `lateral` as it can. */
  function orient(object, up, lateral) {
    y.copy(up).normalize();
    z.copy(lateral).addScaledVector(y, -lateral.dot(y));
    if (z.lengthSq() < 1e-4) z.set(1, 0, 0).addScaledVector(y, -y.x);
    z.normalize();
    x.crossVectors(y, z);
    object.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
  }

  function stretch(mesh, start, end) {
    dir.subVectors(end, start);
    const length = dir.length() || 1e-4;
    mesh.position.copy(start);
    mesh.quaternion.setFromUnitVectors(UP, dir.divideScalar(length));
    mesh.scale.set(1, length, 1);
  }

  // The spine as two straight pieces whose directions blend into each other at the waist
  const spine = { l1: 0.12, l2: 0.4, d1: new THREE.Vector3(), d2: new THREE.Vector3() };
  function spineAt(t, out, up) {
    const s = t * (spine.l1 + spine.l2);
    if (s < spine.l1) out.copy(pelvis).addScaledVector(spine.d1, s);
    else out.copy(waist).addScaledVector(spine.d2, s - spine.l1);
    const blend = THREE.MathUtils.smoothstep(s, spine.l1 - 0.09, spine.l1 + 0.09);
    up.copy(spine.d1).lerp(spine.d2, blend).normalize();
  }

  /** Sideways and forward directions of the trunk at height t: hips below, shoulders above. */
  function trunkAxes(t, up) {
    side.copy(hips).lerp(shoulders, THREE.MathUtils.smoothstep(t, 0.15, 0.75));
    side.addScaledVector(up, -side.dot(up)).normalize();
    front.crossVectors(up, side).normalize();
  }

  const ringUp = new THREE.Vector3();
  function shapeTrunk() {
    const position = trunk.geometry.attributes.position;
    for (let i = 0; i <= RINGS; i += 1) {
      const ring = profile[i];
      spineAt(ring.t, centre, ringUp);
      trunkAxes(ring.t, ringUp);
      centre.addScaledVector(front, ring.shift);
      for (let j = 0; j <= AROUND; j += 1) {
        const angle = (j / AROUND) * Math.PI * 2;
        const fx = Math.cos(angle) * ring.depth;
        const sz = Math.sin(angle) * ring.width;
        position.setXYZ(
          i * (AROUND + 1) + j,
          centre.x + front.x * fx + side.x * sz,
          centre.y + front.y * fx + side.y * sz,
          centre.z + front.z * fx + side.z * sz,
        );
      }
    }
    position.needsUpdate = true;
    trunk.geometry.computeVertexNormals();
  }

  function poseMuscles(pose) {
    Object.values(muscles).forEach(({ items, onTrunk }) => {
      if (!items[0].mesh.visible) return;
      items.forEach((item) => {
        if (onTrunk) {
          spineAt(item.a, a, ringUp);
          trunkAxes(item.a, ringUp);
          a.addScaledVector(front, item.front).addScaledVector(side, item.side);
          spineAt(item.b, b, ringUp);
          trunkAxes(item.b, ringUp);
          b.addScaledVector(front, item.front).addScaledVector(side, item.side);
          trunkAxes((item.a + item.b) / 2, dir.subVectors(b, a).normalize());
          stretch(item.mesh, a, b);
          orient(item.mesh, dir, side);
        } else {
          read(pose, item.from, a);
          read(pose, item.to, b);
          y.subVectors(b, a).normalize();
          // Which way the front of this limb faces
          x.crossVectors(shoulders, y);
          if (x.lengthSq() < 0.06) x.copy(forward).addScaledVector(y, -forward.dot(y));
          x.normalize();
          if (item.side === 'back') x.negate();
          if (item.side === 'out') x.copy(shoulders).multiplyScalar(item.out).addScaledVector(y, -item.out * shoulders.dot(y)).normalize();
          const out = centre.copy(x);
          const start = low.copy(a).lerp(b, item.a);
          const end = high.copy(a).lerp(b, item.b);
          start.addScaledVector(out, item.off);
          end.addScaledVector(out, item.off);
          dir.subVectors(end, start);
          const length = dir.length() || 1e-4;
          item.mesh.position.copy(start);
          y.copy(dir).divideScalar(length);
          z.crossVectors(out, y).normalize();
          x.crossVectors(y, z);
          item.mesh.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
        }
        item.mesh.scale.set(item.x * bulge, dir.subVectors(b, a).length() * (onTrunk ? 1 : item.b - item.a), item.z * bulge);
      });
    });
  }

  return {
    group,
    muscles: muscleGroup,
    update(pose, time) {
      shellColor.uniforms.time.value = time;
      limbs.forEach(({ mesh, from, to }) => stretch(mesh, read(pose, from, a), read(pose, to, b)));
      balls.forEach(({ mesh, at }) => read(pose, at, mesh.position));

      read(pose, J.pelvis, pelvis);
      read(pose, J.waist, waist);
      read(pose, J.neck, collar);
      spine.l1 = Math.max(0.02, spine.d1.subVectors(waist, pelvis).length());
      spine.d1.normalize();
      spine.l2 = Math.max(0.05, spine.d2.subVectors(collar, waist).length());
      spine.d2.normalize();
      read(pose, J.nHip, hips).sub(read(pose, J.fHip, dir)).normalize();
      read(pose, J.nShoulder, shoulders).sub(read(pose, J.fShoulder, dir)).normalize();
      forward.crossVectors(spine.d2, shoulders).normalize();
      shapeTrunk();

      read(pose, J.head, b);
      stretch(neck, collar, b);
      y.subVectors(b, collar).normalize().lerp(UP, 0.3).normalize();
      orient(head, y, shoulders);
      x.set(1, 0, 0).applyQuaternion(head.quaternion);
      head.position.copy(b).addScaledVector(x, 0.012).addScaledVector(y, -0.012);

      hands.forEach(({ mesh, wrist, tip }) => {
        read(pose, wrist, a);
        read(pose, tip, b);
        dir.subVectors(b, a);
        const length = dir.length() || 1e-4;
        dir.divideScalar(length);
        orient(mesh, dir, shoulders);
        mesh.position.copy(a).addScaledVector(dir, length * 0.62);
        mesh.scale.set(0.024, length * 0.55 + 0.028, 0.036);
      });
      feet.forEach(({ mesh, heel, toe }) => {
        read(pose, heel, a);
        read(pose, toe, b);
        dir.subVectors(b, a);
        const length = dir.length() || 1e-4;
        dir.divideScalar(length);
        orient(mesh, dir, shoulders);
        mesh.position.lerpVectors(a, b, 0.5);
        mesh.position.y += 0.022;
        mesh.scale.set(0.034, length / 2 + 0.028, 0.05);
      });
      poseMuscles(pose);
    },
    /**
     * Which muscles light up and how hard they are pulling (0 to 1). `beat` swings from -1 to
     * 1 and makes the glow breathe, more strongly the harder the muscle works.
     */
    setMuscles(names, effort, seen = 1, beat = 0) {
      bulge = 1 + effort * (0.1 + 0.04 * beat);
      Object.entries(muscles).forEach(([name, { glow, items }]) => {
        const on = seen > 0.02 && names.includes(name);
        items.forEach(({ mesh }) => { mesh.visible = on; });
        glow.uniforms.strength.value = (0.34 + effort * (0.56 + 0.2 * beat)) * seen;
      });
    },
    /** Colour and opacity of the see-through body. */
    setShell(colour, strength) {
      shellColor.uniforms.color.value.copy(colour);
      shellColor.uniforms.strength.value = strength;
      group.visible = strength > 0.02;
    },
    setTheme({ muscle: red, light }) {
      shellColor.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
      shellColor.needsUpdate = true;
      Object.values(muscles).forEach(({ glow }) => glow.uniforms.color.value.copy(red));
    },
  };
}
