// Wings: an arm, four fingers and a scalloped, veined membrane, feathered on both
// faces. They are built flat over the drawn wing, then bent into 3D as they move.
import * as THREE from 'three';
import { Buffers, PALETTE, PX, Tube, addFeather, featherTube, mesh, repairNormals, spike, toX, toY } from './geometry.js';
import { fractal, random, surface } from './textures.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

const ROOT_Y = toY(572); // hinge line along the back
const WING_TILT = 0.42; // radians the wings lean outwards at rest
const WING_SPAN = toY(338) - ROOT_Y;
const BOX = [272, 322, 624, 600]; // drawing pixels covered by the wing texture

// Maps a point of the flat wing (X, Y, thickness) onto a flapping wing.
function wingPoint(X, Y, depth, side, pose, out, offset) {
  const h = Y - ROOT_Y;
  out[offset] = X;
  if (h <= 0) {
    out[offset + 1] = Y;
    out[offset + 2] = side * (0.27 + depth);
    return;
  }
  const d = Math.min(1, h / WING_SPAN);
  const angle = pose.angle + pose.flap * (0.55 + 0.65 * d) * Math.sin(pose.phase - 1.1 * d);
  // Stretching by 1/cos(tilt) makes the side view match the drawing.
  const reach = h / Math.cos(WING_TILT);
  const bow = 0.09 * Math.sin(Math.PI * clamp((X - toX(285)) / 3.2, 0, 1)) * d + depth;
  out[offset + 1] = ROOT_Y + reach * Math.cos(angle) - bow * Math.sin(angle);
  out[offset + 2] = side * (0.27 + reach * Math.sin(angle) + bow * Math.cos(angle));
}

// Drawing-pixel skeleton, traced over the strokes of the drawn wing.
const WRIST = [308, 397];
const ARM = [[292, 568], [314, 512], [328, 457], [320, 424], WRIST];
const FINGERS = [
  [WRIST, [350, 371], [428, 347], [514, 336], [573, 359], [610, 396]],
  [WRIST, [372, 392], [452, 396], [532, 408], [592, 436]],
  [WRIST, [357, 418], [424, 439], [492, 470], [550, 508]],
  [WRIST, [340, 437], [388, 479], [440, 527], [486, 568]],
];
// Membrane panels between neighbouring bones: [upper, lower, how deep the hem dips].
const PANELS = [
  [FINGERS[0], FINGERS[1], 20],
  [FINGERS[1], FINGERS[2], 20],
  [FINGERS[2], FINGERS[3], 19],
  [FINGERS[3], [...ARM].reverse(), 12],
];

const curve2 = (points) => new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(x, y)));
const uvAt = (p) => [(p.x - BOX[0]) / (BOX[2] - BOX[0]), 1 - (p.y - BOX[1]) / (BOX[3] - BOX[1])];

// Point u of the way from bone a to bone b, v of the way out from the wrist.
function panelSampler([a, b, sag]) {
  const upper = curve2(a);
  const lower = curve2(b);
  const tipA = upper.getPoint(1);
  const tipB = lower.getPoint(1);
  const middle = tipA.clone().add(tipB).multiplyScalar(0.5);
  const pull = new THREE.Vector2(...WRIST).sub(middle).setLength(sag * 2);
  const hem = new THREE.QuadraticBezierCurve(tipA, middle.clone().add(pull), tipB);
  return (u, v) => {
    const p = upper.getPoint(v).lerp(lower.getPoint(v), u);
    const offset = hem.getPoint(u).sub(tipA.clone().lerp(tipB, u));
    return p.addScaledVector(offset, v ** 3);
  };
}

// The skin billows between the bones and creases towards the wrist.
const billow = (u, v) => 0.11 * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v * 0.92))
  + 0.014 * Math.sin(u * Math.PI * 7) * v;

function membrane() {
  const buf = new Buffers();
  const ragged = fractal(31, 32, 3);
  const cols = 24;
  const rows = 32;
  const white = new THREE.Color(1, 1, 1);
  const wrist = new THREE.Vector2(...WRIST);
  PANELS.forEach((panel, k) => {
    const sample = panelSampler(panel);
    const first = buf.count;
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j <= cols; j++) {
        const u = j / cols;
        const v = i / rows;
        const p = sample(u, v);
        const [s, t] = uvAt(p);
        // Nicks along the hem, like the ragged pencil edge.
        const free = k < 3 ? 1 : 0; // the last panel's hem is joined to the body
        const nick = free * smoothstep(v, 0.86, 1) * (ragged(u * 0.8 + k * 0.25, 0.5) - 0.5) * Math.sin(Math.PI * u);
        p.lerp(wrist, nick * 0.16);
        buf.vertex(new THREE.Vector3(toX(p.x), toY(p.y), billow(u, v)), s, t, white);
      }
    }
    buf.grid(first, rows, cols);
  });
  return buf;
}

// Rows of feathers over both faces: short coverts by the bones, and longer flight
// feathers whose points make a ragged hem.
function wingFeathers() {
  const buf = new Buffers();
  const rand = random(51);
  const shade = (v) => PALETTE.back.clone().lerp(PALETTE.flank, smoothstep(v, 0.1, 0.75)).multiplyScalar(0.8 + rand() * 0.45);
  for (const face of [1, -1]) {
    // path(a) is the shaft in drawing pixels, depth(a) how far out of the wing it lies.
    const lay = (path, depth, width, color) => {
      addFeather(buf, rand, (a, across, h) => {
        const p = path(a);
        const t = path(Math.min(1, a + 0.05)).sub(path(Math.max(0, a - 0.05))).normalize();
        return new THREE.Vector3(toX(p.x - t.y * across * width), toY(p.y + t.x * across * width), depth(a) + face * h);
      }, { width: width * PX, color, tipColor: color.clone().lerp(PALETTE.glint, 0.4), lift: 0.4 });
    };

    for (const panel of PANELS) {
      const sample = panelSampler(panel);
      // Past the hem a shaft carries on in a straight line.
      const at = (u, v) => {
        if (v <= 1) return sample(u, v);
        const hem = sample(u, 1);
        return hem.add(hem.clone().sub(sample(u, 0.95)).multiplyScalar((v - 1) / 0.05));
      };
      for (let v = 0.1, row = 0; v < 0.86; row++) {
        const width = lerp(16, 27, v);
        const length = width * lerp(2.4, 3.2, v);
        const speed = sample(0.5, v + 0.02).distanceTo(sample(0.5, v - 0.02)) / 0.04; // pixels per unit of v
        const count = Math.max(2, Math.round(sample(0, v).distanceTo(sample(1, v)) / (width * 0.6)));
        for (let j = 0; j < count; j++) {
          const u = clamp((j + (row % 2) * 0.5 + 0.25 + (rand() - 0.5) * 0.3) / count, 0.08, 0.92);
          const from = v + (rand() - 0.5) * 0.04;
          const span = (length * (0.85 + rand() * 0.3)) / speed;
          lay((a) => at(u, from + a * span), (a) => billow(u, Math.min(1, from + a * span)) + face * 0.018, width, shade(v));
        }
        v += (length * 0.36) / speed;
      }
      if (panel === PANELS[3]) continue; // its hem lies along the back
      // Long flight feathers on the hem, their points standing apart.
      const count = Math.max(4, Math.round(sample(0, 0.9).distanceTo(sample(1, 0.9)) / 19));
      const speed = sample(0.5, 1).distanceTo(sample(0.5, 0.9)) / 0.1;
      for (let j = 0; j <= count; j++) {
        const u = clamp((j + (rand() - 0.5) * 0.3) / count, 0.02, 0.98);
        const span = (78 + rand() * 30) / speed;
        const from = 1 - span * 0.66;
        lay((a) => at(u, from + a * span), (a) => billow(u, Math.min(1, from + a * span)) + face * 0.014, 21, shade(1));
      }
    }

    // Coverts over the arm and along the top finger, where the rows begin.
    for (const [points, thick, from, to, step, width, aim] of [
      [ARM, [0.095, 0.06], 0.05, 1, 0.062, 19, () => new THREE.Vector2(1, 0.5)],
      [FINGERS[0], [0.058, 0.012], 0.03, 0.9, 0.048, 17, (along) => along.add(new THREE.Vector2(0, 0.8))],
    ]) {
      const bone = curve2(points);
      for (let t = from; t < to; t += step) {
        const base = bone.getPoint(t);
        const way = aim(bone.getTangent(t)).normalize();
        const length = width * (2.4 + rand() * 0.7);
        const above = lerp(thick[0], thick[1], t) + 0.012;
        lay((a) => base.clone().addScaledVector(way, a * length), (a) => face * lerp(above, 0.03, a), width, shade(0.25));
      }
    }
  }

  // Small feathers wrap the bones of the leading edge, so no bare rod shows from the front.
  for (const [points, from, to, width] of [[ARM, 0.095, 0.06, 0.08], [FINGERS[0], 0.058, 0.008, 0.06]]) {
    const curve = curve2(points);
    const path = { getPoint: (t) => { const p = curve.getPoint(t); return new THREE.Vector3(toX(p.x), toY(p.y), 0); } };
    const tube = new Tube(path, (t) => lerp(from, to, t) * 1.2 + 0.008, { steps: 80 });
    featherTube(tube, rand, buf, {
      from: 0, to: tube.length - 0.15, widthAt: () => width, long: 2.8, lift: 0.4,
      colorAt: () => shade(0.35), tipAt: (color) => color.clone().lerp(PALETTE.glint, 0.3),
    });
  }
  return buf;
}

// Arm and finger bones, with swollen knuckles.
function bones() {
  const buf = new Buffers();
  const colour = PALETTE.back.clone().lerp(PALETTE.flank, 0.4);
  const bone = (points, from, to, knuckles) => {
    const curve = new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(toX(x), toY(y))));
    const rows = 48;
    const radial = 10;
    const first = buf.count;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const c = curve.getPoint(t);
      const tangent = curve.getTangent(t);
      const swell = knuckles.reduce((sum, k) => sum + Math.exp(-(((t - k) / 0.035) ** 2)), 0);
      const r = lerp(from, to, t) * (1 + 0.35 * swell);
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const p = new THREE.Vector3(c.x - tangent.y * Math.cos(a) * r, c.y + tangent.x * Math.cos(a) * r, Math.sin(a) * r);
        buf.vertex(p, t * 6, j / radial, colour);
      }
    }
    buf.grid(first, rows, radial);
  };
  bone(ARM, 0.095, 0.06, [0.5, 0.97]);
  bone(FINGERS[0], 0.058, 0.008, [0.3, 0.62]);
  // Thin enough to stay under the feathers.
  for (const finger of FINGERS.slice(1)) bone(finger, 0.022, 0.005, [0.34, 0.66]);
  return buf;
}

// A hooked thumb claw at the wrist and a small one on each finger tip.
function claws() {
  const buf = new Buffers();
  const colours = { from: PALETTE.claw, to: PALETTE.clawTip };
  const v = (x, y, z = 0) => new THREE.Vector3(x, y, z);
  const wrist = v(toX(WRIST[0]), toY(WRIST[1]));
  spike(buf, {
    base: wrist, bend: wrist.clone().add(v(-0.13, 0.16)), tip: wrist.clone().add(v(-0.27, 0.06)),
    radius: 0.05, squash: 0.7, ...colours,
  });
  for (const finger of FINGERS) {
    const curve = curve2(finger);
    const end = curve.getPoint(1);
    const along = curve.getTangent(1);
    const base = v(toX(end.x), toY(end.y));
    const out = v(along.x, -along.y);
    spike(buf, {
      base, bend: base.clone().addScaledVector(out, 0.08), tip: base.clone().addScaledVector(out, 0.1).add(v(0, -0.07)),
      radius: 0.016, radial: 8, steps: 8, ...colours,
    });
  }
  return buf;
}

// Leather with branching veins and creases, painted in drawing coordinates.
function membraneMaps() {
  const scale = 1.25; // texture pixels per drawing pixel
  const width = Math.round((BOX[2] - BOX[0]) * scale);
  const height = Math.round((BOX[3] - BOX[1]) * scale);
  const ink = document.createElement('canvas');
  ink.width = width;
  ink.height = height;
  const ctx = ink.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.scale(scale, scale);
  ctx.translate(-BOX[0], -BOX[1]);

  const rand = random(41);
  const line = (a, b, thickness, style) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };
  // Red channel: veins, wandering and forking from the bones into the skin.
  const vein = (from, angle, length, thickness) => {
    let p = from.clone();
    const steps = 7;
    for (let i = 0; i < steps; i++) {
      angle += (rand() - 0.5) * 0.7;
      const next = p.clone().add(new THREE.Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(length / steps));
      line(p, next, thickness * (1 - (i / steps) * 0.65), 'rgba(255,0,0,0.75)');
      if (rand() < 0.3 && thickness > 0.8) {
        vein(next, angle + (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 0.6), length * 0.5, thickness * 0.55);
      }
      p = next;
    }
  };
  for (const panel of PANELS) {
    const sample = panelSampler(panel);
    for (const side of [0, 1]) {
      for (let v = 0.2; v < 0.9; v += 0.13) {
        const from = sample(side, v);
        const towards = sample(side ? 0.45 : 0.55, Math.min(1, v + 0.22));
        const angle = Math.atan2(towards.y - from.y, towards.x - from.x);
        vein(from, angle + (rand() - 0.5) * 0.4, 20 + rand() * 30, 1.6 + rand());
      }
    }
    // Green channel: long creases running out from the wrist.
    for (let u = 0.14; u < 0.9; u += 0.12) {
      let previous = sample(u, 0.18);
      const jitter = rand() * 6;
      for (let v = 0.22; v <= 1.001; v += 0.04) {
        const next = sample(u + 0.02 * Math.sin(v * 17 + jitter), v);
        line(previous, next, 1.4, 'rgba(0,255,0,0.55)');
        previous = next;
      }
    }
  }
  const drawn = ctx.getImageData(0, 0, width, height).data;

  // Distance to the nearest bone, sampled coarsely: the skin is thin far from one.
  const coarse = 4;
  const bonePoints = [ARM, ...FINGERS].flatMap((bone) => curve2(bone).getPoints(48));
  const cw = Math.ceil(width / coarse) + 1;
  const ch = Math.ceil(height / coarse) + 1;
  const distance = new Float32Array(cw * ch);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const px = BOX[0] + (x * coarse) / scale;
      const py = BOX[1] + (y * coarse) / scale;
      let best = 1e9;
      for (const q of bonePoints) best = Math.min(best, (q.x - px) ** 2 + (q.y - py) ** 2);
      distance[y * cw + x] = Math.sqrt(best);
    }
  }
  const distanceAt = (x, y) => {
    const i = Math.floor(x / coarse);
    const j = Math.floor(y / coarse);
    const fx = x / coarse - i;
    const fy = y / coarse - j;
    return lerp(
      lerp(distance[j * cw + i], distance[j * cw + i + 1], fx),
      lerp(distance[(j + 1) * cw + i], distance[(j + 1) * cw + i + 1], fx), fy);
  };

  const mottle = fractal(43, 8, 5);
  const grain = fractal(44, 64, 3);
  return surface(width, height, 0.7, (x, y, rgb) => {
    const veins = drawn[(y * width + x) * 4] / 255;
    const crease = drawn[(y * width + x) * 4 + 1] / 255;
    const thin = smoothstep(distanceAt(x, y), 3, 26);
    const blot = mottle(x / width, y / width);
    const fine = grain(x / width, y / width);
    const shade = (0.72 + blot * 0.6 + (fine - 0.5) * 0.3) * (1 - 0.34 * veins) * (1 - 0.12 * crease);
    rgb[0] = lerp(0.1, 0.17, thin) * shade;
    rgb[1] = lerp(0.24, 0.37, thin) * shade;
    rgb[2] = lerp(0.12, 0.13, thin) * shade;
    return veins * 3 + crease * 1.6 + fine * 2.2 + blot * 2;
  });
}

function membraneMaterial() {
  // Matte, with shallow relief: a sharp highlight on the steep vein edges glitters like frost.
  const material = new THREE.MeshPhysicalMaterial({
    ...membraneMaps(), normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.68, specularIntensity: 0.5,
    side: THREE.DoubleSide,
  });
  // Light from behind shines green through the thin skin.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
          float behind = max(dot(-geometryNormal, directionalLights[i].direction), 0.0);
          reflectedLight.directDiffuse += behind * directionalLights[i].color * diffuseColor.rgb * vec3(0.2, 0.5, 0.12);
        }
      #endif`);
  };
  return material;
}

export function buildWings(materials, parent) {
  const parts = [
    { name: 'membrane', flat: membrane(), material: membraneMaterial() },
    { name: 'feathers', flat: wingFeathers(), material: materials.feather },
    { name: 'bones', flat: bones(), material: materials.down },
    { name: 'claws', flat: claws(), material: materials.horn },
  ];
  const wings = [];
  for (const side of [1, -1]) {
    for (const part of parts) {
      const geometry = part.flat.geometry();
      const m = mesh(geometry, part.material, parent, `Wing ${side > 0 ? 'near' : 'far'} ${part.name}`);
      m.frustumCulled = false;
      wings.push({ side, rest: Float32Array.from(part.flat.positions), geometry });
    }
  }

  let last = '';
  return (pose) => {
    // Only rebuild the shape and its shading when the wings have moved.
    const key = pose.flap > 1e-4 ? `${pose.angle},${pose.flap},${pose.phase}` : `${pose.angle}`;
    if (key === last) return;
    last = key;
    for (const wing of wings) {
      const { side, rest, geometry } = wing;
      const position = geometry.attributes.position;
      for (let i = 0; i < position.count; i++) {
        wingPoint(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], side, pose, position.array, i * 3);
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      wing.donors = repairNormals(geometry, wing.donors);
    }
  };
}
