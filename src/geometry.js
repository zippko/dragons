// Shared measurements, colours and mesh builders.
import * as THREE from 'three';
import { scaleOutline } from './textures.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

export const PX = 0.01; // world units per drawing pixel
export const toX = (px) => (px - 370) * PX;
export const toY = (py) => (838 - py) * PX;

const colour = (hex) => new THREE.Color(hex);
export const PALETTE = {
  back: colour(0x2c2f35),
  flank: colour(0x423f40),
  under: colour(0x574d47),
  belly: colour(0x685b4d),
  snout: colour(0x5c534f),
  ink: colour(0x100c0e),
  hornBase: colour(0x1c1816),
  hornTip: colour(0x8c7a62),
  claw: colour(0x2a221d),
  clawTip: colour(0xc9bb9c),
  toothRoot: colour(0xb99f79),
  tooth: colour(0xeee5d0),
};

export function mesh(geometry, material, parent, name) {
  const m = new THREE.Mesh(geometry, material);
  m.name = name;
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Vertices that only touch collapsed triangles (scale tips, cap poles) come out
// with a zero normal, which glTF does not allow. Borrow one from the same spot.
// Returns the [vertex, donor] pairs so animated meshes can reuse them.
export function repairNormals(geometry, pairs) {
  const { position, normal } = geometry.attributes;
  const zero = (i) => !(normal.getX(i) || normal.getY(i) || normal.getZ(i));
  if (!pairs) {
    const spot = (i) =>
      `${Math.round(position.getX(i) * 1e4)},${Math.round(position.getY(i) * 1e4)},${Math.round(position.getZ(i) * 1e4)}`;
    const lost = [];
    for (let i = 0; i < normal.count; i++) if (zero(i)) lost.push(i);
    const donors = new Map(lost.map((i) => [spot(i), -1]));
    for (let i = 0; lost.length && i < normal.count; i++) {
      if (!zero(i) && donors.has(spot(i))) donors.set(spot(i), i);
    }
    pairs = lost.map((i) => [i, donors.get(spot(i))]);
  }
  for (const [i, j] of pairs) {
    if (j < 0) normal.setXYZ(i, 0, 0, 1);
    else normal.setXYZ(i, normal.getX(j), normal.getY(j), normal.getZ(j));
  }
  return pairs;
}

export class Buffers {
  positions = [];
  uvs = [];
  colors = [];
  indices = [];
  arc = []; // distance along the spine, used to animate the tail

  vertex(p, u, v, color, arc = 0, shade = 1) {
    this.positions.push(p.x, p.y, p.z);
    this.uvs.push(u, v);
    this.colors.push(
      Math.round(clamp(color.r * shade, 0, 1) * 65535),
      Math.round(clamp(color.g * shade, 0, 1) * 65535),
      Math.round(clamp(color.b * shade, 0, 1) * 65535));
    this.arc.push(arc);
  }

  get count() {
    return this.positions.length / 3;
  }

  // Triangulates a (rows+1) x (cols+1) block of vertices added in row order.
  grid(first, rows, cols, flip = false) {
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const a = first + i * (cols + 1) + j;
        const b = a + 1;
        const c = a + cols + 1;
        const d = c + 1;
        if (flip) this.indices.push(a, c, b, b, c, d);
        else this.indices.push(a, b, c, b, d, c);
      }
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    // Coordinates that never tile fit in 16 bits, which halves their size in the .glb.
    g.setAttribute('uv', this.uvs.every((t) => t >= 0 && t <= 1)
      ? new THREE.Uint16BufferAttribute(this.uvs.map((t) => Math.round(t * 65535)), 2, true)
      : new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setAttribute('color', new THREE.Uint16BufferAttribute(this.colors, 3, true));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    repairNormals(g);
    return g;
  }
}

// A tube with a varying radius along a traced centre line.
export class Tube {
  // squash < 1 makes the cross-section narrower in depth.
  constructor(curve, radiusAt, { squash = 1, steps = 200 } = {}) {
    this.squash = squash;
    this.swell = () => 0; // extra radius for muscles: (s, phi) => units
    this.samples = [];
    let s = 0;
    for (let i = 0; i <= steps; i++) {
      const p = curve.getPoint(i / steps);
      if (i) s += p.distanceTo(this.samples[i - 1].p);
      this.samples.push({ p, s, r: radiusAt(i / steps) });
    }
    this.length = s;
  }

  // points: [px, py, radiusPx, z] taken from the drawing.
  static traced(points, options) {
    const curve = new THREE.CatmullRomCurve3(
      points.map(([px, py, , z = 0]) => new THREE.Vector3(toX(px), toY(py), z)), false, 'centripetal');
    return new Tube(curve, (t) => {
      const f = t * (points.length - 1);
      const k = Math.min(points.length - 2, Math.floor(f));
      return lerp(points[k][2], points[k + 1][2], smoothstep(f - k, 0, 1)) * PX;
    }, options);
  }

  frame(s) {
    const list = this.samples;
    let lo = 0;
    let hi = list.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (list[mid].s <= s) lo = mid;
      else hi = mid;
    }
    const a = list[lo];
    const b = list[hi];
    const t = clamp((s - a.s) / (b.s - a.s || 1), 0, 1);
    const T = b.p.clone().sub(a.p).normalize();
    const B = new THREE.Vector3(0, 0, 1).addScaledVector(T, -T.z).normalize();
    return { C: a.p.clone().lerp(b.p, t), r: lerp(a.r, b.r, t), T, B, N: B.clone().cross(T) };
  }

  // Surface point; s outside [0, length] wraps around the rounded end caps.
  // phi = 0 is the top, PI/2 the near side and PI the underside.
  point(s, phi, lift = 0) {
    const inside = clamp(s, 0, this.length);
    const f = this.frame(inside);
    let r = f.r + this.swell(inside, phi);
    const over = s - inside;
    if (over) {
      const a = clamp(over / f.r, -Math.PI / 2, Math.PI / 2);
      f.C.addScaledVector(f.T, Math.sin(a) * f.r);
      r *= Math.cos(a);
    }
    return f.C
      .addScaledVector(f.N, Math.cos(phi) * (r + lift))
      .addScaledVector(f.B, Math.sin(phi) * (r * this.squash + lift));
  }

  // The hide underneath the scales. color: (s, phi) => THREE.Color
  geometry({ radial = 24, color, step = 0.06, lift = 0 }) {
    const buf = new Buffers();
    const r0 = this.samples[0].r;
    const r1 = this.samples.at(-1).r;
    const rings = [];
    for (let i = 5; i >= 1; i--) rings.push((-r0 * Math.PI * i) / 10);
    const n = Math.ceil(this.length / step);
    for (let i = 0; i <= n; i++) rings.push((this.length * i) / n);
    for (let i = 1; i <= 5; i++) rings.push(this.length + (r1 * Math.PI * i) / 10);
    const mean = this.samples.reduce((sum, q) => sum + q.r, 0) / this.samples.length;
    const repeat = Math.max(1, Math.round((2 * Math.PI * mean) / 0.7));
    for (const s of rings) {
      for (let j = 0; j <= radial; j++) {
        const phi = (j / radial) * Math.PI * 2;
        buf.vertex(this.point(s, phi, lift), s / 0.7, (j / radial) * repeat, color(s, phi), s);
      }
    }
    buf.grid(0, rings.length - 1, radial);
    return buf;
  }
}

// Vertex layout of one scale; small scales get the coarse one.
const FINE = { along: [0, 0.36, 0.66, 0.89, 1], across: [-1, -0.55, 0, 0.55, 1] };
const COARSE = { along: [0, 0.55, 0.88, 1], across: [-1, 0, 1] };

// A solid, keeled reptile scale. place(a, across, height) returns the point
// a of the way from base to tip, `across` widths off the centre line and
// `height` above the hide. The outer ring of vertices turns down into the hide,
// which gives each scale a rounded, shadow-casting edge.
export function addScale(buf, rand, place, { width, color, arcAt = () => 0, lift = 1, keel = 1, coarse = false }) {
  const { along, across: columns } = coarse ? COARSE : FINE;
  const variant = Math.floor(rand() * 4);
  const first = buf.count;
  const vertex = (a, w, skirt) => {
    const across = w * scaleOutline(a);
    const ridge = w === 0 ? Math.sin(Math.PI * Math.min(1, a * 0.92)) : 0;
    const height = skirt
      ? -0.012
      : width * (0.035 + 0.17 * a * a * lift + 0.07 * (1 - w * w) + 0.09 * ridge * keel);
    const shade = skirt ? 0.4 : lerp(0.55, 1.05, smoothstep(a, 0, 0.55)) * (1 + 0.2 * ridge);
    buf.vertex(place(a, across, height), (variant + 0.5 + across) / 4, 1 - a, color, arcAt(a), shade);
  };
  for (let i = 0; i <= along.length; i++) {
    const a = along[Math.min(i, along.length - 1)];
    const end = i === along.length;
    vertex(a, -1, true);
    for (const w of columns) vertex(a, w, end);
    vertex(a, 1, true);
  }
  buf.grid(first, along.length, columns.length + 1);
}

// Rows of overlapping scales around a tube, tips pointing along it.
export function scaleTube(tube, rand, buf, { from, to, widthAt, colorAt, skip, lift, keel, coarse }) {
  let s = from ?? -tube.samples[0].r * 0.7;
  const end = to ?? tube.length + tube.samples.at(-1).r * 0.2;
  for (let row = 0; s < end; row++) {
    const inside = clamp(s, 0, tube.length);
    const r = tube.frame(inside).r;
    const width = widthAt(r, inside);
    const length = width * 1.1;
    const count = Math.max(5, Math.round((2 * Math.PI * r) / (width * 0.8)));
    for (let j = 0; j < count; j++) {
      const phi = ((j + (row % 2) * 0.5 + (rand() - 0.5) * 0.2) / count) * Math.PI * 2;
      const s0 = s + (rand() - 0.5) * length * 0.16;
      const w = width * (0.92 + rand() * 0.22);
      const l = length * (0.9 + rand() * 0.22);
      if (skip?.(s0 + l * 0.5, phi)) continue;
      addScale(buf, rand, (a, across, h) => tube.point(s0 + a * l, phi + (across * w) / r, h), {
        width: w, color: colorAt(s0, phi, rand), arcAt: (a) => s0 + a * l, lift, keel, coarse,
      });
    }
    s += length * 0.5;
  }
  return buf;
}

// A curved, tapering horn, claw, tooth or spine, flattened in depth by `squash`.
export function spike(buf, { base, bend, tip, radius, from, to, squash = 1, rings = 0, radial = 10, steps = 14, arc = 0 }) {
  const curve = new THREE.QuadraticBezierCurve3(base, bend, tip);
  const first = buf.count;
  const color = new THREE.Color();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const c = curve.getPoint(t);
    const T = curve.getTangent(t);
    const L = new THREE.Vector3(0, 0, 1).addScaledVector(T, -T.z).normalize();
    const N = L.clone().cross(T);
    const ridge = 1 + rings * Math.max(0, Math.sin(t * 40)) * (1 - t);
    const r = (radius * (1 - t ** 1.5) + 0.002) * ridge;
    color.copy(from).lerp(to, t ** 1.6);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const p = c.clone().addScaledVector(N, Math.cos(a) * r).addScaledVector(L, Math.sin(a) * r * squash);
      buf.vertex(p, t, j / radial, color, arc);
    }
  }
  buf.grid(first, steps, radial);
}
