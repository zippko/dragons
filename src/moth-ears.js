// The moth's ears, which it flies with: two broad, soft flaps with the shape traced
// from the drawing, painted in front, mauve behind and edged with a pencil line.
import * as THREE from 'three';
import { Buffers, mesh, repairNormals } from './geometry.js';
import { EARS, curve, mx, my, paintEar, paintEarBack } from './moth-paint.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const COLS = 120; // from the head to the tip
const ROWS = 28; // from the top edge to the hem
const LAG = 0.95; // radians the tips trail the roots in a stroke

// A point of the flat ear: u of the way out from the head, v from top to hem.
function lofter({ top, hem, pairs }) {
  const upper = curve(top);
  const upperAt = (i) => upper.getPoint(i / (top.length - 1));
  // The hem is one curve per scallop, so the notches between them stay sharp.
  let start = 0;
  const scallops = hem.map((points) => {
    const scallop = { curve: curve(points), start, length: points.length - 1 };
    start += scallop.length;
    return scallop;
  });
  const lowerAt = (i) => {
    const s = scallops.findLast((each) => i >= each.start);
    return s.curve.getPoint(Math.min(1, (i - s.start) / s.length));
  };
  const middles = pairs.map(([t, h]) => upperAt(t).add(lowerAt(h)).multiplyScalar(0.5));
  const along = [0];
  for (let i = 1; i < middles.length; i++) along.push(along[i - 1] + middles[i].distanceTo(middles[i - 1]));
  return (u, v) => {
    const s = u * along.at(-1);
    let k = 1;
    while (k < along.length - 1 && along[k] < s) k++;
    const f = clamp((s - along[k - 1]) / (along[k] - along[k - 1] || 1), 0, 1);
    const [t0, h0] = pairs[k - 1];
    const [t1, h1] = pairs[k];
    return upperAt(lerp(t0, t1, f)).lerp(lowerAt(lerp(h0, h1, f)), v);
  };
}

// The tips cup forwards and the top edge rolls over.
const depth = (u, v) => -0.14 + 0.36 * u * u + 0.12 * (1 - smoothstep(v, 0.05, 0.5)) * smoothstep(u, 0.02, 0.3);
const thickness = (u, v) => 0.03 + 0.07 * Math.sin(Math.PI * clamp(v, 0, 1)) * (1 - 0.4 * u);
// The spots stand a little proud.
const dome = (ear, p) => ear.spots.reduce((sum, [x, y, r]) => sum + 0.012 * Math.max(0, 1 - ((p.x - x) ** 2 + (p.y - y) ** 2) / (r * r)), 0);

function shape(ear) {
  const at = lofter(ear);
  const front = new Buffers();
  const back = new Buffers();
  const white = new THREE.Color(1, 1, 1);
  const { box } = ear;
  for (let i = 0; i <= ROWS; i++) {
    const v = i / ROWS;
    for (let j = 0; j <= COLS; j++) {
      const u = j / COLS;
      const p = at(u, v);
      const s = (p.x - box.x) / box.width;
      const t = 1 - (p.y - box.y) / box.height;
      const middle = depth(u, v);
      const half = thickness(u, v) / 2;
      front.vertex(new THREE.Vector3(mx(p.x), my(p.y), middle + half + dome(ear, p)), s, t, white);
      back.vertex(new THREE.Vector3(mx(p.x), my(p.y), middle - half), s, t, white);
    }
  }
  front.grid(0, ROWS, COLS, ear.side > 0);
  back.grid(0, ROWS, COLS, ear.side < 0);

  // A rounded edge all the way round, the colour of a pencil line.
  const loop = [];
  for (let j = 0; j <= COLS; j++) loop.push([j / COLS, 0]);
  for (let j = COLS - 1; j >= 0; j--) loop.push([j / COLS, 1]);
  const points = loop.map(([u, v]) => {
    const p = at(u, v);
    return new THREE.Vector3(mx(p.x), my(p.y), depth(u, v));
  });
  const rim = new Buffers();
  const sides = 6;
  const above = new THREE.Color(0x5e3040);
  const below = new THREE.Color(0x6a4038);
  const z = new THREE.Vector3(0, 0, 1);
  points.forEach((p, i) => {
    const T = points[Math.min(points.length - 1, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize();
    const N = new THREE.Vector3().crossVectors(z, T).normalize();
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const q = p.clone().addScaledVector(N, Math.cos(a) * 0.024).addScaledVector(z, Math.sin(a) * 0.024);
      rim.vertex(q, 0, 0, loop[i][1] ? below : above);
    }
  });
  rim.grid(0, points.length - 1, sides);
  return { front, back, rim };
}

export function buildEars(parent, origin) {
  const physical = (params) => new THREE.MeshPhysicalMaterial({ metalness: 0, ...params });
  const velvet = { roughness: 0.72, sheen: 0.25, sheenRoughness: 0.5, specularIntensity: 0.3 };
  const behind = physical({ ...paintEarBack(), ...velvet, sheenColor: new THREE.Color(0xd98aa8) });
  const edge = physical({ vertexColors: true, roughness: 0.65 });

  const ears = EARS.map((ear) => {
    const name = ear.side < 0 ? 'Left ear' : 'Right ear';
    const parts = shape(ear);
    const painted = physical({ ...paintEar(ear), ...velvet, sheenColor: new THREE.Color(0xffa860) });
    const root = new THREE.Vector2(mx(ear.root[0]), my(ear.root[1])).sub(new THREE.Vector2(origin.x, origin.y));
    let span = 0;
    const meshes = [['front', painted], ['back', behind], ['rim', edge]].map(([part, material]) => {
      const geometry = parts[part].geometry();
      geometry.translate(-origin.x, -origin.y, -origin.z);
      const m = mesh(geometry, material, parent, `${name} ${part}`);
      m.frustumCulled = false;
      const rest = Float32Array.from(geometry.attributes.position.array);
      for (let i = 0; i < rest.length; i += 3) span = Math.max(span, ear.side * (rest[i] - root.x));
      return { geometry, rest };
    });
    return { side: ear.side, root, span, meshes };
  });

  const STEPS = 40;
  const angle = new Float32Array(STEPS + 1);
  const spineX = new Float32Array(STEPS + 1);
  const spineY = new Float32Array(STEPS + 1);

  // Bends each ear along its length. waves: [{ amp, phase }] travel out to the tip;
  // raise lifts the whole ear. With everything at zero the ears are as drawn.
  function bend({ side, root, span, meshes }, waves, raise) {
    const ds = span / STEPS;
    for (let k = 0; k <= STEPS; k++) {
      const d = k / STEPS;
      angle[k] = raise * (0.4 + 0.6 * d)
        + waves.reduce((sum, w) => sum + w.amp * (0.35 + 0.7 * d) * Math.sin(w.phase - LAG * d), 0);
      if (!k) continue;
      const mean = (angle[k] + angle[k - 1]) / 2;
      spineX[k] = spineX[k - 1] + side * Math.cos(mean) * ds;
      spineY[k] = spineY[k - 1] + Math.sin(mean) * ds;
    }
    for (const { geometry, rest } of meshes) {
      const position = geometry.attributes.position;
      const out = position.array;
      for (let i = 0; i < out.length; i += 3) {
        const s = side * (rest[i] - root.x);
        const h = rest[i + 1] - root.y;
        const d = clamp(s / span, 0, 1);
        let a = angle[0];
        let x = side * Math.cos(a) * s;
        let y = Math.sin(a) * s;
        if (s > 0) {
          const k = Math.min(STEPS - 1, Math.floor(s / ds));
          const f = s / ds - k;
          a = lerp(angle[k], angle[k + 1], f);
          x = lerp(spineX[k], spineX[k + 1], f);
          y = lerp(spineY[k], spineY[k + 1], f);
        }
        out[i] = root.x + x - side * Math.sin(a) * h;
        out[i + 1] = root.y + y + Math.cos(a) * h;
        // The soft tips trail behind the stroke.
        out[i + 2] = rest[i + 2] - waves.reduce((sum, w) => sum + 0.4 * w.amp * d * d * Math.cos(w.phase - LAG * d), 0);
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.userData.donors = repairNormals(geometry, geometry.userData.donors);
    }
  }

  let last = '';
  return (waves, raise) => {
    const moving = waves.filter((w) => w.amp > 1e-4);
    // Only rebuild the shape and its shading when the ears have moved.
    const key = `${raise},${moving.map((w) => `${w.amp},${w.phase}`)}`;
    if (key === last) return;
    last = key;
    for (const ear of ears) bend(ear, moving, raise);
  };
}
