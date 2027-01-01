// The dragon, rebuilt in 3D from measurements taken on the upright drawing.
// All [px, py, ...] numbers below are pixel positions in that drawing.
import * as THREE from 'three';
import { GAIT, PIVOT, WALK_SPEED, bodyMotion, solveLeg } from './gait.js';
import { Buffers, PALETTE, PX, Tube, mesh, scaleTube, spike, toX, toY } from './geometry.js';
import { buildHead } from './head.js';
import { createRig, unrigged } from './rig.js';
import { eyeMap, hornMaps, plateMaps, random, scaleMaps, skinMaps } from './textures.js';
import { buildWings } from './wings.js';

export { toX, toY };
const { clamp, lerp, smoothstep } = THREE.MathUtils;

// Centre line of neck, body and tail: [px, py, radius].
const SPINE = [
  [204, 503, 28], [229, 541, 37], [252, 592, 47], [300, 621, 56], [370, 627, 55],
  [440, 638, 58], [505, 651, 51], [562, 669, 45], [625, 692, 42], [674, 729, 43],
  [678, 781, 42], [646, 815, 36], [600, 838, 31], [566, 859, 28], [548, 885, 19], [539, 911, 3],
];

// Turns of hip, knee, hock and toes that fold the legs away in flight.
const FLIGHT = { front: [0.75, 0.45, 0.35, 0.2], back: [0.65, 0.15, 0.4, 0.2] };
const TAIL_RAISE = 0.72; // radians the walking tail lifts to clear the floor

function makeMaterials() {
  const physical = (params) => new THREE.MeshPhysicalMaterial({ metalness: 0, vertexColors: true, ...params });
  return {
    scale: physical({
      ...scaleMaps(), roughness: 0.46, clearcoat: 0.4, clearcoatRoughness: 0.3,
      side: THREE.DoubleSide,
    }),
    skin: physical({ ...skinMaps(), roughness: 0.6, clearcoat: 0.2, clearcoatRoughness: 0.45 }),
    plate: physical({ ...plateMaps(), roughness: 0.48, clearcoat: 0.3, clearcoatRoughness: 0.4, side: THREE.DoubleSide }),
    horn: physical({ ...hornMaps(), roughness: 0.36, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    eye: new THREE.MeshPhysicalMaterial({
      map: eyeMap(), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.02, emissive: 0x2a1500,
    }),
    ink: new THREE.MeshPhysicalMaterial({ color: 0x0c0808, roughness: 0.55 }),
  };
}

// Is this angle around the body on the underside, within `half` radians?
const below = (phi, half) => Math.cos(phi - Math.PI) > Math.cos(half);

// Wide belly plates from throat to tail, each overlapping the next.
function bellyPlates(tube, rand, end) {
  const buf = new Buffers();
  const along = [0, 0.4, 0.75, 1, 1];
  const cols = 12;
  for (let s = 0.05; s < end;) {
    const r = tube.frame(s).r;
    const length = clamp(r * 0.32, 0.065, 0.18);
    const half = lerp(0.62, 0.86, smoothstep(s, 0.6, 1.8)); // narrower on the throat
    const colour = PALETTE.belly.clone().multiplyScalar(0.82 + rand() * 0.3);
    const first = buf.count;
    along.forEach((a, i) => {
      const skirt = i === along.length - 1;
      for (let j = 0; j <= cols; j++) {
        const w = (j / cols) * 2 - 1;
        const at = s + a * length * 1.15 * (1 - 0.3 * w ** 4);
        const side = Math.abs(w) === 1;
        const lift = skirt || side ? -0.008 : 0.012 + 0.022 * a;
        const shade = skirt ? 0.55 : lerp(0.66, 1.03, smoothstep(a, 0, 0.5)) * (1 - 0.45 * w * w);
        buf.vertex(tube.point(at, Math.PI + w * half, lift), w * 0.5 + 0.5, 1 - a, colour, at, shade);
      }
    });
    buf.grid(first, along.length - 1, cols);
    s += length * 0.78;
  }
  return buf;
}

// A low crest of swept-back spines from the nape to the end of the tail.
function backSpines(tube, rand, end) {
  const buf = new Buffers();
  for (let s = 0.75; s < end;) {
    const height = lerp(0.25, 0.1, s / tube.length) * (0.85 + rand() * 0.3);
    const { N, T } = tube.frame(s);
    const base = tube.point(s, 0, -0.01);
    spike(buf, {
      base,
      bend: base.clone().addScaledVector(N, height * 0.8).addScaledVector(T, height * 0.05),
      tip: base.clone().addScaledVector(N, height * 1.2).addScaledVector(T, height * 0.75),
      radius: height * 0.52, squash: 0.28, from: PALETTE.hornBase, to: PALETTE.hornBase.clone().lerp(PALETTE.hornTip, 0.6),
      radial: 8, steps: 8, arc: s,
    });
    s += height * 0.95 + 0.04;
  }
  return buf;
}

// The last joints of the tail are horny segments, as drawn, ending in a point.
function tailTip(tube, start) {
  const buf = new Buffers();
  const segments = 5;
  const length = (tube.length - start) / segments;
  for (let k = 0; k < segments; k++) {
    const colour = PALETTE.hornBase.clone().lerp(PALETTE.hornTip, 0.1 + (0.6 * k) / (segments - 1));
    const first = buf.count;
    for (let i = 0; i <= 5; i++) {
      for (let j = 0; j <= 28; j++) {
        const s = start + (k + (i / 5) * 1.12) * length;
        const lift = [-0.008, 0.016, 0.019, 0.016, 0.01, -0.002][i] * (1 - k * 0.1);
        buf.vertex(tube.point(s, (j / 28) * Math.PI * 2, lift), i / 5, j / 7, colour, s, i === 0 ? 0.5 : 1);
      }
    }
    buf.grid(first, 5, 28);
  }
  const { C, T } = tube.frame(tube.length - 0.05);
  spike(buf, {
    base: C, bend: C.clone().addScaledVector(T, 0.1), tip: C.clone().addScaledVector(T, 0.22),
    radius: 0.055, from: PALETTE.hornTip, to: PALETTE.clawTip, arc: tube.length,
  });
  return buf;
}

export async function createDragon() {
  const rand = random(2024);
  const materials = makeMaterials();

  const root = new THREE.Group();
  root.name = 'Dragon';
  // Everything hangs from `body`, which pivots about the middle of the torso.
  const pivot = new THREE.Vector3(...PIVOT, 0);
  const body = new THREE.Group();
  body.name = 'Body';
  body.position.copy(pivot);
  root.add(body);
  const inner = new THREE.Group();
  inner.position.copy(pivot).negate();
  body.add(inner);

  // Neck, torso and tail are one continuous tube.
  const spine = Tube.traced(SPINE, { squash: 0.93, steps: 260 });
  const sAt = (px) => spine.samples.find((q) => q.p.x >= toX(px)).s;
  const shoulder = sAt(264);
  const hips = sAt(456);
  const tailStart = sAt(500);
  const tipStart = spine.length - 0.68; // where the horny tail tip begins
  const bump = (s, at, width) => Math.exp(-(((s - at) / width) ** 2));
  // Muscle over shoulders and hips, a deep chest and a slight ridge on the back.
  spine.swell = (s, phi) => {
    const flank = Math.sin(phi) ** 2;
    const under = Math.max(0, -Math.cos(phi)) ** 2;
    const ridge = Math.exp(-((Math.atan2(Math.sin(phi), Math.cos(phi)) / 0.3) ** 2));
    return flank * (0.075 * bump(s, shoulder, 0.34) + 0.08 * bump(s, hips, 0.4))
      + under * 0.06 * bump(s, shoulder + 0.1, 0.45)
      + ridge * 0.03 * bump(s, (shoulder + hips) / 2, 1.6);
  };

  // Darker saddle bands run down the back; the flanks and underside are paler.
  const hide = (s, phi) => {
    const up = Math.cos(phi);
    const colour = PALETTE.flank.clone();
    if (up > 0) colour.lerp(PALETTE.back, smoothstep(up, 0.1, 0.9));
    else colour.lerp(PALETTE.under, smoothstep(-up, 0.2, 0.8));
    const band = smoothstep(Math.sin(s * 6.5 + 0.8 * Math.sin(s * 1.9) + up * 0.8), 0.2, 0.8) * smoothstep(up, -0.2, 0.6);
    return colour.multiplyScalar(1 - 0.45 * band);
  };

  const rig = createRig(spine, inner);
  const spineSkin = spine.geometry({
    radial: 40,
    color: (s, phi) => hide(s, phi).multiplyScalar(0.7).lerp(PALETTE.hornBase, smoothstep(s, tipStart - 0.15, tipStart)),
  });
  const spineScales = scaleTube(spine, rand, new Buffers(), {
    to: tipStart - 0.14,
    widthAt: (r) => clamp(r * 0.5, 0.085, 0.23),
    skip: (s, phi) => (below(phi, lerp(0.52, 0.76, smoothstep(s, 0.6, 1.8))) && s > 0)
      || rig.legCovers(spine.point(s, phi)),
    colorAt: (s, phi) => hide(s, phi).multiplyScalar(0.82 + rand() * 0.36),
  });
  const joined = (name, buf, material) => {
    rig.conform(buf.positions);
    return { buf, mesh: rig.skin(buf.geometry(), material, inner, name) };
  };
  const tail = [
    joined('Body and tail', spineSkin, materials.skin),
    joined('Body scales', spineScales, materials.scale),
    joined('Belly plates', bellyPlates(spine, rand, tipStart), materials.plate),
    ...[
      ['Back spines', backSpines(spine, rand, tipStart - 0.05), materials.horn],
      ['Tail tip', tailTip(spine, tipStart), materials.horn],
    ].map(([name, buf, material]) => ({ buf, mesh: mesh(buf.geometry(), material, inner, name) })),
  ];
  for (const part of tail) {
    part.rest = Float32Array.from(part.buf.positions);
    part.moving = part.buf.arc.map((s, i) => (s > tailStart ? i : -1)).filter((i) => i >= 0);
    part.mesh.frustumCulled = false;
  }

  // Legs: hide and scales bend with the skeleton; toes and claws ride on bones.
  for (const leg of rig.legs) {
    const { tube, bones } = leg;
    const [, , hock, paw] = leg.joints;
    const toeHide = new Buffers();
    const toeScales = new Buffers();
    const claws = new Buffers();
    const append = (target, source) => {
      const offset = target.count;
      for (const key of ['positions', 'uvs', 'colors', 'arc']) for (const value of source[key]) target[key].push(value);
      for (const i of source.indices) target.indices.push(i + offset);
    };
    // Rigid parts: built in place, then hung from a bone at `joint`.
    const hang = (buf, material, bone, joint, name) => {
      const geometry = buf.geometry();
      geometry.translate(-joint.x, -joint.y, -joint.z);
      mesh(geometry, material, bone, `${leg.name} ${name}`);
    };

    const outer = Math.sign(leg.points[0][3]);
    const limb = (s, phi) => PALETTE.flank.clone().lerp(PALETTE.back, smoothstep(Math.sin(phi) * outer, -0.2, 0.8) * (1 - (0.5 * s) / tube.length));
    const under = tube.geometry({ radial: 20, step: 0.085, color: (s, phi) => limb(s, phi).multiplyScalar(0.7) });
    const scales = scaleTube(tube, rand, new Buffers(), {
      to: tube.length + tube.samples.at(-1).r * 0.35,
      widthAt: (r) => clamp(r * 0.58, 0.095, 0.18),
      skip: (s, phi) => rig.covered(tube.point(s, phi), leg),
      colorAt: (s, phi) => limb(s, phi).multiplyScalar(0.82 + rand() * 0.36),
      lift: 0.8,
      coarse: true,
    });
    rig.conform(under.positions, leg, 0.012); // just under the body's hide
    rig.conform(scales.positions, leg);
    rig.skin(under.geometry(), materials.skin, inner, `${leg.name} hide`, leg);
    rig.skin(scales.geometry(), materials.scale, inner, `${leg.name} scales`, leg);

    const offset = (x, y, dz) => paw.clone().add(new THREE.Vector3(x, y, dz));
    for (const k of [-1, 0, 1]) {
      const reach = k === 0 ? 1.15 : 1;
      const points = [offset(0, -0.04, k * 0.08), offset(-0.2 * reach, -0.08, k * 0.16), offset(-0.34 * reach, -0.15, k * 0.21)];
      const toe = new Tube(new THREE.CatmullRomCurve3(points), (t) => lerp(0.1, 0.055, t) * (1 + 0.14 * bump(t, 0.55, 0.14)), { steps: 16 });
      append(toeHide, toe.geometry({ radial: 10, step: 0.06, color: () => PALETTE.flank.clone().multiplyScalar(0.8) }));
      scaleTube(toe, rand, toeScales, {
        from: 0.02, to: toe.length - 0.03, widthAt: () => 0.092,
        colorAt: () => PALETTE.flank.clone().multiplyScalar(0.85 + rand() * 0.3), lift: 0.6, coarse: true,
      });
      const tip = points[2];
      spike(claws, {
        base: tip.clone(), bend: tip.clone().add(new THREE.Vector3(-0.15, 0.045, k * 0.02)),
        tip: tip.clone().add(new THREE.Vector3(-0.17, -0.105, k * 0.035)),
        radius: 0.056, squash: 0.65, from: PALETTE.claw, to: PALETTE.clawTip,
      });
    }
    hang(toeHide, materials.skin, bones[3], paw, 'toes');
    hang(toeScales, materials.scale, bones[3], paw, 'toe scales');
    hang(claws, materials.horn, bones[3], paw, 'claws');

    const dewclaw = new Buffers();
    const heel = hock.clone().add(new THREE.Vector3(leg.points[4][2] * PX * 0.8, 0, 0));
    spike(dewclaw, {
      base: heel, bend: heel.clone().add(new THREE.Vector3(0.11, -0.005, 0)),
      tip: heel.clone().add(new THREE.Vector3(0.14, -0.1, 0)),
      radius: 0.035, squash: 0.65, from: PALETTE.claw, to: PALETTE.clawTip,
    });
    hang(dewclaw, materials.horn, bones[2], hock, 'dewclaw');
  }

  // Head.
  const headPivot = new THREE.Vector3(toX(232), toY(522), 0);
  const head = new THREE.Group();
  head.name = 'Head';
  head.position.copy(headPivot);
  inner.add(head);
  const { face, eyes } = buildHead(materials, rand);
  face.position.copy(headPivot).negate();
  head.add(face);

  const poseWings = buildWings(materials, inner);

  // ------------------------------------------------------------ animation
  const weight = { life: 0, walk: 0, fly: 0 };
  const clock = { t: 0, wing: 0, gait: 0 };
  let burst = 0;
  let travelled = 0;
  let nextBlink = 2;

  function update(dt, mode) {
    const ease = 1 - Math.exp(-dt * 4.5);
    // Easing alone never arrives, so "As drawn" would keep creeping.
    const approach = (value, goal) => (Math.abs(goal - value) < 0.002 ? goal : value + (goal - value) * ease);
    weight.life = approach(weight.life, mode === 'pose' ? 0 : 1);
    weight.walk = approach(weight.walk, mode === 'walk' ? 1 : 0);
    weight.fly = approach(weight.fly, mode === 'fly' ? 1 : 0);
    const { life, walk, fly } = weight;
    const idle = life * (1 - walk) * (1 - fly);
    clock.t += dt;
    clock.wing += dt * (2.2 + walk * 3.8 + fly * 4.6 + burst * 6);
    clock.gait = (clock.gait + dt / GAIT.cycle) % 1;
    travelled += dt * WALK_SPEED;
    burst = Math.max(0, burst - dt * 0.8);
    const t = clock.t;
    const step = bodyMotion(clock.gait);

    body.position.y = pivot.y
      + fly * (1.15 + 0.17 * Math.sin(clock.wing - 2.2))
      + walk * step.rise
      + idle * 0.018 * Math.sin(t * 2.1);
    body.rotation.z = -0.09 * fly + walk * step.pitch;
    body.rotation.x = walk * step.roll;

    head.rotation.y = idle * 0.3 * Math.sin(t * 0.55);
    head.rotation.z = life * (1 - walk) * 0.045 * Math.sin(t * 1.6)
      + walk * (0.03 * Math.sin(4 * Math.PI * clock.gait + 1) - step.pitch) // the head stays level
      + fly * 0.08 - burst * 0.22;
    head.rotation.x = -walk * step.roll;

    for (const leg of rig.legs) {
      const solved = walk > 0 ? solveLeg(leg, clock.gait) : { turns: [0, 0, 0, 0], slide: [0, 0] };
      const folded = leg.front ? FLIGHT.front : FLIGHT.back;
      leg.bones.forEach((bone, j) => {
        const sway = j ? 0 : 0.07 * Math.sin(clock.wing + leg.offset * 2 * Math.PI);
        bone.rotation.z = walk * solved.turns[j] + fly * (folded[j] + sway);
      });
      const [top] = leg.bones;
      top.position.set(leg.home.x + walk * solved.slide[0], leg.home.y + walk * solved.slide[1], leg.home.z);
      top.rotation.x = -walk * step.roll; // the torso rolls; planted paws do not slide sideways
    }

    if (life > 0.5 && t > nextBlink) nextBlink = t + 2.5 + Math.random() * 3;
    const sinceBlink = nextBlink - t;
    const blink = life > 0.5 && sinceBlink < 0.16 ? Math.sin((sinceBlink / 0.16) * Math.PI) : 0;
    for (const eye of eyes) eye.setBlink(blink);

    const amp = life * (0.24 + fly * 0.14 + walk * 0.04) + burst * 0.2;
    const lift = fly * 0.42 + walk * (1 - fly) * TAIL_RAISE;
    const origin = spine.frame(tailStart).C;
    for (const part of tail) {
      const position = part.mesh.geometry.attributes.position;
      const out = position.array;
      for (const i of part.moving) {
        const u = clamp((part.buf.arc[i] - tailStart) / (spine.length - tailStart), 0, 1);
        const c = Math.cos(lift * u);
        const s = Math.sin(lift * u);
        const x = part.rest[i * 3] - origin.x;
        const y = part.rest[i * 3 + 1] - origin.y;
        out[i * 3] = origin.x + x * c - y * s;
        out[i * 3 + 1] = origin.y + x * s + y * c;
        // A walking tail swings once per stride.
        const swing = (1 - walk) * Math.sin(t * (2 + fly * 2) - 3.2 * u) + walk * Math.sin(2 * Math.PI * clock.gait - 3.2 * u);
        out[i * 3 + 2] = part.rest[i * 3 + 2] + amp * u * Math.sqrt(u) * swing;
      }
      position.needsUpdate = true;
    }

    poseWings({
      angle: 0.42 + fly * 0.22,
      flap: life * 0.05 + walk * 0.04 + fly * 0.6 + burst * 0.45,
      phase: clock.wing,
    });
  }

  for (const leg of rig.legs) leg.home = leg.bones[0].position.clone();
  update(0, 'pose');
  root.traverse((o) => o.geometry?.computeBoundingSphere());

  return {
    object: root,
    update,
    // Jump straight to one moment of a mode, for scripted screenshots.
    seek(mode, gait = 0) {
      weight.life = mode === 'pose' ? 0 : 1;
      weight.walk = mode === 'walk' ? 1 : 0;
      weight.fly = mode === 'fly' ? 1 : 0;
      clock.gait = gait;
      travelled = gait * GAIT.cycle * WALK_SPEED;
      update(0, mode);
    },
    plain: () => unrigged(root),
    // Snap back to the pose in the drawing; call the result to carry on.
    still() {
      const before = { ...weight };
      weight.life = weight.walk = weight.fly = burst = 0;
      update(0, 'pose');
      return () => Object.assign(weight, before);
    },
    poke() {
      burst = 1;
      nextBlink = clock.t + 0.16;
    },
    get lift() {
      return weight.fly;
    },
    get walking() {
      return weight.walk;
    },
    // How far the floor has passed under a walking dragon.
    get travelled() {
      return travelled;
    },
  };
}
