// Curly wool, as scribbled in the drawing: a lumpy ball covered in small loops.
import * as THREE from 'three';

const SEGMENTS = 10;
const SIDES = 4;
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);

// One curl of radius 1: a loop that spirals in and lifts, thin at both ends.
const CURL = (() => {
  const centre = (t) => {
    const a = t * Math.PI * 1.75;
    const r = 1 - 0.35 * t;
    return new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), 0.55 * t);
  };
  const points = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS;
    const c = centre(t);
    const T = centre(t + 0.001).sub(centre(t - 0.001)).normalize();
    const N = new THREE.Vector3(0, 0, 1).cross(T).normalize();
    const B = T.clone().cross(N);
    const r = 0.21 * (0.45 + 0.55 * Math.sin(Math.PI * (0.08 + 0.84 * t)));
    for (let j = 0; j < SIDES; j++) {
      const a = (j / SIDES) * Math.PI * 2;
      const p = c.clone().addScaledVector(N, Math.cos(a) * r).addScaledVector(B, Math.sin(a) * r);
      points.push({ p, shade: 1 + 0.18 * Math.sin(a) });
    }
  }
  const indices = [];
  for (let i = 0; i < SEGMENTS; i++) {
    for (let j = 0; j < SIDES; j++) {
      const a = i * SIDES + j;
      const b = i * SIDES + ((j + 1) % SIDES);
      indices.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
  }
  return { points, indices };
})();

// A curl lying on a surface with normal `out`, turned by `spin` and leant by `lean`.
export function addCurl(buf, { at, out, size, spin, lean, color }) {
  const n = out.clone().normalize();
  const a = new THREE.Vector3().crossVectors(Math.abs(n.y) < 0.9 ? UP : RIGHT, n).normalize();
  const b = new THREE.Vector3().crossVectors(n, a);
  const x = a.multiplyScalar(Math.cos(spin)).addScaledVector(b, Math.sin(spin));
  const y = new THREE.Vector3().crossVectors(n, x).multiplyScalar(Math.cos(lean)).addScaledVector(n, Math.sin(lean));
  const z = new THREE.Vector3().crossVectors(x, y);
  const first = buf.count;
  const p = new THREE.Vector3();
  for (const v of CURL.points) {
    p.copy(at).addScaledVector(x, v.p.x * size).addScaledVector(y, v.p.y * size).addScaledVector(z, v.p.z * size);
    buf.vertex(p, 0, 0, color, 0, v.shade);
  }
  for (const i of CURL.indices) buf.indices.push(first + i);
}

// Curls spread evenly over an ellipsoid. keep(point, normal) can leave places bare.
export function fleece(buf, rand, { centre, radii, gap = 0.1, size = 0.075, colourAt, keep }) {
  const [a, b, c] = radii;
  const area = 4 * Math.PI * (((a * b) ** 1.6 + (a * c) ** 1.6 + (b * c) ** 1.6) / 3) ** (1 / 1.6);
  const count = Math.round(area / (gap * gap));
  for (let i = 0; i < count; i++) {
    const height = 1 - (2 * (i + 0.5)) / count;
    const ring = Math.sqrt(1 - height * height);
    const turn = i * 2.39996323; // the golden angle
    const jitter = () => (rand() - 0.5) * gap * 0.6;
    const d = new THREE.Vector3(ring * Math.cos(turn) + jitter(), height + jitter(), ring * Math.sin(turn) + jitter()).normalize();
    const out = new THREE.Vector3(d.x / a, d.y / b, d.z / c).normalize();
    const at = new THREE.Vector3(d.x * a, d.y * b, d.z * c).add(centre).addScaledVector(out, rand() * 0.025 - 0.015);
    if (keep && !keep(at, out)) continue;
    addCurl(buf, {
      at, out, size: size * (0.8 + rand() * 0.45), spin: rand() * Math.PI * 2, lean: (rand() - 0.5) * 0.9,
      color: colourAt(at, rand),
    });
  }
}

// The lumpy ball underneath the curls.
export function core(buf, { centre, radii, color, lumps = 0.06 }) {
  const rows = 28;
  const cols = 40;
  const first = buf.count;
  for (let i = 0; i <= rows; i++) {
    const lat = (i / rows - 0.5) * Math.PI;
    for (let j = 0; j <= cols; j++) {
      const turn = (j / cols) * Math.PI * 2;
      const d = new THREE.Vector3(Math.cos(lat) * Math.sin(turn), Math.sin(lat), Math.cos(lat) * Math.cos(turn));
      const k = 1 + lumps * Math.sin(13 * d.x + 1.3) * Math.sin(11 * d.y + 2.1) * Math.sin(12 * d.z + 0.7);
      const p = new THREE.Vector3(d.x * radii[0], d.y * radii[1], d.z * radii[2]).multiplyScalar(k).add(centre);
      buf.vertex(p, j / cols, i / rows, color);
    }
  }
  buf.grid(first, rows, cols);
}
