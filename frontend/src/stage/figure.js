// The solid skeleton in the present moment: bones, rib cage, pelvis, skull, joints, weights.
import * as THREE from 'three';
import { J, LOAD_OFFSET } from './poseTrack.js';

const UP = new THREE.Vector3(0, 1, 0);

// A long bone: thin shaft, wider at both ends. One unit long, one unit wide.
function boneGeometry() {
  const profile = [
    [0.001, 0], [0.72, 0.015], [1, 0.065], [0.66, 0.15], [0.46, 0.32], [0.42, 0.5],
    [0.46, 0.68], [0.66, 0.85], [1, 0.935], [0.72, 0.985], [0.001, 1],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(profile, 16);
}

// [from, to, radius, material group]
const BONES = [
  ['pelvis', 'waist', 0.04, 'trunk'],
  ['waist', 'neck', 0.03, 'trunk'],
  ['neck', 'head', 0.026, 'trunk'],
  ...['n', 'f'].flatMap((s) => {
    const g = (name) => `${s}${name}`;
    const arm = `${s}Arm`;
    const leg = `${s}Leg`;
    return [
      ['neck', g('Shoulder'), 0.018, arm],
      [g('Shoulder'), g('Elbow'), 0.033, arm],
      [g('Elbow'), g('Wrist'), 0.027, arm],
      [g('Wrist'), g('Hand'), 0.022, arm],
      [g('Hip'), g('Knee'), 0.045, leg],
      [g('Knee'), g('Ankle'), 0.035, leg],
      [g('Ankle'), g('Heel'), 0.022, leg],
      [g('Heel'), g('Toe'), 0.022, leg],
      [g('Ankle'), g('Toe'), 0.016, leg],
    ];
  }),
];
const JOINTS = ['nHip', 'nKnee', 'nAnkle', 'nShoulder', 'nElbow', 'nWrist', 'fHip', 'fKnee', 'fAnkle', 'fShoulder', 'fElbow', 'fWrist'];

// Seven pairs of ribs curving from the spine to the breastbone. Local x = front, y = up.
function ribCage(material) {
  const group = new THREE.Group();
  const sternumX = 0.112;
  for (let i = 0; i < 7; i += 1) {
    const y = 0.375 - i * 0.033;
    const width = [0.092, 0.115, 0.129, 0.136, 0.136, 0.128, 0.112][i];
    const floating = i >= 5; // the lowest ribs stop short of the breastbone
    [-1, 1].forEach((s) => {
      const points = [
        [-0.012, y, 0.014],
        [-0.04, y - 0.006, width * 0.6],
        [0.018, y - 0.022, width],
        [0.082, y - 0.042, width * 0.72],
        floating ? [0.095, y - 0.05, width * 0.52] : [sternumX, y - 0.048, 0.012],
      ].map(([px, py, pz]) => new THREE.Vector3(px, py, pz * s));
      const curve = new THREE.CatmullRomCurve3(points);
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.0062, 6), material));
    });
  }
  const sternum = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.15, 4, 10), material);
  sternum.position.set(sternumX, 0.253, 0);
  sternum.scale.set(0.7, 1, 1.3);
  group.add(sternum);
  return group;
}

function pelvisBone(material) {
  const group = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.022, 10, 32), material);
  ring.rotation.x = Math.PI / 2;
  ring.scale.set(0.8, 1.22, 1);
  ring.position.set(0.012, 0.035, 0);
  group.add(ring);
  return group;
}

function skull(material, hollow) {
  const group = new THREE.Group();
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.094, 28, 20), material);
  cranium.scale.set(1.06, 1, 0.9);
  cranium.position.y = 0.012;
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 14), material);
  jaw.scale.set(1, 0.72, 0.95);
  jaw.position.set(0.042, -0.064, 0);
  group.add(cranium, jaw);
  [-1, 1].forEach((s) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 14, 12), hollow);
    eye.position.set(0.084, 0.002, s * 0.034);
    group.add(eye);
  });
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.026, 3), hollow);
  nose.position.set(0.099, -0.03, 0);
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.004, 6, 24, Math.PI * 0.8), hollow);
  mouth.rotation.set(Math.PI / 2, 0, -Math.PI * 0.4);
  mouth.position.set(0.045, -0.052, 0);
  group.add(nose, mouth);
  return group;
}

export function createFigure() {
  const std = (extra) => new THREE.MeshStandardMaterial({ roughness: 0.46, metalness: 0.05, ...extra });
  const materials = {
    trunk: std(),
    nArm: std(),
    nLeg: std(),
    fArm: std(),
    fLeg: std(),
    joint: std({ roughness: 0.3 }),
    knee: std({ roughness: 0.3 }), // its own, so a knee fault can colour just the knees
    hollow: std({ roughness: 0.9 }),
    weight: std({ roughness: 0.35, metalness: 0.6 }),
    plate: std({ roughness: 0.55, metalness: 0.3 }),
  };
  const root = new THREE.Group();

  const shape = boneGeometry();
  const bones = BONES.map(([from, to, radius, group]) => {
    const mesh = new THREE.Mesh(shape, materials[group]);
    root.add(mesh);
    return { mesh, from: J[from], to: J[to], radius };
  });
  const ball = new THREE.SphereGeometry(1, 18, 14);
  const joints = JOINTS.map((name) => {
    const mesh = new THREE.Mesh(ball, name.includes('Knee') ? materials.knee : materials.joint);
    mesh.scale.setScalar(name.includes('Hip') || name.includes('Knee') || name.includes('Shoulder') ? 0.036 : 0.029);
    root.add(mesh);
    return { mesh, index: J[name] };
  });

  const disc = new THREE.CylinderGeometry(0.03, 0.03, 0.02, 14);
  const vertebrae = Array.from({ length: 11 }, () => {
    const mesh = new THREE.Mesh(disc, materials.trunk);
    root.add(mesh);
    return mesh;
  });

  const ribs = ribCage(materials.trunk);
  const pelvis = pelvisBone(materials.trunk);
  const head = skull(materials.trunk, materials.hollow);
  root.add(ribs, pelvis, head);

  // Weights: a barbell and a pair of dumbbells; only the set in use is visible
  const rod = (length, radius, material) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 16), material);
    mesh.rotation.x = Math.PI / 2; // lie along z
    return mesh;
  };
  const barbell = new THREE.Group();
  barbell.add(rod(1.3, 0.012, materials.weight));
  [-1, 1].forEach((s) => {
    const plate = rod(0.035, 0.13, materials.plate);
    plate.position.z = s * 0.55;
    const small = rod(0.03, 0.095, materials.plate);
    small.position.z = s * 0.59;
    barbell.add(plate, small);
  });
  const dumbbells = [0, 1].map(() => {
    const bell = new THREE.Group();
    bell.add(rod(0.24, 0.012, materials.weight));
    [-1, 1].forEach((s) => {
      const end = rod(0.05, 0.052, materials.plate);
      end.position.z = s * 0.1;
      bell.add(end);
    });
    return bell;
  });
  root.add(barbell, ...dumbbells);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const x = new THREE.Vector3();
  const y = new THREE.Vector3();
  const z = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const read = (pose, index, out) => out.fromArray(pose, index * 3);

  // Orient a part whose local y runs up the body and local z to the athlete's right
  function frame(object, up, lateral) {
    y.copy(up).normalize();
    z.copy(lateral).addScaledVector(y, -lateral.dot(y)).normalize();
    x.crossVectors(y, z);
    object.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
  }

  const up = new THREE.Vector3();
  const lateral = new THREE.Vector3();
  const hips = new THREE.Vector3();
  const across = new THREE.Vector3(0, 0, 1);

  return {
    root,
    materials,
    update(pose, loadType) {
      bones.forEach(({ mesh, from, to, radius }) => {
        read(pose, from, a);
        read(pose, to, b);
        dir.subVectors(b, a);
        const length = dir.length() || 1e-4;
        mesh.position.copy(a);
        mesh.quaternion.setFromUnitVectors(UP, dir.divideScalar(length));
        mesh.scale.set(radius, length, radius);
      });
      joints.forEach(({ mesh, index }) => read(pose, index, mesh.position));
      vertebrae.forEach((mesh, i) => {
        const low = i < 3; // three in the lower back below the rib cage, eight up the chest
        const t = low ? (i + 1) / 4 : (i - 3) / 8;
        read(pose, low ? J.pelvis : J.waist, a);
        read(pose, low ? J.waist : J.neck, b);
        mesh.position.lerpVectors(a, b, t);
        mesh.quaternion.setFromUnitVectors(UP, dir.subVectors(b, a).normalize());
        mesh.scale.setScalar(low ? 1.12 : 1 - i * 0.025);
      });

      read(pose, J.waist, a);
      read(pose, J.neck, b);
      up.subVectors(b, a);
      read(pose, J.nShoulder, lateral).sub(read(pose, J.fShoulder, dir));
      ribs.position.copy(a);
      frame(ribs, up, lateral);
      ribs.scale.set(1, up.length() / 0.4, 1);

      read(pose, J.pelvis, pelvis.position);
      read(pose, J.waist, up).sub(pelvis.position);
      // The pelvis turns with the hips, so a person mirrored side-on is drawn side-on
      read(pose, J.nHip, hips).sub(read(pose, J.fHip, dir));
      frame(pelvis, up, hips);

      // The skull follows the neck but keeps looking where the chest faces
      read(pose, J.head, head.position);
      up.subVectors(head.position, b).lerp(UP, 0.25);
      if (Math.abs(up.y) < 0.6) up.subVectors(head.position, b);
      frame(head, up, lateral);

      barbell.visible = loadType === 'barbell';
      if (barbell.visible) barbell.position.fromArray(pose, LOAD_OFFSET);
      dumbbells.forEach((bell, i) => {
        bell.visible = loadType === 'dumbbells';
        if (!bell.visible) return;
        bell.position.fromArray(pose, LOAD_OFFSET + i * 6);
        dir.fromArray(pose, LOAD_OFFSET + i * 6 + 3).normalize();
        bell.quaternion.setFromUnitVectors(across, dir);
      });
    },
  };
}
