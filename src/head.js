// The head: a sculpted, feathered skull with big lidded eyes, antlers and ears.
import * as THREE from 'three';
import { Buffers, PALETTE, PX, Tube, addFeather, mesh, spike, toX, toY } from './geometry.js';
import { EYE_BOX } from './textures.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

// [px, top py, bottom py, half-width px] from nose tip to back of the skull.
const HEAD = [
  [95, 519, 519, 0], [97, 507, 530, 10], [102, 490, 540, 16], [111, 473, 545, 22], [123, 458, 546, 27],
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
  // A full, round skull behind a small muzzle.
  const full = lerp(1.12, 1.22, smoothstep(px, 150, 200));
  return { top: lerp(a[1], b[1], t), bottom: lerp(a[2], b[2], t), half: lerp(a[3], b[3], t) * full };
}

// A short mouth line that curls up into a smile. It turns up while still on the
// muzzle, so the smile also shows from the front.
const MOUTH = [[101, 538], [105, 537], [111, 535.3], [122, 532.4], [131, 529], [139, 524], [146, 519]];
const SMILE_END = MOUTH.at(-1)[0];
// Below this line the head is as pale as the throat.
const JAW = [[95, 531], [115, 540], [140, 533], [175, 527], [215, 528], [260, 535]];

// Height of a line of [px, py] points at px.
function heightAt(line, px) {
  let i = 1;
  while (i < line.length - 1 && line[i][0] < px) i++;
  const [x0, y0] = line[i - 1];
  const [x1, y1] = line[i];
  return lerp(y0, y1, clamp((px - x0) / (x1 - x0), 0, 1));
}

const mouthAt = (px) => heightAt(MOUTH, px);

// The smooth, pale tip of the muzzle, as in the drawing: 1 on it, 0 behind it.
const snoutAt = (px, py) => {
  const edge = py < 500 ? 116 - (500 - py) * 0.8 : 116 + 13 * smoothstep(py, 500, 530) - 11 * smoothstep(py, 532, 552);
  return 1 - smoothstep(px - edge, -8, 5);
};

// The eye, traced from the drawing: a big almond rising from its inner corner.
const traced = (points) => new THREE.SplineCurve(points.map(([px, py]) => new THREE.Vector2(px, py)));
const EYE_TOP = traced([[148, 506], [153, 495], [162, 486], [173, 479.5], [187, 475.5], [201, 473]]);
const EYE_BOTTOM = traced([[148, 506], [157, 511], [170, 513], [182, 511], [192, 504], [199, 491], [201, 473]]);

// The patch of the drawing left free of feathers: the eye and its lids. At the outer
// end it stops short, so the first feathers behind the eye tuck in under the lids.
const EYE_PATCH = [[EYE_TOP, -6], [EYE_BOTTOM, 4]].flatMap(([curve, margin], lower) => {
  const points = Array.from({ length: 21 }, (_, i) => {
    const outer = smoothstep(i / 20, 0.5, 1);
    const p = curve.getPointAt(i / 20);
    return new THREE.Vector2(p.x - 6 * outer, p.y + margin * (1 - outer));
  });
  return lower ? points.reverse() : points;
});

// Whether a point of the drawing is inside that patch.
const onEye = (px, py) => EYE_PATCH.reduce((inside, a, i) => {
  const b = EYE_PATCH.at(i - 1);
  const crosses = (a.y > py) !== (b.y > py) && px < a.x + ((py - a.y) / (b.y - a.y)) * (b.x - a.x);
  return crosses ? !inside : inside;
}, false);

const gauss = (x, y = 0) => Math.exp(-x * x - y * y);
const squarish = (v) => Math.sign(v) * Math.abs(v) ** (2 / 2.4);

// Rounds the brow, cheek and nostrils; sinks the mouth line.
function sculpt(px, py, phi) {
  const top = Math.max(0, Math.sin(phi));
  const d = 0.035 * gauss((px - 180) / 30, (py - 463) / 10) // a soft brow
    + 0.065 * gauss((px - 196) / 30, (py - 527) / 20) // chubby cheek
    + 0.028 * gauss((px - 112) / 9, (py - 517) / 7) // nostril
    + 0.065 * gauss((px - 207) / 22, (py - 493) / 30) // turns the eyes a little to the front
    - 0.015 * gauss((px - 213) / 18, (py - 463) / 14) // temple
    + 0.022 * gauss(Math.cos(phi) / 0.35) * top * smoothstep(px, 104, 126) * (1 - smoothstep(px, 148, 176));
  // The groove of the mouth under a full upper lip.
  const m = py - mouthAt(px);
  return d + (1 - smoothstep(px, SMILE_END - 5, SMILE_END + 4)) * (0.014 * gauss((m + 7) / 5) - 0.022 * gauss(m / 3));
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

// The angle around the head that is level with a height of the drawing.
function sideAngle(px, py) {
  const { top, bottom } = headAt(px);
  const u = clamp((toY(py) - (toY(top) + toY(bottom)) / 2) / ((toY(top) - toY(bottom)) / 2), -0.99, 0.99);
  return Math.asin(Math.sign(u) * Math.abs(u) ** 1.2);
}

// The point at a height of the drawing on the near (side = 1) or far surface.
function headSide(px, py, side, lift = 0) {
  const angle = sideAngle(px, py);
  return headPoint(px, side > 0 ? angle : Math.PI - angle, lift);
}

function headColour(px, py, phi) {
  const colour = PALETTE.back.clone().lerp(PALETTE.flank, 1 - smoothstep(Math.sin(phi), 0.1, 0.8));
  colour.lerp(PALETTE.flank, (1 - smoothstep(px, 135, 185)) * 0.75);
  colour.lerp(PALETTE.under, smoothstep(py - heightAt(JAW, px), 1, 10) * 0.8);
  colour.lerp(PALETTE.snout, snoutAt(px, py) * 0.94);
  const lips = 1 - smoothstep(px, SMILE_END - 4, SMILE_END + 2);
  colour.lerp(PALETTE.ink, gauss((py - mouthAt(px)) / 2.5) * 0.6 * lips);
  return colour.lerp(PALETTE.ink, gauss((px - 175) / 30, (py - 494) / 19) * 0.3);
}

function skull() {
  const buf = new Buffers();
  const radial = 72;
  for (const [px] of headTable) {
    const { top, bottom, half } = headAt(px);
    const girth = ((bottom - top) / 2 + half) * PX * 0.5;
    for (let j = 0; j <= radial; j++) {
      const phi = (j / radial) * Math.PI * 2;
      const level = 838 - headPoint(px, phi).y / PX;
      const p = headPoint(px, phi, -0.012 * snoutAt(px, level) * smoothstep(px, 96, 106));
      buf.vertex(p, (j / radial) * 5, (p.x + girth) * 1.6, headColour(px, level, phi));
    }
  }
  buf.grid(0, headTable.length - 1, radial, true);
  return buf.geometry();
}

// Bare, smooth skin on the tip of the muzzle. It sinks into the skull at its back edge.
function muzzle() {
  const buf = new Buffers();
  const radial = 72;
  const rows = headTable.filter(([px]) => px <= 142);
  for (const [px] of rows) {
    for (let j = 0; j <= radial; j++) {
      const phi = (j / radial) * Math.PI * 2;
      const level = 838 - headPoint(px, phi).y / PX;
      // The first ring is the very tip of the nose, a single point.
      const p = headPoint(px, phi, px > 95.01 ? lerp(-0.024, 0.006, snoutAt(px, level)) : 0);
      buf.vertex(p, px / 142, j / radial, headColour(px, level, phi));
    }
  }
  buf.grid(0, rows.length - 1, radial, true);
  return buf.geometry();
}

// The middle of the back half of the skull.
const HUB = new THREE.Vector3(toX(205), toY(493), 0);

// Where a ray from HUB in direction u leaves the skull.
function onSkull(u) {
  let inner = 0;
  let outer = 2;
  for (let i = 0; i < 24; i++) {
    const mid = (inner + outer) / 2;
    const px = (HUB.x + u.x * mid) / PX + 370;
    const { top, bottom, half } = headAt(px);
    const y = HUB.y + u.y * mid - (toY(top) + toY(bottom)) / 2;
    const inside = px < 259 && Math.abs(y / ((toY(top) - toY(bottom)) / 2)) ** 2.4 + Math.abs((u.z * mid) / (half * PX)) ** 2.4 < 1;
    if (inside) inner = mid;
    else outer = mid;
  }
  const px = (HUB.x + u.x * inner) / PX + 370;
  const { top, bottom, half } = headAt(px);
  const unit = (v) => Math.sign(v) * Math.min(1, Math.abs(v)) ** 1.2;
  const sin = unit((HUB.y + u.y * inner - (toY(top) + toY(bottom)) / 2) / ((toY(top) - toY(bottom)) / 2));
  return { px, phi: Math.atan2(sin, unit((u.z * inner) / (half * PX || 1))) };
}

// A feather towards the back of the head. It bends from running backwards to
// running down into the neck, so the feathers never meet in a point behind.
function swept(root, rootPx, length, width) {
  const out = root.clone().sub(HUB);
  const reach = out.length();
  out.normalize();
  const k = smoothstep(rootPx, 190, 238);
  const way = new THREE.Vector3(1 - 0.9 * k, -1.2 * k, 0);
  way.addScaledVector(out, -way.dot(out)).normalize();
  const side = new THREE.Vector3().crossVectors(way, out);
  return (a, across, h) => {
    const angle = (a * length) / reach;
    const u = out.clone().multiplyScalar(Math.cos(angle)).addScaledVector(way, Math.sin(angle))
      .addScaledVector(side, (across * width) / reach).normalize();
    const { px, phi } = onSkull(u);
    return headPoint(px, phi).addScaledVector(u, h * 0.8);
  };
}

function feathers(rand) {
  const buf = new Buffers();
  const steps = 72;
  const step = (Math.PI * 2) / steps;
  // Eyes, lips and the tip of the muzzle stay bare.
  const bare = (px, phi) => {
    const p = headPoint(px, phi);
    const py = 838 - p.y / PX;
    return (Math.abs(p.z) > 0.12 && onEye(px, py))
      || (px < SMILE_END + 3 && Math.abs(py - mouthAt(px)) < 5)
      || snoutAt(px, py) > 0.7;
  };
  for (let px = 101, row = 0; px < 256; row++) {
    // Fine, narrow feathers on the muzzle, fuller ones towards the back of the skull.
    const width = lerp(0.062, 0.112, smoothstep(px, 112, 215));
    // Measured short of the closed end, where a ring has no length to share out.
    const ring = Array.from({ length: steps + 1 }, (_, i) => headPoint(Math.min(px + width * 100, 250), i * step));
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
      // Next to the muzzle the roots are not shaded, so there is no dark rim.
      const near = snoutAt(from - 10, 838 - headPoint(from, phi).y / PX);
      const place = from > 186
        ? swept(headPoint(from, phi), from, length * PX, w)
        : (a, across, h) => headPoint(from + a * length, phi - (across * w) / r, h * 0.8);
      const middle = place(0.5, 0, 0);
      const color = headColour(middle.x / PX + 370, 838 - middle.y / PX, phi).multiplyScalar(0.88 + rand() * 0.26);
      addFeather(buf, rand, place, {
        width: w, color, tipColor: color.clone().lerp(PALETTE.glint, 0.28), lift: 0.75, root: lerp(0.4, 1, near),
      });
    }
    px += width * 70;
  }
  // Low on the closed end the rings are too small to cover, so these are placed by
  // direction, in staggered rows that overlap each other like the rest.
  for (let row = 0; row < 7; row++) {
    const rise = 0.6 - row * 0.18;
    const count = 10 + (row % 2);
    for (let j = 0; j < count; j++) {
      const turn = (j / (count - 1) - 0.5) * 1.7 + (rand() - 0.5) * 0.08;
      const { px, phi } = onSkull(new THREE.Vector3(Math.cos(turn) * Math.cos(rise), Math.sin(rise), Math.sin(turn) * Math.cos(rise)));
      const root = headPoint(px, phi);
      const w = 0.105 * (0.85 + rand() * 0.3);
      const color = headColour(px, 838 - root.y / PX, phi).multiplyScalar(0.88 + rand() * 0.26);
      addFeather(buf, rand, swept(root, px, w * 3, w), {
        width: w, color, tipColor: color.clone().lerp(PALETTE.glint, 0.28), lift: 0.75,
      });
    }
  }
  return buf.geometry();
}

// Small deer antlers, as tall and narrow as the ones in the drawing.
// [px, py, z] in the drawing's pixels; z is mirrored for the far side.
const BEAM = [[193, 446, 0.17], [188, 420, 0.19], [189, 398, 0.23], [196, 377, 0.27], [203, 358, 0.3]];
// [how far along the beam, bend, point, radius]
const TINES = [
  [0.34, [176, 412, 0.23], [172, 390, 0.27], 0.037],
  [0.56, [183, 388, 0.27], [185, 369, 0.32], 0.033],
  [0.7, [205, 386, 0.3], [210, 370, 0.35], 0.028],
];

function antlers() {
  const buf = new Buffers();
  const bone = (t) => PALETTE.antlerBase.clone().lerp(PALETTE.antlerTip, smoothstep(t, 0.3, 1));
  for (const side of [1, -1]) {
    const at = ([px, py, z]) => new THREE.Vector3(toX(px), toY(py), side * z);
    const curve = new THREE.CatmullRomCurve3(BEAM.map(at), false, 'centripetal');
    const beam = new Tube(curve, (t) => lerp(0.064, 0.018, t), { steps: 48 });
    // A knobbly burr where it leaves the skull.
    beam.swell = (s, phi) => Math.exp(-(((s - 0.2) / 0.025) ** 2)) * (0.024 + 0.01 * Math.sin(phi * 11));
    buf.append(beam.geometry({ radial: 12, step: 0.022, color: (s) => bone(clamp(s / beam.length, 0, 1)) }));
    for (const [t, bend, tip, radius] of TINES) {
      spike(buf, {
        base: curve.getPointAt(t), bend: at(bend), tip: at(tip), radius,
        from: bone(t), to: PALETTE.antlerTip, radial: 10, steps: 12,
      });
    }
  }
  return buf.geometry();
}

// A glossy eye lying on the side of the head, with skin lids that close when it blinks.
function eye(side, materials, parent) {
  const group = new THREE.Group();
  group.name = side > 0 ? 'Eye near' : 'Eye far';
  parent.add(group);

  // Columns run from the inner corner to the outer one.
  const cols = 40;
  const columns = Array.from({ length: cols + 1 }, (_, j) => {
    const t = lerp(0.006, 0.994, j / cols);
    return {
      t,
      top: EYE_TOP.getPointAt(t), topWay: EYE_TOP.getTangentAt(t),
      bottom: EYE_BOTTOM.getPointAt(t), bottomWay: EYE_BOTTOM.getTangentAt(t),
    };
  });
  // How far the eyeball stands proud of the head; `up` runs from the lower edge to the upper.
  const dome = (t, up) => 0.008 + 0.07 * (4 * t * (1 - t)) ** 0.45 * (4 * up * (1 - up)) ** 0.5;

  const rows = 14;
  const ball = new Buffers();
  const white = new THREE.Color(1, 1, 1);
  for (let i = 0; i <= rows; i++) {
    for (const { t, top, bottom } of columns) {
      const q = bottom.clone().lerp(top, i / rows);
      ball.vertex(headSide(q.x, q.y, side, dome(t, i / rows)),
        (q.x - EYE_BOX.x) / EYE_BOX.width, 1 - (q.y - EYE_BOX.y) / EYE_BOX.height, white);
    }
  }
  ball.grid(0, rows, cols, side < 0);
  mesh(ball.geometry(), materials.eye, group, 'Eyeball');

  // Each lid has rows on the face, as [px beyond the edge of the eye, lift, colour],
  // then rows that cover the eye from its edge to the margin. The margin is the
  // fraction of the way across the eye, open and shut.
  const skin = PALETTE.back.clone().lerp(PALETTE.flank, 0.5);
  const lids = [
    {
      name: 'Upper lid', upper: true, margin: [0.08, 0.86],
      face: [[7.5, -0.004, null], [5.4, 0.026, null], [4.4, 0.034, PALETTE.lid], [3, 0.036, PALETTE.lid], [2, 0.03, PALETTE.ink]],
    },
    {
      name: 'Lower lid', upper: false, margin: [0.04, 0.32],
      face: [[5, -0.004, null], [2.5, 0.022, null], [1.2, 0.022, PALETTE.ink]],
    },
  ].map(({ name, upper, margin, face }) => {
    // [how far towards the margin, extra lift, colour]. Rows crowd towards the edge, where
    // the eyeball curves most, and the last one turns in to meet it.
    const lift = upper ? 0.018 : 0.013;
    const cover = [0, 0.04, 0.1, 0.18, 0.28, 0.4, 0.54, 0.68, 0.82, 0.9, 1]
      .map((part) => [part, lift, part && part < 0.9 ? skin : PALETTE.ink]);
    cover.push([1, -0.004, PALETTE.ink]);
    const shade = new THREE.Color();
    const count = face.length + cover.length;
    const buf = new Buffers();
    face.concat(cover).forEach(([out, , colour], i) => {
      columns.forEach(({ top, bottom }, j) => {
        const q = upper ? top : bottom;
        const own = colour ?? headColour(q.x, q.y + (upper ? -out : out), sideAngle(q.x, q.y));
        buf.vertex(new THREE.Vector3(), (j / cols) * 2, i / count, own);
      });
    });
    buf.grid(0, count - 1, cols, upper !== side < 0);
    const geometry = buf.geometry();
    mesh(geometry, materials.down, group, name);

    return (blink) => {
      const position = geometry.attributes.position;
      const reach = lerp(margin[0], margin[1], blink);
      const set = (i, j, q, lift) => {
        const p = headSide(q.x, q.y, side, lift);
        position.setXYZ(i * (cols + 1) + j, p.x, p.y, p.z);
      };
      columns.forEach((column, j) => {
        const { t } = column;
        const edge = upper ? column.top : column.bottom;
        const far = upper ? column.bottom : column.top;
        const way = upper ? column.topWay : column.bottomWay;
        const away = upper ? new THREE.Vector2(way.y, -way.x) : new THREE.Vector2(-way.y, way.x);
        const taper = 0.3 + 0.7 * Math.sin(Math.PI * t) ** 0.5;
        face.forEach(([out, lift], i) => set(i, j, edge.clone().addScaledVector(away, out * taper), lift));
        cover.forEach(([part, lift], k) => {
          const across = reach * part;
          set(face.length + k, j, edge.clone().lerp(far, across), dome(t, upper ? 1 - across : across) + lift);
        });
      });
      // While open, the lid is all dark rim.
      const colour = geometry.attributes.color;
      shade.copy(PALETTE.ink).lerp(skin, smoothstep(blink, 0.02, 0.35));
      cover.forEach(([, , own], k) => {
        if (own !== skin) return;
        for (let j = 0; j <= cols; j++) colour.setXYZ((face.length + k) * (cols + 1) + j, shade.r, shade.g, shade.b);
      });
      colour.needsUpdate = position.needsUpdate = true;
      geometry.computeVertexNormals();
    };
  });

  // The outer corner flicks up, as it was pencilled.
  const flick = new Buffers();
  spike(flick, {
    base: headSide(198, 475.5, side, 0.028), bend: headSide(205, 470, side, 0.034), tip: headSide(212, 466, side, 0.012),
    radius: 0.014, from: PALETTE.ink, to: PALETTE.ink, radial: 6, steps: 10,
  });
  mesh(flick.geometry(), materials.ink, group, 'Eyeliner');

  let closed = -1;
  return {
    setBlink(blink) {
      if (blink === closed) return;
      closed = blink;
      for (const lid of lids) lid(blink);
    },
  };
}

// Soft pointed ears behind the antlers, like the ones in the drawing.
function ears(rand) {
  const shell = new Buffers();
  const fluff = new Buffers();
  const outer = PALETTE.back.clone().lerp(PALETTE.flank, 0.6);
  for (const side of [1, -1]) {
    const at = (px, py, z) => new THREE.Vector3(toX(px), toY(py), side * z);
    const curve = new THREE.QuadraticBezierCurve3(at(213, 462, 0.4), at(234, 428, 0.64), at(256, 398, 0.76));
    const facing = new THREE.Vector3(-0.8, 0.15, side * 0.6).normalize();
    const widthAt = (u) => 0.13 * Math.sin(Math.PI * (0.22 + 0.78 * clamp(u, 0, 1))) ** 0.8;
    // u runs from the root to the point, v across; face is 1 inside the ear and -1 behind it.
    const point = (u, v, face, lift = 0) => {
      const c = curve.getPoint(clamp(u, 0, 1));
      const T = curve.getTangent(clamp(u, 0, 1));
      const across = new THREE.Vector3().crossVectors(facing, T).normalize();
      const front = new THREE.Vector3().crossVectors(T, across);
      const width = widthAt(u);
      const depth = 0.7 * width * (v * v - 0.5) + face * (face > 0 ? 0.012 : 0.05) * (1 - 0.7 * u);
      return c.addScaledVector(across, v * width).addScaledVector(front, depth + face * lift);
    };
    const rows = 20;
    const round = 24;
    const first = shell.count;
    for (let i = 0; i <= rows; i++) {
      const u = i / rows;
      for (let j = 0; j <= round; j++) {
        const angle = (j / round) * Math.PI * 2;
        const face = Math.sin(angle);
        const inside = smoothstep(face, 0.6, 0.93) * smoothstep(u, 0.08, 0.5) * (1 - smoothstep(u, 0.62, 0.9));
        shell.vertex(point(u, Math.cos(angle), face), j / round, u, outer.clone().lerp(PALETTE.lid, inside));
      }
    }
    shell.grid(first, rows, round);
    // Small feathers down the back.
    for (let u = 0, row = 0; u < 0.84; u += 0.12, row++) {
      for (let k = -2; k <= 2; k++) {
        const v = (k + (row % 2) * 0.5) / 2.3;
        if (Math.abs(v) > 0.95) continue;
        const w = 0.06 * (0.85 + rand() * 0.3);
        const color = outer.clone().multiplyScalar(0.85 + rand() * 0.35);
        addFeather(fluff, rand, (a, across, h) => point(u + a * 0.24, v + (across * w) / (widthAt(u) || 1), -1, h), {
          width: w, color, tipColor: color.clone().lerp(PALETTE.glint, 0.2), lift: 0.5,
        });
      }
    }
  }
  return { shell: shell.geometry(), fluff: fluff.geometry() };
}

// Builds the head in drawing coordinates.
export function buildHead(materials, rand) {
  const face = new THREE.Group();
  mesh(skull(), materials.down, face, 'Skull');
  mesh(muzzle(), materials.skin, face, 'Muzzle');
  mesh(feathers(rand), materials.feather, face, 'Head feathers');
  mesh(antlers(), materials.antler, face, 'Antlers');
  const { shell, fluff } = ears(rand);
  mesh(shell, materials.skin, face, 'Ears');
  mesh(fluff, materials.feather, face, 'Ear feathers');

  // One line from corner to corner, round the front of the muzzle.
  const corner = (side) => [102.5, 105, 108, 111, 116, 122, 127, 131, 135, 139, 142.5, SMILE_END]
    .map((px) => headSide(px, mouthAt(px), side, 0.007));
  const smile = new THREE.CatmullRomCurve3(
    [...corner(-1).reverse(), headPoint(MOUTH[0][0], -Math.PI / 2, 0.008), ...corner(1)], false, 'centripetal');
  mesh(new THREE.TubeGeometry(smile, 120, 0.009, 8), materials.ink, face, 'Mouth');

  for (const side of [1, -1]) {
    const nostril = mesh(new THREE.SphereGeometry(1, 16, 10), materials.ink, face, 'Nostril');
    const at = headSide(107, 516, side, 0.006);
    const normal = headSide(112, 516, side).sub(headSide(102, 516, side))
      .cross(headSide(107, 512, side).sub(headSide(107, 520, side))).normalize();
    if (normal.z * side < 0) normal.negate();
    nostril.position.copy(at).addScaledVector(normal, 0.004);
    nostril.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    nostril.rotateZ(side * 0.6);
    nostril.scale.set(0.027, 0.012, 0.009);
  }

  const eyes = [1, -1].map((side) => eye(side, materials, face));
  for (const each of eyes) each.setBlink(0);
  return { face, eyes };
}
