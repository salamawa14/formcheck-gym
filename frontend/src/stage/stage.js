// The 3D movement stage. A skeleton inside a see-through body performs the exercise, and the
// moments just before it trail behind along a time axis, as in the multiple-exposure
// photographs used to study movement in the 1880s. The page can also scrub the repetition,
// so that scrolling moves the body.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { cycleSeconds, momentAt, phaseStart } from '../motion/side.js';
import { WORKING_MUSCLES } from '../motion/muscles.js';
import { createBody } from './body.js';
import { createFigure } from './figure.js';
import { createRoom } from './room.js';
import { createRibbon } from './ribbon.js';
import { J, JOINT_COUNT, LOAD_OFFSET, SAMPLE_SIZE, blend, sample, track } from './poseTrack.js';

const GHOSTS = 5;
const GHOST_SECONDS = 0.34; // time between two exposures
const GHOST_GAP = 0.23; // metres between them when fully spread
const TRACE_STEPS = 56;
const FOV = 28;

const LINKS = [
  ['pelvis', 'waist'], ['waist', 'neck'], ['neck', 'head'],
  ...['n', 'f'].flatMap((s) => [
    ['neck', `${s}Shoulder`], [`${s}Shoulder`, `${s}Elbow`], [`${s}Elbow`, `${s}Wrist`], [`${s}Wrist`, `${s}Hand`],
    ['pelvis', `${s}Hip`], [`${s}Hip`, `${s}Knee`], [`${s}Knee`, `${s}Ankle`], [`${s}Ankle`, `${s}Toe`],
  ]),
].map(([a, b]) => [J[a], J[b]]);
const MOVERS = [J.pelvis, J.head, J.nHand, J.fHand, J.nKnee, J.fKnee, J.nElbow, J.fElbow];
const WATCHED = ['nKnee', 'fKnee', 'nHip', 'nShoulder', 'nElbow', 'neck', 'waist'];
// How thick the body is around each link, in metres, so that labels can stay clear of it
const GIRTH = LINKS.map(([a, b]) => {
  const trunk = [J.pelvis, J.waist, J.neck];
  if (trunk.includes(a) && trunk.includes(b)) return 0.14;
  if ([J.nHip, J.fHip, J.nKnee, J.fKnee].includes(a)) return 0.075;
  return 0.05;
});
// Joints marked with a point of light, and the ones that do the work in each exercise
const NODES = ['Shoulder', 'Elbow', 'Hip', 'Knee', 'Ankle'].flatMap((part) => [`n${part}`, `f${part}`]);
const DRIVERS = {
  squat: ['nKnee', 'fKnee', 'nHip', 'fHip'],
  lunge: ['nKnee', 'fKnee', 'nHip', 'fHip'],
  deadlift: ['nHip', 'fHip', 'nKnee', 'fKnee'],
  pushup: ['nElbow', 'fElbow', 'nShoulder', 'fShoulder'],
  bicep_curl: ['nElbow', 'fElbow'],
  shoulder_press: ['nShoulder', 'fShoulder', 'nElbow', 'fElbow'],
};

const rad = THREE.MathUtils.degToRad;
const smooth = (t) => t * t * (3 - 2 * t);
const DEFAULT_VIEW = {
  exercise: 'squat',
  yaw: 34,
  pitch: 9,
  spread: 1, // how far apart in space the earlier moments are drawn
  trail: 'back', // 'back' draws time behind the athlete, 'side' beside them (seen from the front)
  echo: 1, // how strongly the earlier poses themselves are drawn (their paths always are)
  guides: false,
  body: 1, // opacity of the see-through body
  shiftX: 0, // where the athlete stands, as a fraction of the width from the middle
  shiftY: 0,
  fill: 1, // above 1 brings the camera closer
  orbit: 0, // degrees per second
  hold: null, // a depth from 0 to 1 freezes the rep there
};

// A line of fixed length whose points are rewritten every frame without new buffers
function liveLine(count, options) {
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(new Float32Array(count * 6));
  const material = new LineMaterial({ transparent: true, depthWrite: false, ...options });
  const line = new LineSegments2(geometry, material);
  line.frustumCulled = false;
  const buffer = geometry.attributes.instanceStart.data;
  return { line, material, data: buffer.array, flush: () => { buffer.needsUpdate = true; } };
}

/**
 * Draws into a canvas of its own inside `container`. Throws if the browser cannot give a
 * WebGL context. `onFrame` receives where the joints are on screen, the clock and the phase,
 * and may return true to ask for one more frame. With `freeCamera` the reader can turn and
 * zoom the view; without it the page alone decides where the camera is.
 */
export function createStage(container, { reducedMotion = false, onFrame, label = '', freeCamera = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'stage-canvas';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch (error) {
    throw new Error('NO_WEBGL', { cause: error });
  }
  container.prepend(canvas);
  renderer.setPixelRatio(Math.min(2, Math.max(1, window.devicePixelRatio || 1)));
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0b0d10, 6, 12);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 40);

  const sky = new THREE.HemisphereLight(0xffffff, 0x20252c, 1.5);
  const sun = new THREE.DirectionalLight(0xffffff, 1.9);
  sun.position.set(2.2, 3.5, 2.6);
  // Two rim lights behind the athlete and a soft fill in front; they move with the camera
  const rim = new THREE.DirectionalLight(0x22d3ee, 1.8);
  const edge = new THREE.DirectionalLight(0xffffff, 0.9);
  const fill = new THREE.DirectionalLight(0xffffff, 0.35);
  scene.add(sky, sun, rim, edge, fill);

  const room = createRoom();
  scene.add(room.group);

  // The athlete: skeleton, muscles, see-through body, and a faint reflection in the floor
  const figure = createFigure();
  const body = createBody();
  const reflection = createFigure();
  reflection.root.scale.y = -1;
  reflection.root.position.y = -0.008;
  Object.values(reflection.materials).forEach((m) => {
    m.transparent = true;
    m.depthWrite = false;
  });
  reflection.root.traverse((o) => { o.renderOrder = -1; });
  scene.add(figure.root, body.muscles, body.group, reflection.root);

  const ghosts = Array.from({ length: GHOSTS }, (_, i) => {
    const ghost = liveLine(LINKS.length, { linewidth: 2.2 });
    ghost.pose = new Float32Array(SAMPLE_SIZE);
    ghost.fade = (1 - i / (GHOSTS + 0.6)) ** 1.25;
    scene.add(ghost.line);
    return ghost;
  });
  // Paths the hips, head and hands have travelled, each with a soft halo around it
  const traces = [
    { joint: J.pelvis, tint: 'accent', width: 3.2, opacity: 0.95 },
    { joint: J.head, tint: 'cyan', width: 2.2, opacity: 0.85 },
    { joint: J.nHand, tint: 'trail', width: 1.8, opacity: 0.55 },
  ].map((spec) => {
    const core = createRibbon(TRACE_STEPS + 1, { width: spec.width });
    const halo = createRibbon(TRACE_STEPS + 1, { width: spec.width * 5, soft: 1 });
    scene.add(halo.mesh, core.mesh);
    return { ...spec, core, halo };
  });
  // "Knees over toes" guides for the front view
  const guides = liveLine(2, { linewidth: 2.4, dashed: true, dashSize: 0.05, gapSize: 0.035 });
  scene.add(guides.line);
  const scratch = new Float32Array(SAMPLE_SIZE);

  const colors = {
    bone: new THREE.Color(), far: new THREE.Color(), accent: new THREE.Color(), cyan: new THREE.Color(),
    bad: new THREE.Color(), back: new THREE.Color(), line: new THREE.Color(), trail: new THREE.Color(),
    shell: new THREE.Color(),
  };
  let light = false;

  function readTheme() {
    const style = getComputedStyle(document.documentElement);
    const get = (name) => style.getPropertyValue(name).trim();
    light = document.documentElement.getAttribute('data-theme') === 'light';
    colors.back.set(get('--chassis-bg'));
    colors.line.set(get('--line'));
    colors.accent.set(get('--brand-primary'));
    colors.cyan.set(get('--cyan'));
    colors.bad.set(get('--muscle'));
    colors.bone.set(light ? '#55616f' : '#e9edf2');
    colors.far.set(light ? '#8b96a4' : '#7d8795');
    colors.trail.set(light ? '#2b3441' : '#dfe6ee');
    colors.shell.set(light ? '#476285' : get('--cyan'));
    scene.fog.color.copy(colors.back);
    const m = figure.materials;
    m.trunk.color.copy(colors.bone);
    [m.joint, m.knee].forEach((material) => {
      material.color.copy(colors.accent);
      material.emissive.copy(colors.accent);
      material.emissiveIntensity = light ? 0.15 : 0.45;
    });
    m.hollow.color.set(light ? '#10141a' : '#0b0d10');
    m.weight.color.set(light ? '#8a94a3' : '#9aa4b2');
    m.plate.color.set(light ? '#2c3440' : '#4a5566');
    body.setTheme({ muscle: colors.bad, light });
    rim.color.copy(colors.cyan);
    rim.intensity = light ? 0.8 : 1.8;
    edge.intensity = light ? 0.35 : 0.9;
    room.setTheme({ line: colors.line, accent: colors.accent, cyan: colors.cyan, light });
    ghosts.forEach((g) => g.material.color.copy(colors.trail));
    traces.forEach((t) => {
      t.core.material.uniforms.color.value.copy(colors[t.tint]);
      t.halo.material.uniforms.color.value.copy(colors[t.tint]);
      t.halo.material.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
      t.halo.material.needsUpdate = true;
    });
    dirty = true;
  }

  // ------------------------------------------------------------------ state
  let dirty = true;
  let target = { ...DEFAULT_VIEW };
  let mistake = false;
  let playing = !reducedMotion;
  let speed = 1;
  let exercise = 'squat';
  let clock = reducedMotion ? phaseStart('squat', 2) + 0.3 : 0.2;
  let dustClock = 0;
  let morph = 1;
  let framedFrom = null; // how the camera stood when the lift changed
  const morphEase = () => morph * morph * morph * (morph * (morph * 6 - 15) + 10);
  let badness = 0;
  let dragYaw = 0;
  let scrubTo = null; // the time the page asks for, while scrolling drives the movement
  let slowUntil = 0; // the camera eases more gently during the opening fly-in
  const look = { x: 0, y: 0 };
  const lookGoal = { x: 0, y: 0 };
  let pace = playing ? 1 : 0; // the clock's actual rate, which eases towards the chosen speed
  let lag = 0; // after a jump in time the body catches up smoothly: what is left, in depth
  let lagSpeed = 0;
  let shownDepth = 0;
  let fromLoad = null;
  const trailNow = new THREE.Vector3(-1, 0, 0);
  // Free camera
  let flight = null; // the angles the camera is moving to
  let pendingTurn = 0; // degrees still to turn (arrow keys, scrolling)
  let handled = false; // the reader has taken the camera, so it stops turning by itself
  let fitted = 0; // the framed distance the camera is set against
  let dragging = null;
  const now = { yaw: 34, pitch: 9, spread: 1, echo: 1, guides: 0, body: 1, shiftX: 0, shiftY: 0, fill: 1, distance: 0, center: new THREE.Vector3() };
  const pose = new Float32Array(SAMPLE_SIZE);
  const shown = new Float32Array(SAMPLE_SIZE);
  const from = new Float32Array(SAMPLE_SIZE);
  let width = 1;
  let height = 1;
  let first = true;
  let onScreen = true;

  // Turns the knees of a squat inwards around the hip-ankle line: bone lengths stay true
  const hip = new THREE.Vector3();
  const ankle = new THREE.Vector3();
  const knee = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const foot = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const turned = new THREE.Vector3();
  function caveKnees(p, depth, amount) {
    ['n', 'f'].forEach((s) => {
      hip.fromArray(p, J[`${s}Hip`] * 3);
      knee.fromArray(p, J[`${s}Knee`] * 3);
      ankle.fromArray(p, J[`${s}Ankle`] * 3);
      axis.subVectors(hip, ankle).normalize();
      foot.copy(ankle).addScaledVector(axis, offset.subVectors(knee, ankle).dot(axis));
      offset.subVectors(knee, foot);
      const angle = rad(25) * depth * amount;
      turned.copy(offset).applyAxisAngle(axis, angle);
      if (Math.abs(foot.z + turned.z) > Math.abs(foot.z + offset.z)) turned.copy(offset).applyAxisAngle(axis, -angle);
      knee.copy(foot).add(turned);
      knee.toArray(p, J[`${s}Knee`] * 3);
    });
  }

  function poseAt(time, out, extra = 0) {
    const moment = momentAt(exercise, time);
    const depth = target.hold ?? THREE.MathUtils.clamp(moment.depth + extra, 0, 1);
    sample(exercise, depth, out);
    if (badness > 0.001) caveKnees(out, depth, badness);
    return { ...moment, depth };
  }

  const lagAt = (age) => lag * Math.max(0, 1 - age / 0.6);

  // ------------------------------------------------------------------ camera
  const trailDir = new THREE.Vector3();
  const right = new THREE.Vector3();
  const corner = new THREE.Vector3();
  const wanted = new THREE.Vector3();
  function trailGoal(out) {
    // Standing work trails behind the athlete; a push-up is long and low, so it trails upwards.
    // Seen from the front, "behind" is hidden, so time runs out to the side instead.
    if (exercise === 'pushup') return out.set(0, 0.26, -0.5);
    return target.trail === 'side' ? out.set(0, 0, 1) : out.set(-1, 0, 0);
  }

  // One frozen position and the space around it
  const frozen = { box: new THREE.Box3(), pose: new Float32Array(SAMPLE_SIZE), key: '' };
  function held() {
    const key = `${exercise}:${target.hold}`;
    if (key !== frozen.key) {
      frozen.key = key;
      sample(exercise, target.hold, frozen.pose);
      frozen.box.makeEmpty();
      for (let i = 0; i < JOINT_COUNT; i += 1) frozen.box.expandByPoint(corner.fromArray(frozen.pose, i * 3));
      corner.fromArray(frozen.pose, J.head * 3);
      corner.y += 0.13;
      frozen.box.expandByPoint(corner);
      frozen.box.min.y = Math.min(0, frozen.box.min.y);
    }
    return frozen;
  }

  /** The space the camera has to show: the whole rep, or one held position. */
  function space() {
    return target.hold === null ? track(exercise).box : held().box;
  }

  // Perspective makes the near side of the athlete larger. This is the distance at which
  // every joint of the rep, and its trail, stays inside the picture from `yaw`.
  const toEye = new THREE.Vector3();
  const upward = new THREE.Vector3();
  const side = new THREE.Vector3();
  const point = new THREE.Vector3();
  // With `only`, the distance for that one position of the body instead. `pad` is the room
  // kept around each joint.
  function fitDistance(yaw, pitch, centre, only = null, pad = 0.1) {
    const tan = Math.tan(rad(FOV) / 2);
    toEye.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    upward.set(-Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), -Math.cos(yaw) * Math.sin(pitch));
    side.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const { samples } = track(exercise);
    let distance = 0;
    for (let n = 0; n < samples.length; n += 4) {
      const posture = only ?? (target.hold === null ? samples[n] : held().pose);
      for (let i = 0; i < JOINT_COUNT * (only ? 1 : 2); i += 1) {
        point.fromArray(posture, (i % JOINT_COUNT) * 3).sub(centre);
        if (i >= JOINT_COUNT) point.addScaledVector(trailDir, 0.92);
        const need = Math.max(
          (Math.abs(point.dot(side)) + pad) / (tan * camera.aspect),
          (Math.abs(point.dot(upward)) + pad) / tan,
        ) + point.dot(toEye);
        if (need > distance) distance = need;
      }
      if (only || target.hold !== null) break;
    }
    return distance;
  }

  function frameCamera(box) {
    // A free camera is framed for the chosen view, not for wherever the reader has turned it
    const yaw = rad(now.yaw + (freeCamera ? 0 : dragYaw + look.x));
    const pitch = rad(now.pitch + (freeCamera ? 0 : look.y));
    right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    trailDir.copy(trailNow).multiplyScalar(GHOSTS * GHOST_GAP * now.spread);
    let minR = Infinity;
    let maxR = -Infinity;
    let minU = Infinity;
    let maxU = -Infinity;
    let depth = 0;
    wanted.set(0, 0, 0);
    box.getCenter(wanted);
    const cx = wanted.x;
    const cz = wanted.z;
    for (let i = 0; i < 16; i += 1) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      if (i & 8) corner.addScaledVector(trailDir, 0.92);
      corner.x -= cx;
      corner.z -= cz;
      const r = corner.dot(right);
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
      minU = Math.min(minU, corner.y);
      maxU = Math.max(maxU, corner.y);
      depth = Math.max(depth, Math.abs(corner.x * Math.sin(yaw) + corner.z * Math.cos(yaw)));
    }
    if (freeCamera && target.hold !== null) {
      // The held figure turns all the way round: leave room for its widest side
      const reach = Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
      minR = -reach;
      maxR = reach;
      depth = reach * 0.6;
    }
    wanted.set(cx, (minU + maxU) / 2, cz).addScaledVector(right, (minR + maxR) / 2);
    const tan = Math.tan(rad(FOV) / 2);
    // Room left on the narrower side when the athlete is moved off the middle
    const tall = 1 - 2 * Math.abs(now.shiftY);
    const wide = 1 - 2 * Math.abs(now.shiftX);
    const distance = Math.max(
      (((maxU - minU) / 2) * 1.14) / (tan * Math.max(0.4, tall)),
      (((maxR - minR) / 2) * 1.1) / (tan * camera.aspect * Math.max(0.35, wide)),
    ) / now.fill + depth * 0.55;
    let fit = 0;
    if (freeCamera) {
      // A held figure turns all the way round, so it has to fit from every side
      if (target.hold === null) fit = fitDistance(yaw, pitch, wanted);
      else for (let turn = 0; turn < 8; turn += 1) fit = Math.max(fit, fitDistance((turn * Math.PI) / 4, pitch, wanted));
    }
    return { distance: Math.max(2.3, distance, fit), yaw, pitch };
  }

  // ------------------------------------------------------------------ free camera
  let controls = null;
  // The page scrolls as usual over the figure; zooming takes Ctrl (or a pinch)
  const wheelGuard = (e) => { if (!e.ctrlKey && !e.metaKey) e.stopPropagation(); };
  if (freeCamera) {
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !reducedMotion;
    controls.dampingFactor = 0.05;
    controls.enablePan = false;
    controls.rotateSpeed = 0.75;
    controls.zoomSpeed = 0.8;
    controls.minPolarAngle = rad(38);
    canvas.style.touchAction = 'pan-y'; // swiping up or down still scrolls the page
    controls.addEventListener('start', () => {
      dragging = true;
      handled = true;
      flight = null;
      pendingTurn = 0;
    });
    controls.addEventListener('end', () => { dragging = null; });
    // Zooming moves the camera inside the event itself, so ask for a new picture here
    controls.addEventListener('change', () => { dirty = true; });
    container.addEventListener('wheel', wheelGuard, { capture: true, passive: true });
  }

  const arm = new THREE.Vector3(); // from the point looked at to the camera
  const orbit = new THREE.Spherical();
  const flyTo = () => ({ theta: rad(target.yaw), phi: rad(90 - target.pitch) });

  function steer(dt) {
    if (!fitted) {
      fitted = now.distance;
      controls.target.copy(now.center);
      camera.position.setFromSphericalCoords(now.distance, flyTo().phi, flyTo().theta).add(now.center);
      flight = null;
    }
    // The point looked at follows the framing; a zoom the reader chose is kept
    arm.subVectors(camera.position, controls.target).multiplyScalar(now.distance / fitted);
    fitted = now.distance;
    controls.target.copy(now.center);
    orbit.setFromVector3(arm);
    if (flight) {
      const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 4.5);
      const round = flight.theta - orbit.theta;
      const turnLeft = Math.atan2(Math.sin(round), Math.cos(round)); // the short way round
      const rise = flight.phi - orbit.phi;
      const push = now.distance - orbit.radius;
      orbit.theta += turnLeft * k;
      orbit.phi += rise * k;
      orbit.radius += push * k;
      if (Math.abs(turnLeft) < 0.004 && Math.abs(rise) < 0.004 && Math.abs(push) < 0.01) flight = null;
    }
    if (pendingTurn) {
      const part = reducedMotion || Math.abs(pendingTurn) < 0.05 ? pendingTurn : pendingTurn * (1 - Math.exp(-dt * 10));
      pendingTurn -= part;
      orbit.theta += rad(part);
    }
    camera.position.setFromSpherical(orbit).add(controls.target);
    controls.minDistance = now.distance * 0.55;
    controls.maxDistance = now.distance * 1.7;
    // Never below the floor
    const lowest = Math.acos(THREE.MathUtils.clamp((0.12 - now.center.y) / orbit.radius, -1, 1));
    controls.maxPolarAngle = Math.min(rad(94), lowest);
    if (controls.update(dt)) dirty = true;
  }

  function zoom(factor) {
    if (!controls) return;
    camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);
    handled = true;
    flight = null;
    dirty = true;
  }

  const toCamera = new THREE.Vector3();
  const across = new THREE.Vector3();
  /** Keeps the rim lights behind the athlete and the fill in front, from wherever we look. */
  function lightFromBehind() {
    toCamera.subVectors(camera.position, now.center).setY(0).normalize();
    across.set(toCamera.z, 0, -toCamera.x);
    rim.position.copy(toCamera).multiplyScalar(-2.2).addScaledVector(across, 1.6).setY(1.4);
    edge.position.copy(toCamera).multiplyScalar(-2.2).addScaledVector(across, -1.6).setY(2.1);
    fill.position.copy(toCamera).multiplyScalar(2).addScaledVector(across, -1.5).setY(0.5);
  }

  // ------------------------------------------------------------------ drawing
  function writeLinks(line, p, shift) {
    LINKS.forEach(([a, b], i) => {
      for (let k = 0; k < 3; k += 1) {
        line.data[i * 6 + k] = p[a * 3 + k] + shift.getComponent(k);
        line.data[i * 6 + 3 + k] = p[b * 3 + k] + shift.getComponent(k);
      }
    });
    line.flush();
  }

  const shift = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const screen = { figure: [] };
  const outline = []; // points along the figure, in metres
  // The start, middle and far end of the rep as they look from here, so that labels can
  // pick a place that stays clear through the whole movement
  const rehearsal = [0, 0.5, 1].map(() => ({ pose: new Float32Array(SAMPLE_SIZE), screen: { figure: [] } }));
  const lerpColor = new THREE.Color();
  const shellColor = new THREE.Color();

  /** Writes where the watched joints and the whole figure of `posture` are on screen. */
  function onto(posture, loadType, out) {
    WATCHED.forEach((name) => {
      projected.fromArray(posture, J[name] * 3).project(camera);
      const at = out[name] ?? (out[name] = { x: 0, y: 0 });
      at.x = ((projected.x + 1) / 2) * width;
      at.y = ((1 - projected.y) / 2) * height;
    });

    let n = 0;
    const add = (x, y, z, girth) => {
      const point = outline[n] ?? (outline[n] = new THREE.Vector4());
      point.set(x, y, z, girth);
      n += 1;
    };
    LINKS.forEach(([a, b], link) => {
      for (let t = 0; t < 1; t += 0.25) {
        add(
          posture[a * 3] + (posture[b * 3] - posture[a * 3]) * t,
          posture[a * 3 + 1] + (posture[b * 3 + 1] - posture[a * 3 + 1]) * t,
          posture[a * 3 + 2] + (posture[b * 3 + 2] - posture[a * 3 + 2]) * t,
          GIRTH[link],
        );
      }
    });
    const h = J.head * 3;
    add(posture[h], posture[h + 1] + 0.01, posture[h + 2], 0.12);
    if (loadType) {
      const ends = loadType === 'barbell' ? [-0.57, -0.3, 0, 0.3, 0.57] : [-0.1, 0.1];
      for (let i = 0; i < (loadType === 'barbell' ? 1 : 2); i += 1) {
        const o = LOAD_OFFSET + i * 6;
        ends.forEach((k) => add(posture[o] + posture[o + 3] * k, posture[o + 1] + posture[o + 4] * k, posture[o + 2] + posture[o + 5] * k, 0.07));
      }
    }
    out.figure.length = n;
    // Screen pixels per metre at the athlete's distance
    const unit = height / (2 * camera.position.distanceTo(now.center) * Math.tan(rad(FOV) / 2));
    for (let i = 0; i < n; i += 1) {
      projected.set(outline[i].x, outline[i].y, outline[i].z).project(camera);
      const point = out.figure[i] ?? (out.figure[i] = { x: 0, y: 0, r: 0 });
      point.x = ((projected.x + 1) / 2) * width;
      point.y = ((1 - projected.y) / 2) * height;
      point.r = outline[i].w * unit;
    }
    return out;
  }

  function draw(moment, dt) {
    const loadType = track(exercise).loadType;
    figure.update(shown, loadType);
    reflection.update(shown, loadType);

    const fade = smooth(morph);
    const still = target.hold !== null;
    ghosts.forEach((ghost, i) => {
      const age = GHOST_SECONDS * (i + 1);
      poseAt(clock - age, ghost.pose, lagAt(age));
      shift.copy(trailNow).multiplyScalar((i + 1) * GHOST_GAP * now.spread);
      writeLinks(ghost, ghost.pose, shift);
      ghost.material.opacity = still ? 0 : 0.26 * ghost.fade * fade * Math.min(1, now.spread * 2.5) * now.echo;
      ghost.line.visible = ghost.material.opacity > 0.01;
    });

    const span = GHOST_SECONDS * GHOSTS;
    for (let i = 0; i <= TRACE_STEPS; i += 1) {
      const age = (i / TRACE_STEPS) * span;
      poseAt(clock - age, scratch, lagAt(age));
      shift.copy(trailNow).multiplyScalar((age / GHOST_SECONDS) * GHOST_GAP * now.spread);
      traces.forEach(({ joint, core }) => {
        core.points[i * 3] = scratch[joint * 3] + shift.x;
        core.points[i * 3 + 1] = scratch[joint * 3 + 1] + shift.y;
        core.points[i * 3 + 2] = scratch[joint * 3 + 2] + shift.z;
      });
    }
    traces.forEach((t) => {
      t.halo.points.set(t.core.points);
      t.core.flush();
      t.halo.flush();
      const amount = still ? 0 : fade * Math.min(1, now.spread * 1.3);
      t.core.set(t.opacity * amount);
      t.halo.set((light ? 0.12 : 0.34) * t.opacity * amount);
    });

    // Guides: a plumb line over each foot's toes
    guides.line.visible = now.guides > 0.02;
    if (guides.line.visible) {
      ['n', 'f'].forEach((s, i) => {
        const x = shown[J[`${s}Toe`] * 3];
        const z = shown[J[`${s}Toe`] * 3 + 2];
        guides.data.set([x, 0.005, z, x, 0.78, z], i * 6);
      });
      guides.flush();
      guides.line.computeLineDistances();
      guides.material.color.copy(colors.accent).lerp(colors.bad, badness);
      guides.material.opacity = now.guides;
    }

    // A fault turns the body and the legs red
    const tint = badness;
    const legTint = badness;
    const azimuth = Math.atan2(camera.position.x - now.center.x, camera.position.z - now.center.z);
    const sideOn = Math.abs(Math.cos(azimuth));
    const m = figure.materials;
    lerpColor.copy(colors.bone).lerp(colors.far, sideOn);
    m.fArm.color.copy(lerpColor);
    m.fLeg.color.copy(lerpColor).lerp(colors.bad, legTint);
    m.nArm.color.copy(colors.bone);
    m.nLeg.color.copy(colors.bone).lerp(colors.bad, legTint);
    m.knee.color.copy(colors.accent).lerp(colors.bad, legTint);
    m.knee.emissive.copy(m.knee.color);
    Object.entries(reflection.materials).forEach(([name, material]) => {
      material.color.copy(m[name].color);
      material.opacity = light ? 0.05 : 0.09;
    });

    // The working muscles glow with the effort of the moment, and breathe while it moves
    const effort = still ? 0.8 : moment.effort;
    const beat = reducedMotion ? 0 : Math.sin(dustClock * Math.PI * 2 * 1.15);
    shellColor.copy(colors.shell).lerp(colors.bad, tint * 0.85);
    body.setShell(shellColor, now.body * (light ? 0.75 : 1));
    body.setMuscles(WORKING_MUSCLES[exercise] || [], effort, now.body, beat);
    body.update(shown, dustClock);

    const box = space();
    const center = box.getCenter(projected);
    room.place(center.x, center.z, box.max.x - box.min.x);
    toCamera.subVectors(camera.position, now.center).setY(0).normalize();
    room.backlight.position.copy(now.center).addScaledVector(toCamera, -1.1);
    room.backlight.scale.setScalar(Math.max(1.6, box.max.y - box.min.y) * 1.5);

    // Points of light on the joints, brighter on the ones doing the work
    const drivers = DRIVERS[exercise];
    NODES.forEach((name, i) => {
      const node = room.nodes[i];
      const works = drivers.includes(name);
      const bad = legTint > 0.4 && name.endsWith('Knee');
      node.position.fromArray(shown, J[name] * 3);
      node.material.color.copy(bad ? colors.bad : works ? colors.accent : colors.cyan);
      node.material.opacity = (works ? 0.95 : 0.5) * (name[0] === 'f' ? 1 - 0.45 * sideOn : 1) * now.body * (light ? 0.55 : 1);
      node.scale.setScalar(works ? 0.082 * (1 + 0.12 * effort * beat) : 0.056);
    });
    room.glows.forEach((glow, i) => {
      const name = drivers[i];
      glow.visible = Boolean(name);
      if (!name) return;
      const bad = legTint > 0.4 && name.endsWith('Knee');
      glow.position.fromArray(shown, J[name] * 3);
      glow.material.color.copy(bad ? colors.bad : colors.accent);
      glow.material.opacity = (light ? 0.22 : 0.5) * (0.35 + 0.65 * effort) * now.body * (bad ? 1.8 : 1);
      glow.scale.setScalar(bad ? 0.3 : 0.17 * (1 + 0.2 * effort * beat));
    });

    renderer.render(scene, camera);

    onto(shown, loadType, screen);
    screen.rep = rehearsal.slice(0, still ? 1 : 3).map((r, i) => {
      sample(exercise, still ? target.hold : i / 2, r.pose);
      return onto(r.pose, loadType, r.screen);
    });
    const total = cycleSeconds(exercise);
    const again = onFrame?.({
      screen,
      pose: shown,
      time: ((clock % total) + total) % total,
      exercise,
      label: moment.label,
      depth: moment.depth,
      index: moment.index,
      rep: moment.rep,
      playing,
      dt,
    });
    if (again) dirty = true;
  }

  // ------------------------------------------------------------------ loop
  let last = performance.now();
  let frame = 0;
  function tick(stamp) {
    frame = requestAnimationFrame(tick);
    step(Math.min(0.05, Math.max(0, (stamp - last) / 1000)));
    last = stamp;
  }

  /** Moves the clock and the camera on by `dt` seconds and draws if anything changed. */
  function step(dt) {
    if (document.hidden || !onScreen) return;

    if (target.exercise !== exercise) {
      from.set(shown);
      fromLoad = track(exercise).loadType;
      lag = 0;
      lagSpeed = 0;
      exercise = target.exercise;
      clock = scrubTo ?? (reducedMotion ? phaseStart(exercise, 2) + 0.3 : 0.6);
      morph = reducedMotion || first ? 1 : 0;
      framedFrom = morph < 1 ? { distance: now.distance, center: now.center.clone() } : null;
      dirty = true;
    }

    const rate = performance.now() < slowUntil ? 2 : 5;
    const ease = reducedMotion || first ? 1 : 1 - Math.exp(-dt * rate);
    const approach = (value, goal) => {
      if (Math.abs(goal - value) < 0.001) return goal;
      dirty = true;
      return value + (goal - value) * ease;
    };
    ['yaw', 'pitch', 'spread', 'echo', 'body', 'shiftX', 'shiftY', 'fill'].forEach((key) => {
      now[key] = approach(now[key], target[key]);
    });
    now.guides = approach(now.guides, target.guides ? 1 : 0);
    badness = approach(badness, target.guides && mistake ? 1 : 0);
    look.x = approach(look.x, lookGoal.x);
    look.y = approach(look.y, lookGoal.y);
    const aim = trailGoal(corner);
    ['x', 'y', 'z'].forEach((axisName) => { trailNow[axisName] = approach(trailNow[axisName], aim[axisName]); });
    if (morph < 1) {
      morph = Math.min(1, morph + dt / 0.7);
      dirty = true;
    }
    // Pausing, playing and changing speed ease in and out instead of switching at once
    const goalPace = playing && target.hold === null ? speed : 0;
    pace = reducedMotion ? goalPace : pace + (goalPace - pace) * (1 - Math.exp(-dt * 12));
    if (Math.abs(goalPace - pace) < 0.01) pace = goalPace;
    // A critically damped spring brings the body to the new moment after a jump
    if (lag || lagSpeed) {
      const stiffness = 11;
      const decay = Math.exp(-stiffness * dt);
      const carry = (lagSpeed + stiffness * lag) * dt;
      lagSpeed = (lagSpeed - stiffness * carry) * decay;
      lag = (lag + carry) * decay;
      if (Math.abs(lag) < 0.002 && Math.abs(lagSpeed) < 0.02) {
        lag = 0;
        lagSpeed = 0;
      }
      dirty = true;
    }
    if (scrubTo !== null) {
      // Follow the scroll position smoothly, so that wheel steps do not jump
      const gap = scrubTo - clock;
      if (Math.abs(gap) > 0.002) {
        clock += reducedMotion ? gap : gap * (1 - Math.exp(-dt * 9));
        dirty = true;
      }
    } else if (pace > 0 && target.hold === null) {
      clock += dt * pace;
      dirty = true;
    }
    if (!reducedMotion) {
      if (playing) {
        dustClock += dt;
        room.drift(dustClock);
        dirty = true;
      }
      if (target.orbit && !dragging) {
        if (!freeCamera) {
          dragYaw += target.orbit * dt;
          dirty = true;
        } else if (!handled && !flight) pendingTurn += target.orbit * dt;
      }
    }

    const box = space();
    const goal = frameCamera(box);
    if (framedFrom) {
      // The camera reframes at the same pace as the body changes, and steps back
      // if the body passes through a shape that neither framing was made for
      const t = morphEase();
      now.center.lerpVectors(framedFrom.center, wanted, t);
      let { yaw, pitch } = goal;
      if (freeCamera && fitted) {
        orbit.setFromVector3(arm.subVectors(camera.position, controls.target));
        yaw = orbit.theta;
        pitch = Math.PI / 2 - orbit.phi;
      }
      // The body as this frame will draw it, not as the last one did
      poseAt(clock, pose, lag);
      blend(from, pose, t, shown, fromLoad, track(exercise).loadType);
      const eased = framedFrom.distance + (goal.distance - framedFrom.distance) * t;
      // The skull and feet reach past their joints: keep extra room in mid change only
      now.distance = Math.max(eased, fitDistance(yaw, pitch, now.center, shown, 0.1 + 0.14 * Math.sin(Math.PI * t)));
      if (morph === 1) framedFrom = null;
      dirty = true;
    } else {
      now.distance = approach(now.distance || goal.distance, goal.distance);
      now.center.x = approach(now.center.x, wanted.x);
      now.center.y = approach(now.center.y, wanted.y);
      now.center.z = approach(now.center.z, wanted.z);
    }
    if (freeCamera) steer(dt);
    if (!dirty) return;
    dirty = false;
    first = false;

    if (!freeCamera) {
      camera.position.set(
        now.center.x + Math.sin(goal.yaw) * Math.cos(goal.pitch) * now.distance,
        now.center.y + Math.sin(goal.pitch) * now.distance,
        now.center.z + Math.cos(goal.yaw) * Math.cos(goal.pitch) * now.distance,
      );
      camera.lookAt(now.center);
    }
    if (Math.abs(now.shiftX) > 0.001 || Math.abs(now.shiftY) > 0.001) {
      camera.setViewOffset(width, height, -now.shiftX * width, -now.shiftY * height, width, height);
    } else if (camera.view?.enabled) camera.clearViewOffset();
    const reach = camera.position.distanceTo(now.center);
    scene.fog.near = reach + 0.3;
    scene.fog.far = reach + 4.5;
    lightFromBehind();

    const moment = poseAt(clock, pose, lag);
    shownDepth = moment.depth;
    if (morph < 1) {
      blend(from, pose, morphEase(), shown, fromLoad, track(exercise).loadType);
    } else shown.set(pose);
    draw(moment, dt);
  }

  function resize() {
    // Layout size, not the on-screen rectangle, which a 3D page transition can distort
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    [...ghosts, guides].forEach((l) => l.material.resolution.set(width, height));
    traces.forEach((t) => [t.core, t.halo].forEach((r) => r.material.uniforms.resolution.value.set(width, height)));
    dirty = true;
  }

  // Without a free camera: drag sideways to turn the athlete (vertical swipes still scroll the
  // page), and with a mouse the view follows the pointer a little, which shows the depth.
  const down = (e) => {
    dragging = { x: e.clientX, yaw: dragYaw };
    canvas.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    if (dragging) {
      dragYaw = dragging.yaw - (e.clientX - dragging.x) * 0.45;
      dirty = true;
    }
  };
  const up = () => { dragging = null; };
  const hover = (e) => {
    if (reducedMotion || e.pointerType !== 'mouse') return;
    lookGoal.x = -(e.clientX / window.innerWidth - 0.5) * 12;
    lookGoal.y = (e.clientY / window.innerHeight - 0.5) * 5;
  };
  const turnBy = (degrees) => {
    if (freeCamera) pendingTurn += degrees;
    else dragYaw += degrees;
    dirty = true;
  };
  const keys = (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      handled = true;
      flight = null;
      turnBy(e.key === 'ArrowLeft' ? -12 : 12);
    } else if (freeCamera && !e.ctrlKey && !e.metaKey && ['+', '=', '-'].includes(e.key)) {
      e.preventDefault();
      zoom(e.key === '-' ? 1.12 : 1 / 1.12);
    }
  };
  if (!freeCamera) {
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    window.addEventListener('pointermove', hover, { passive: true });
  }
  canvas.addEventListener('keydown', keys);

  const observer = new ResizeObserver(resize);
  observer.observe(container);
  const watcher = typeof IntersectionObserver === 'undefined'
    ? null
    : new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      dirty = true;
    });
  watcher?.observe(container);
  const lost = (e) => e.preventDefault();
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', resize);

  // Follow the light / dark switch
  const themes = new MutationObserver(readTheme);
  themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  readTheme();
  resize();
  frame = requestAnimationFrame(tick);

  return {
    canvas,
    setView(next, { newChapter = false } = {}) {
      target = { ...DEFAULT_VIEW, ...next };
      if (newChapter) {
        dragYaw = 0;
        pendingTurn = 0;
        handled = false;
        if (fitted) flight = flyTo();
      }
      dirty = true;
      // Draw the first view at once, so that a page transition already shows the athlete
      if (first) step(0);
    },
    setMistake(value) {
      mistake = value;
      if (value && !playing) clock = phaseStart(exercise, 2) + 0.3;
      dirty = true;
    },
    setPlaying(value) {
      playing = value;
      dirty = true;
    },
    setSpeed(value) {
      speed = value;
    },
    seek(time) {
      if (!reducedMotion && target.hold === null) {
        lag = shownDepth - momentAt(exercise, time).depth;
        lagSpeed = 0;
      }
      clock = time;
      scrubTo = null;
      playing = false;
      pace = 0;
      dirty = true;
    },
    /** The page drives the movement: `time` in the repetition, or null to play by itself. */
    scrub(time) {
      scrubTo = time;
      dirty = true;
    },
    /** Starts the camera away from the athlete and lets it fly in to the current view. */
    flyIn({ yaw = -70, pitch = 34, fill = 0.45 } = {}) {
      if (reducedMotion) return;
      Object.assign(now, { yaw: target.yaw + yaw, pitch, fill, spread: target.spread, shiftX: target.shiftX, shiftY: target.shiftY, body: target.body, distance: 0 });
      first = false;
      slowUntil = performance.now() + 2200;
      dirty = true;
    },
    turn: turnBy,
    /** Back to the chosen view after the reader has turned or zoomed away from it. */
    recenter() {
      if (!freeCamera) return;
      flight = flyTo();
      pendingTurn = 0;
      handled = false;
      dirty = true;
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      watcher?.disconnect();
      themes.disconnect();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('keydown', keys);
      window.removeEventListener('pointermove', hover);
      container.removeEventListener('wheel', wheelGuard, { capture: true });
      controls?.dispose();
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', resize);
      scene.traverse((object) => {
        object.geometry?.dispose();
        const material = object.material;
        if (material) {
          material.map?.dispose();
          material.dispose();
        }
      });
      renderer.dispose();
      // Browsers allow only a few 3D contexts at once, so give this one back now
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
