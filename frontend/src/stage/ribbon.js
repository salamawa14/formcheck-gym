// A trail drawn as one continuous band that faces the camera. It fades and thins towards its
// older end, with no seams or bright dots where the pieces meet.
import * as THREE from 'three';

const VERTEX = /* glsl */ `
  attribute vec3 previous;
  attribute vec3 next;
  attribute float side;
  attribute float along; // 0 at the newest point, 1 at the oldest
  uniform vec2 resolution;
  uniform float width; // screen pixels
  varying float vSide;
  varying float vAlong;
  varying float vHalf;

  void main() {
    mat4 toClip = projectionMatrix * modelViewMatrix;
    vec4 here = toClip * vec4(position, 1.0);
    vec4 before = toClip * vec4(previous, 1.0);
    vec4 after = toClip * vec4(next, 1.0);
    vec2 a = (here.xy / here.w - before.xy / before.w) * resolution;
    vec2 b = (after.xy / after.w - here.xy / here.w) * resolution;
    vec2 heading = (length(a) > 0.001 ? normalize(a) : vec2(0.0)) + (length(b) > 0.001 ? normalize(b) : vec2(0.0));
    heading = length(heading) > 0.001 ? normalize(heading) : vec2(1.0, 0.0);
    float half_ = width * 0.5 * (1.0 - 0.55 * along) + 1.0; // one spare pixel for a soft edge
    here.xy += vec2(-heading.y, heading.x) * side * half_ * 2.0 / resolution * here.w;
    gl_Position = here;
    vSide = side;
    vAlong = along;
    vHalf = half_;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;
  uniform float soft; // 0 = a crisp line, 1 = a glow
  varying float vSide;
  varying float vAlong;
  varying float vHalf;

  void main() {
    float fade = pow(1.0 - vAlong, 1.6);
    float crisp = clamp((1.0 - abs(vSide)) * vHalf, 0.0, 1.0);
    float glow = pow(1.0 - abs(vSide), 2.0);
    float alpha = opacity * fade * mix(crisp, glow, soft);
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

/**
 * A trail through `count` points. Fill `points` (x, y, z each, newest first), then call
 * `flush`. `set` gives its opacity, and the screen size goes into `resolution`.
 */
export function createRibbon(count, { width, soft = 0 }) {
  const points = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  const attribute = (size) => new THREE.BufferAttribute(new Float32Array(count * 2 * size), size);
  const position = attribute(3);
  const previous = attribute(3);
  const next = attribute(3);
  const side = attribute(1);
  const along = attribute(1);
  const index = [];
  for (let i = 0; i < count; i += 1) {
    side.array.set([1, -1], i * 2);
    along.array.set([i / (count - 1), i / (count - 1)], i * 2);
    if (i < count - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  geometry.setIndex(index);
  geometry.setAttribute('position', position);
  geometry.setAttribute('previous', previous);
  geometry.setAttribute('next', next);
  geometry.setAttribute('side', side);
  geometry.setAttribute('along', along);

  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      color: { value: new THREE.Color() },
      opacity: { value: 1 },
      soft: { value: soft },
      width: { value: width },
      resolution: { value: new THREE.Vector2(1, 1) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  const copy = (target, i, from) => {
    const k = Math.min(count - 1, Math.max(0, from)) * 3;
    for (let n = 0; n < 2; n += 1) {
      target[(i * 2 + n) * 3] = points[k];
      target[(i * 2 + n) * 3 + 1] = points[k + 1];
      target[(i * 2 + n) * 3 + 2] = points[k + 2];
    }
  };

  return {
    mesh,
    material,
    points,
    flush() {
      for (let i = 0; i < count; i += 1) {
        copy(position.array, i, i);
        copy(previous.array, i, i - 1);
        copy(next.array, i, i + 1);
      }
      position.needsUpdate = true;
      previous.needsUpdate = true;
      next.needsUpdate = true;
    },
    set(opacity) {
      material.uniforms.opacity.value = opacity;
      mesh.visible = opacity > 0.01;
    },
  };
}
