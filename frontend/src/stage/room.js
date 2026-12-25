// The room around the athlete: a measuring floor, a turntable ring marked in degrees like a
// goniometer, dust in the light, a shadow, and a soft light on the knees and hips.
import * as THREE from 'three';

function radialTexture(stops) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  stops.forEach(([at, colour]) => gradient.addColorStop(at, colour));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/** Line segments whose ends each have their own opacity, so they can fade out. */
function fadingLines(build) {
  const points = [];
  const colors = [];
  build((x, z, alpha) => {
    points.push(x, 0, z);
    colors.push(1, 1, 1, alpha);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  const material = new THREE.LineBasicMaterial({ transparent: true, vertexColors: true, depthWrite: false });
  return new THREE.LineSegments(geometry, material);
}

const DUST = 260;

export function createRoom() {
  const group = new THREE.Group();

  const floor = new THREE.Group();
  floor.position.y = -0.004;
  const grid = fadingLines((point) => {
    const STEP = 0.25;
    const fade = (x, z) => Math.max(0, 1 - ((x / 2.2) ** 2 + (z / 1.6) ** 2));
    const add = (x, z) => point(x, z, fade(x, z));
    for (let i = -9; i <= 9; i += 1) for (let k = -7; k < 7; k += 1) { add(i * STEP, k * STEP); add(i * STEP, (k + 1) * STEP); }
    for (let k = -7; k <= 7; k += 1) for (let i = -9; i < 9; i += 1) { add(i * STEP, k * STEP); add((i + 1) * STEP, k * STEP); }
  });
  floor.add(grid);

  // The turntable: a tick every 5 degrees, a longer one every 45
  const ring = fadingLines((point) => {
    const at = (deg, r, alpha) => point(Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r, alpha);
    for (let deg = 0; deg < 360; deg += 5) {
      const major = deg % 45 === 0;
      at(deg, major ? 0.66 : 0.72, major ? 1 : 0.55);
      at(deg, 0.76, major ? 1 : 0.55);
      at(deg, 0.78, 0.9);
      at(deg + 5, 0.78, 0.9);
      at(deg, 1.06, 0.3);
      at(deg + 5, 1.06, 0.3);
    }
  });
  floor.add(ring);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: radialTexture([[0, 'rgba(0,0,0,0.6)'], [1, 'rgba(0,0,0,0)']]),
      transparent: true,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  floor.add(shadow);
  // A pool of light the athlete stands in
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 2.4),
    new THREE.MeshBasicMaterial({
      map: radialTexture([[0, 'rgba(255,255,255,0.55)'], [0.55, 'rgba(255,255,255,0.12)'], [1, 'rgba(255,255,255,0)']]),
      transparent: true,
      depthWrite: false,
    }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.001;
  floor.add(pool);
  group.add(floor);

  // Dust drifting upwards, which gives the eye a sense of depth
  const seeds = Float32Array.from({ length: DUST * 4 }, (_, i) => {
    const v = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
    return v - Math.floor(v);
  });
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
  const dot = radialTexture([[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,0.5)'], [1, 'rgba(255,255,255,0)']]);
  const dust = new THREE.Points(
    dustGeometry,
    new THREE.PointsMaterial({ size: 0.022, map: dot, transparent: true, depthWrite: false, sizeAttenuation: true }),
  );
  dust.frustumCulled = false;
  group.add(dust);

  function drift(seconds) {
    const array = dustGeometry.attributes.position.array;
    for (let i = 0; i < DUST; i += 1) {
      const [u, v, w, s] = seeds.subarray(i * 4, i * 4 + 4);
      const height = (v * 2.4 + seconds * (0.02 + s * 0.05)) % 2.4;
      array[i * 3] = (u - 0.5) * 3.6 + Math.sin(seconds * 0.3 + s * 9) * 0.05;
      array[i * 3 + 1] = height;
      array[i * 3 + 2] = (w - 0.5) * 3 + Math.cos(seconds * 0.23 + u * 7) * 0.05;
    }
    dustGeometry.attributes.position.needsUpdate = true;
  }
  drift(0);

  // Soft lights on the joints that do the work
  const glowMap = radialTexture([[0, 'rgba(255,255,255,0.95)'], [0.25, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']]);
  const glows = Array.from({ length: 4 }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, transparent: true, depthWrite: false, depthTest: false }));
    sprite.scale.setScalar(0.17);
    sprite.renderOrder = 3;
    return sprite;
  });
  glows.forEach((sprite) => group.add(sprite));

  // A crisp point with a thin ring on each major joint
  const nodeMap = radialTexture([
    [0, 'rgba(255,255,255,1)'], [0.24, 'rgba(255,255,255,1)'], [0.32, 'rgba(255,255,255,0.12)'],
    [0.56, 'rgba(255,255,255,0.1)'], [0.66, 'rgba(255,255,255,0.75)'], [0.76, 'rgba(255,255,255,0.08)'], [1, 'rgba(255,255,255,0)'],
  ]);
  const nodes = Array.from({ length: 10 }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: nodeMap, transparent: true, depthWrite: false, depthTest: false }));
    sprite.scale.setScalar(0.07);
    sprite.renderOrder = 4;
    return sprite;
  });
  nodes.forEach((sprite) => group.add(sprite));

  // Studio backlight behind the athlete, which lifts the silhouette off the background
  const backlight = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture([[0, 'rgba(255,255,255,0.7)'], [0.45, 'rgba(255,255,255,0.22)'], [1, 'rgba(255,255,255,0)']]),
    transparent: true,
    depthWrite: false,
    fog: false,
  }));
  backlight.renderOrder = -3;
  group.add(backlight);

  return {
    group,
    glows,
    nodes,
    backlight,
    drift,
    /** Centre the floor markings under the athlete. */
    place(x, z, reach) {
      floor.position.x = x;
      floor.position.z = z;
      dust.position.x = x;
      dust.position.z = z;
      shadow.scale.set(Math.max(1, reach * 1.35), 0.9, 1);
    },
    setTheme({ line, accent, cyan, light }) {
      grid.material.color.copy(line);
      grid.material.opacity = light ? 1 : 0.9;
      ring.material.color.copy(cyan);
      ring.material.opacity = light ? 0.75 : 0.5;
      shadow.material.opacity = light ? 0.3 : 0.85;
      pool.material.color.copy(cyan);
      pool.material.opacity = light ? 0.12 : 0.16;
      dust.material.color.copy(light ? accent : cyan);
      dust.material.opacity = light ? 0.35 : 0.6;
      backlight.material.color.copy(cyan);
      backlight.visible = !light;
      backlight.material.opacity = 0.13;
      const blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
      [pool, dust, backlight, ...glows, ...nodes].forEach((item) => {
        item.material.blending = blending;
        item.material.needsUpdate = true;
      });
    },
  };
}
