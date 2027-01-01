// The head: a sculpted skull with scales, lidded eyes, teeth, horns and crest.
import * as THREE from 'three';
import { Buffers, PALETTE, PX, addScale, mesh, spike, toX, toY } from './geometry.js';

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

function scales(rand) {
  const buf = new Buffers();
  let row = 0;
  const steps = 72;
  const step = (Math.PI * 2) / steps;
  for (let px = 100; px < 250; row++) {
    // Tiny on the muzzle, larger towards the back of the skull.
    const width = lerp(0.058, 0.125, smoothstep(px, 112, 205));
    const ring = Array.from({ length: steps + 1 }, (_, i) => headPoint(px + width * 55, i * step));
    const reach = [0];
    for (let i = 1; i <= steps; i++) reach.push(reach[i - 1] + ring[i].distanceTo(ring[i - 1]));
    const count = Math.max(5, Math.round(reach[steps] / (width * 0.8)));
    for (let j = 0; j < count; j++) {
      const along = (((j + (row % 2) * 0.5 + (rand() - 0.5) * 0.24) / count) % 1 + 1) % 1 * reach[steps];
      let k = 1;
      while (k < steps && reach[k] < along) k++;
      const perRadian = (reach[k] - reach[k - 1]) / step;
      const phi = (k - 1) * step + (along - reach[k - 1]) / (perRadian || 1);
      // Bigger plates along the top of the muzzle and over the brow.
      const plate = Math.sin(phi) > 0.8 && px > 118 && px < 205 ? 1.3 : 1;
      const w = width * plate * (0.85 + rand() * 0.3);
      const cx = px + w * 55;
      const centre = headPoint(cx, phi);
      const py = 838 - centre.y / PX;
      // Leave the eyes, lips and nostrils uncovered.
      const eye = Math.abs(centre.z) > 0.12 && ((cx - 175) / 32) ** 2 + ((py - 491) / 19) ** 2 < 1;
      const lip = cx < 202 && Math.abs(py - mouthAt(cx)) < 6;
      const nostril = ((cx - 113) / 9) ** 2 + ((py - 498) / 8) ** 2 < 1;
      if (eye || lip || nostril) continue;
      const r = Math.max(0.07, perRadian);
      addScale(buf, rand, (a, across, h) => headPoint(px + a * w * 108, phi - (across * w) / r, h * 0.8), {
        width: w, color: headColour(cx, py, phi).multiplyScalar(0.82 + rand() * 0.4), lift: 0.7, keel: 0.7, coarse: true,
      });
    }
    px += width * 52;
  }
  return buf.geometry();
}

// Teeth, horns, crest and spikes all go into one keratin mesh.
function keratin() {
  const buf = new Buffers();
  const at = (px, py, z) => new THREE.Vector3(toX(px), toY(py), z);
  const horn = { from: PALETTE.hornBase, to: PALETTE.hornTip };

  // The tall tuft of the crest, as drawn.
  const tuft = [
    [[186, 440], [204, 350], 11, 0], [[176, 440], [187, 367], 9, 0.08], [[167, 442], [172, 387], 9, -0.08],
    [[195, 442], [212, 388], 8, -0.1], [[160, 446], [154, 415], 6, 0.07], [[202, 447], [224, 411], 7, 0.11],
    [[181, 438], [196, 378], 7, -0.03],
  ];
  for (const [[bx, by], [tx, ty], radius, z] of tuft) {
    const base = at(bx, by, z);
    const tip = at(tx, ty, z * 1.7);
    const bend = base.clone().lerp(tip, 0.55).add(new THREE.Vector3(-0.07, 0.02, 0));
    spike(buf, { base, bend, tip, radius: radius * PX, squash: 0.45, rings: 0.05, steps: 24, ...horn });
  }

  for (const side of [1, -1]) {
    // A long ridged horn sweeping back from behind each eye.
    spike(buf, {
      base: at(210, 456, side * 0.24), bend: at(230, 414, side * 0.34), tip: at(258, 392, side * 0.44),
      radius: 0.14, squash: 0.75, rings: 0.09, steps: 48, radial: 14, ...horn,
    });
    // Cheek spikes behind the jaw.
    for (const [px, py, dx, dy, radius] of [[220, 529, 0.34, -0.12, 0.052], [231, 512, 0.37, -0.04, 0.064], [232, 493, 0.3, 0.07, 0.048]]) {
      const base = headSide(px, py, side, -0.03);
      const tip = base.clone().add(new THREE.Vector3(dx, dy, side * 0.11));
      const bend = base.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, -0.03, side * 0.05));
      spike(buf, { base, bend, tip, radius, squash: 0.6, rings: 0.05, ...horn });
    }
    // Small points along the brow.
    for (const [px, py] of [[164, 464], [182, 461], [199, 466]]) {
      const base = headSide(px, py, side, -0.01);
      const tip = base.clone().add(new THREE.Vector3(0.14, 0.085, side * 0.05));
      const bend = base.clone().add(new THREE.Vector3(0.03, 0.06, side * 0.03));
      spike(buf, { base, bend, tip, radius: 0.034, squash: 0.7, ...horn });
    }
    // Teeth showing over the lips: [px, length, radius]; the first is the fang.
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
    mesh(geometry, materials.skin, group, upper > 0 ? 'Upper lid' : 'Lower lid');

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
  mesh(skull(), materials.skin, face, 'Skull');
  mesh(scales(rand), materials.scale, face, 'Head scales');
  mesh(keratin(), materials.horn, face, 'Horns and teeth');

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
