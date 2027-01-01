// The head: a sculpted, feathered skull with lidded eyes, teeth, antlers and crest.
import * as THREE from 'three';
import { Buffers, PALETTE, PX, Tube, addFeather, mesh, plume, spike, toX, toY } from './geometry.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

// [px, top py, bottom py, half-width px] from nose tip to back of the skull.
const HEAD = [
  [95, 516, 522, 0], [97, 505, 531, 9], [102, 490, 540, 16], [111, 473, 545, 22], [123, 458, 546, 27],
  [137, 442, 545, 33], [151, 431, 546, 39], [167, 425, 550, 45], [187, 426, 553, 49],
  [209, 430, 557, 49], [229, 437, 554, 45], [244, 450, 542, 36], [254, 468, 524, 23],
  [258, 484, 510, 10], [259, 496, 498, 0],
];

const headTable = (() => {
  const channel = (c) => new THREE.SplineCurve(HEAD.map((row, i) => new THREE.Vector2(i, row[c])));
  const curves = [0, 1, 2, 3].map(channel);
  return Array.from({ length: 97 }, (_, i) => curves.map((curve) => curve.getPoint(i / 96).y));
})();

function headAt(px) {
  let i = 1;
  while (i < headTable.length - 1 && headTable[i][0] < px) i++;
  const a = headTable[i - 1];
  const b = headTable[i];
  const t = clamp((px - a[0]) / (b[0] - a[0] || 1), 0, 1);
  return { top: lerp(a[1], b[1], t), bottom: lerp(a[2], b[2], t), half: lerp(a[3], b[3], t) * 1.12 };
}

const MOUTH = [[99, 526], [112, 536], [127, 536], [142, 530], [160, 526], [181, 523], [202, 513]];

// Height of the mouth line at px.
function mouthAt(px) {
  let i = 1;
  while (i < MOUTH.length - 1 && MOUTH[i][0] < px) i++;
  const [x0, y0] = MOUTH[i - 1];
  const [x1, y1] = MOUTH[i];
  return lerp(y0, y1, clamp((px - x0) / (x1 - x0), 0, 1));
}

const gauss = (x, y = 0) => Math.exp(-x * x - y * y);
const squarish = (v) => Math.sign(v) * Math.abs(v) ** (2 / 2.4);

// Raises the brow, cheek and nostrils; sinks the eye socket and mouth line.
function sculpt(px, py, phi) {
  const top = Math.max(0, Math.sin(phi));
  let d = 0.105 * gauss((px - 179) / 30, (py - 466) / 10) // brow ridge
    - 0.045 * gauss((px - 175) / 27, (py - 492) / 17) // eye socket
    + 0.055 * gauss((px - 214) / 22, (py - 524) / 18) // jaw muscle
    + 0.06 * gauss((px - 113) / 9, (py - 495) / 7) // nostril
    - 0.022 * gauss((px - 213) / 18, (py - 463) / 14) // temple
    + 0.035 * gauss(Math.cos(phi) / 0.35) * top * smoothstep(px, 104, 126) * (1 - smoothstep(px, 148, 176));
  if (px < 204) {
    const m = py - mouthAt(px);
    d += -0.034 * gauss(m / 3.5) + 0.018 * gauss((m + 8) / 5);
  }
  return d;
}

// phi = 0 is the near side, PI/2 the top of the head.
function headPoint(px, phi, lift = 0) {
  const { top, bottom, half } = headAt(px);
  const cy = (toY(top) + toY(bottom)) / 2;
  const ry = (toY(top) - toY(bottom)) / 2;
  const sy = squarish(Math.sin(phi));
  const sz = squarish(Math.cos(phi));
  const py = 838 - (cy + ry * sy) / PX;
  // The sculpting fades out towards the closed ends of the skull.
  const out = lift + sculpt(px, py, phi) * Math.min(1, half / 16);
  return new THREE.Vector3(toX(px), cy + (ry + out) * sy, (half * PX + out) * sz);
}

// The point at a height of the drawing on the near (side = 1) or far surface.
function headSide(px, py, side, lift = 0) {
  const { top, bottom } = headAt(px);
  const u = clamp((toY(py) - (toY(top) + toY(bottom)) / 2) / ((toY(top) - toY(bottom)) / 2), -0.99, 0.99);
  const angle = Math.asin(Math.sign(u) * Math.abs(u) ** 1.2);
  return headPoint(px, side > 0 ? angle : Math.PI - angle, lift);
}

function headColour(px, py, phi) {
  const colour = PALETTE.back.clone().lerp(PALETTE.flank, 1 - smoothstep(Math.sin(phi), 0.1, 0.8));
  const jaw = px < 225 ? smoothstep(py - mouthAt(px), 1, 9) : smoothstep(py, 520, 545);
  colour.lerp(PALETTE.under, jaw * 0.8);
  colour.lerp(PALETTE.snout, (1 - smoothstep(px, 106, 152)) * 0.8);
  if (px < 204) colour.lerp(PALETTE.ink, gauss((py - mouthAt(px)) / 3) * 0.85);
  return colour.lerp(PALETTE.ink, gauss((px - 175) / 30, (py - 490) / 18) * 0.65);
}

function skull() {
  const buf = new Buffers();
  const radial = 72;
  for (const [px] of headTable) {
    const { top, bottom, half } = headAt(px);
    const girth = ((bottom - top) / 2 + half) * PX * 0.5;
    for (let j = 0; j <= radial; j++) {
      const phi = (j / radial) * Math.PI * 2;
      const p = headPoint(px, phi);
      buf.vertex(p, (j / radial) * 5, (p.x + girth) * 1.6, headColour(px, 838 - p.y / PX, phi));
    }
  }
  buf.grid(0, headTable.length - 1, radial, true);
  return buf.geometry();
}

function feathers(rand) {
  const buf = new Buffers();
  const steps = 72;
  const step = (Math.PI * 2) / steps;
  // Eyes, lips and nostrils stay bare.
  const bare = (px, phi) => {
    const p = headPoint(px, phi);
    const py = 838 - p.y / PX;
    return (Math.abs(p.z) > 0.12 && ((px - 175) / 30) ** 2 + ((py - 491) / 18) ** 2 < 1)
      || (px < 202 && Math.abs(py - mouthAt(px)) < 5)
      || ((px - 113) / 9) ** 2 + ((py - 498) / 8) ** 2 < 1;
  };
  for (let px = 101, row = 0; px < 250; row++) {
    // Fine, narrow feathers on the muzzle, fuller ones towards the back of the skull.
    const width = lerp(0.04, 0.085, smoothstep(px, 112, 215));
    const ring = Array.from({ length: steps + 1 }, (_, i) => headPoint(px + width * 100, i * step));
    const reach = [0];
    for (let i = 1; i <= steps; i++) reach.push(reach[i - 1] + ring[i].distanceTo(ring[i - 1]));
    const count = Math.max(5, Math.round(reach[steps] / (width * 0.65)));
    for (let j = 0; j < count; j++) {
      const along = (((j + (row % 2) * 0.5 + (rand() - 0.5) * 0.3) / count) % 1 + 1) % 1 * reach[steps];
      let k = 1;
      while (k < steps && reach[k] < along) k++;
      const perRadian = (reach[k] - reach[k - 1]) / step;
      const phi = (k - 1) * step + (along - reach[k - 1]) / (perRadian || 1);
      const w = width * (0.85 + rand() * 0.3);
      const from = px + (rand() - 0.5) * width * 30;
      // In drawing pixels. A feather stops short of anything that stays bare.
      let length = w * lerp(270, 300, smoothstep(px, 150, 240));
      for (let a = 0; a <= 1; a += 0.125) {
        if (!bare(from + a * length, phi)) continue;
        length *= Math.max(0, a - 0.125);
        break;
      }
      if (length < w * 90) continue;
      const r = Math.max(0.07, perRadian);
      const middle = from + length / 2;
      const color = headColour(middle, 838 - headPoint(middle, phi).y / PX, phi).multiplyScalar(0.88 + rand() * 0.26);
      addFeather(buf, rand, (a, across, h) => headPoint(from + a * length, phi - (across * w) / r, h * 0.8), {
        width: w, color, tipColor: color.clone().lerp(PALETTE.glint, 0.15), lift: 0.6,
      });
    }
    px += width * 70;
  }
  return buf.geometry();
}

// Teeth showing over the lips.
function teeth() {
  const buf = new Buffers();
  for (const side of [1, -1]) {
    // [px, length, radius]; the first is the fang.
    for (const [px, length, radius] of [[104, 0.17, 0.03], [113, 0.07, 0.017], [122, 0.052, 0.015], [131, 0.075, 0.018], [141, 0.048, 0.014], [151, 0.062, 0.015], [161, 0.04, 0.012], [171, 0.032, 0.011]]) {
      const base = headSide(px, mouthAt(px) - 3, side, 0.004);
      const tip = base.clone().add(new THREE.Vector3(0.012, -length, side * 0.014));
      const bend = base.clone().add(new THREE.Vector3(-0.012, -length * 0.55, side * 0.022));
      spike(buf, { base, bend, tip, radius, from: PALETTE.toothRoot, to: PALETTE.tooth, squash: 0.8, radial: 8, steps: 8 });
    }
    for (const [px, length] of [[118, 0.042], [136, 0.05], [156, 0.032]]) {
      const base = headSide(px, mouthAt(px) + 3, side, 0.004);
      const tip = base.clone().add(new THREE.Vector3(0, length, side * 0.012));
      const bend = base.clone().add(new THREE.Vector3(-0.008, length * 0.55, side * 0.016));
      spike(buf, { base, bend, tip, radius: 0.012, from: PALETTE.toothRoot, to: PALETTE.tooth, radial: 8, steps: 6 });
    }
  }
  return buf.geometry();
}

// Deer antlers: a beam rising from behind each eye and sweeping back, with tines.
// [px, py, z] in the drawing's pixels; z is mirrored for the far side.
const BEAM = [[196, 452, 0.16], [212, 414, 0.27], [238, 384, 0.4], [258, 350, 0.5], [262, 318, 0.57], [251, 290, 0.6]];
// [how far along the beam, bend, point, radius]
const TINES = [
  [0.22, [180, 418, 0.32], [162, 374, 0.38], 0.052],
  [0.47, [222, 356, 0.46], [212, 308, 0.56], 0.047],
  [0.67, [292, 348, 0.6], [314, 310, 0.7], 0.043],
  [0.84, [282, 310, 0.58], [296, 276, 0.64], 0.035],
];

function antlers() {
  const buf = new Buffers();
  const bone = (t) => PALETTE.antlerBase.clone().lerp(PALETTE.antlerTip, smoothstep(t, 0.3, 1));
  for (const side of [1, -1]) {
    const at = ([px, py, z]) => new THREE.Vector3(toX(px), toY(py), side * z);
    const curve = new THREE.CatmullRomCurve3(BEAM.map(at), false, 'centripetal');
    const beam = new Tube(curve, (t) => lerp(0.092, 0.022, t), { steps: 80 });
    // A knobbly burr where it leaves the skull.
    beam.swell = (s, phi) => Math.exp(-(((s - 0.26) / 0.035) ** 2)) * (0.036 + 0.014 * Math.sin(phi * 11));
    buf.append(beam.geometry({ radial: 14, step: 0.035, color: (s) => bone(clamp(s / beam.length, 0, 1)) }));
    for (const [t, bend, tip, radius] of TINES) {
      spike(buf, {
        base: curve.getPointAt(t), bend: at(bend), tip: at(tip), radius,
        from: bone(t), to: PALETTE.antlerTip, radial: 10, steps: 16,
      });
    }
  }
  return buf.geometry();
}

// Long feathers: a crest between the antlers, a ruff behind the jaw and brows.
function plumage(rand) {
  const buf = new Buffers();
  const at = (px, py, z) => new THREE.Vector3(toX(px), toY(py), z);
  const add = (base, bend, tip, width, facing, from) => {
    const color = from.clone().multiplyScalar(0.8 + rand() * 0.45);
    plume(buf, rand, { base, bend, tip, width, facing: facing.normalize(), color, tipColor: PALETTE.glint });
  };
  // [base, bend, point, how far to one side]
  for (const [[bx, by], [mx, my], [tx, ty], z] of [
    [[176, 438], [184, 408], [214, 388], 0],
    [[186, 438], [202, 398], [242, 382], 0.02],
    [[198, 436], [226, 398], [272, 388], 0.08], [[198, 436], [226, 398], [272, 388], -0.08],
    [[212, 438], [244, 410], [292, 410], 0.04], [[212, 438], [244, 412], [288, 418], -0.04],
    [[226, 446], [258, 428], [300, 438], 0.11], [[226, 446], [258, 428], [300, 438], -0.11],
  ]) {
    add(at(bx, by, z * 0.6), at(mx, my, z), at(tx, ty, z * 1.7), 0.12,
      new THREE.Vector3(0, 0.3 * Math.sign(z), 1), PALETTE.back);
  }
  for (const side of [1, -1]) {
    for (const [px, py, dx, dy, width] of [[214, 536, 0.44, -0.17, 0.11], [226, 520, 0.54, -0.07, 0.13], [233, 502, 0.56, 0.04, 0.12], [230, 484, 0.46, 0.13, 0.1]]) {
      const base = headSide(px, py, side, -0.02);
      const tip = base.clone().add(new THREE.Vector3(dx, dy, side * 0.14));
      const bend = base.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, -0.02, side * 0.07));
      add(base, bend, tip, width, new THREE.Vector3(0, 0.15, side), PALETTE.flank);
      // Shorter ones in between, so the ruff looks soft rather than a fan of leaves.
      for (const shift of [-1, 1]) {
        const reach = 0.5 + rand() * 0.2;
        const end = base.clone().lerp(tip, reach).add(new THREE.Vector3(0, shift * (0.05 + rand() * 0.04), side * 0.03));
        add(base, base.clone().lerp(end, 0.5).add(new THREE.Vector3(0, -0.01, side * 0.05)), end,
          width * 0.85, new THREE.Vector3(0, 0.15, side), PALETTE.flank);
      }
    }
    // Brows, swept up and back over the eye.
    for (const [px, py, width] of [[166, 463, 0.06], [180, 459, 0.075], [195, 462, 0.075]]) {
      const base = headSide(px, py, side, -0.005);
      const tip = base.clone().add(new THREE.Vector3(0.3, 0.12, side * 0.06));
      const bend = base.clone().add(new THREE.Vector3(0.1, 0.09, side * 0.05));
      add(base, bend, tip, width, new THREE.Vector3(0, 0.4, side), PALETTE.flank);
    }
  }
  return buf.geometry();
}

// A glossy eyeball between two skin lids that close when it blinks.
function eye(side, materials, parent) {
  const group = new THREE.Group();
  group.name = side > 0 ? 'Eye near' : 'Eye far';
  group.position.set(toX(175), toY(491), side * (headAt(175).half * PX - 0.085));
  group.rotation.set(0, -side * 0.24, 0.4);
  group.scale.set(1.35, 1, 0.9);
  parent.add(group);

  const radius = 0.15;
  const ball = new THREE.SphereGeometry(radius, 40, 24);
  if (side < 0) ball.rotateY(Math.PI);
  mesh(ball, materials.eye, group, 'Eyeball');

  const cols = 32;
  const rows = 6;
  const lids = [1, -1].map((upper) => {
    const buf = new Buffers();
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j <= cols; j++) {
        // A dark margin at the eye, then hide the colour of the face.
        const colour = i === 0
          ? PALETTE.ink
          : PALETTE.back.clone().lerp(PALETTE.ink, 0.65 * (1 - smoothstep(i / rows, 0.1, 0.55)));
        buf.vertex(new THREE.Vector3(), (j / cols) * 2, i / rows, colour);
      }
    }
    buf.grid(0, rows, cols, upper < 0 !== side < 0);
    const geometry = buf.geometry();
    mesh(geometry, materials.down, group, upper > 0 ? 'Upper lid' : 'Lower lid');

    return (blink) => {
      const position = geometry.attributes.position;
      for (let i = 0; i <= rows; i++) {
        for (let j = 0; j <= cols; j++) {
          const lambda = lerp(-1.55, 1.55, j / cols);
          const almond = Math.max(0, 1 - (lambda / 1.18) ** 2) ** 0.75;
          const margin = lerp(upper > 0 ? 0.56 : -0.44, -0.14, blink) * almond;
          // Rows run from the eyeball, over the rim, into the socket.
          const t = Math.max(0, (i - 1) / (rows - 1));
          const mu = i === 0 ? margin : lerp(margin + upper * 0.03, upper * 1.42, t);
          const r = radius * (i === 0 ? 0.985 : lerp(1.14, 0.93, t * t));
          position.setXYZ(i * (cols + 1) + j,
            r * Math.cos(mu) * Math.sin(lambda), r * Math.sin(mu), side * r * Math.cos(mu) * Math.cos(lambda));
        }
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
    };
  });

  let closed = -1;
  return {
    setBlink(blink) {
      if (blink === closed) return;
      closed = blink;
      for (const lid of lids) lid(blink);
    },
  };
}

// Builds the head in drawing coordinates.
export function buildHead(materials, rand) {
  const face = new THREE.Group();
  mesh(skull(), materials.down, face, 'Skull');
  mesh(feathers(rand), materials.feather, face, 'Head feathers');
  mesh(plumage(rand), materials.feather, face, 'Crest and ruff');
  mesh(antlers(), materials.antler, face, 'Antlers');
  mesh(teeth(), materials.horn, face, 'Teeth');

  for (const side of [1, -1]) {
    const lip = new THREE.CatmullRomCurve3(
      [100, 107, 114, 122, 130, 139, 149, 160, 171, 182, 192, 201].map((px) => headSide(px, mouthAt(px), side, 0.004)));
    mesh(new THREE.TubeGeometry(lip, 48, 0.01, 8), materials.ink, face, 'Mouth');
    const nostril = mesh(new THREE.SphereGeometry(1, 16, 10), materials.ink, face, 'Nostril');
    const at = headSide(115, 498, side);
    const normal = headSide(122, 498, side).sub(headSide(108, 498, side))
      .cross(headSide(115, 492, side).sub(headSide(115, 504, side))).normalize();
    if (normal.z * side < 0) normal.negate();
    nostril.position.copy(at).addScaledVector(normal, 0.011);
    nostril.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    nostril.rotateZ(side * 0.5);
    nostril.scale.set(0.036, 0.018, 0.011);
  }

  const eyes = [1, -1].map((side) => eye(side, materials, face));
  for (const each of eyes) each.setBlink(0);
  return { face, eyes };
}
