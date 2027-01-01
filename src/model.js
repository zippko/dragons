// The dragon, rebuilt in 3D from measurements taken on the upright drawing.
// All [px, py, ...] numbers below are pixel positions in that drawing.
import * as THREE from 'three';
import { GAIT, PIVOT, WALK_SPEED, bodyMotion, solveLeg } from './gait.js';
import { Buffers, PALETTE, PX, Tube, featherTube, mesh, plume, spike, toX, toY } from './geometry.js';
import { buildHead } from './head.js';
import { createRig, unrigged } from './rig.js';
import { antlerMaps, downMaps, eyeMaps, featherMaps, hornMaps, random } from './textures.js';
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
    // A soft sheen gives feathers their velvet edge-light.
    feather: physical({
      ...featherMaps(), roughness: 0.6, sheen: 0.25, sheenRoughness: 0.45, sheenColor: new THREE.Color(0x6fb84a),
      specularIntensity: 0.4, // any stronger and the light from behind frosts the back white
      side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true,
      // A feather's edge is partly see-through. Blending it over what lies beneath keeps
      // the page behind the canvas from showing through as white speckles.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, premultipliedAlpha: true,
    }),
    down: physical({ ...downMaps(), roughness: 0.85 }),
    // Bare skin on the tip of the muzzle and in the ears.
    skin: physical({ roughness: 0.62, sheen: 0.3, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xdcefaa) }),
    antler: physical({ ...antlerMaps(), roughness: 0.68, clearcoat: 0.12 }),
    horn: physical({ ...hornMaps(), roughness: 0.36, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    eye: new THREE.MeshPhysicalMaterial({
      ...eyeMaps(), emissive: 0xffffff, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 0.4,
    }),
    ink: new THREE.MeshPhysicalMaterial({ color: 0x0c0808, roughness: 0.55 }),
  };
}

// No two feathers are quite the same green.
const tinted = (color, rand) => color.clone().offsetHSL((rand() - 0.5) * 0.05, 0, 0).multiplyScalar(0.78 + rand() * 0.44);
const pale = (amount) => (color) => color.clone().lerp(PALETTE.glint, amount);

// A low mane of upright feathers from between the wings to the end of the tail.
// It starts well behind the head, so nothing sticks out at the back of it.
function mane(tube, rand, end) {
  const buf = new Buffers();
  for (let s = 1.1; s < end;) {
    const height = lerp(0.29, 0.13, s / tube.length) * (0.75 + rand() * 0.5);
    const { N, T, B } = tube.frame(s);
    for (const side of [-1, 1]) {
      const base = tube.point(s, side * 0.1, -0.01);
      plume(buf, rand, {
        base,
        bend: base.clone().addScaledVector(N, height * 0.75).addScaledVector(T, height * 0.3),
        tip: base.clone().addScaledVector(N, height * (0.8 + rand() * 0.3)).addScaledVector(T, height * 1.4)
          .addScaledVector(B, side * (0.02 + rand() * 0.06)),
        width: height * 0.5, facing: B, arc: s,
        color: tinted(PALETTE.back, rand), tipColor: PALETTE.glint,
      });
    }
    s += height * 0.5;
  }
  return buf;
}

// The tail ends in a tuft of long feathers.
function tailTuft(tube, rand) {
  const buf = new Buffers();
  // [distance from the tip, feathers around, length, width, flare]
  for (const [back, count, length, width, flare] of [[0.55, 7, 0.36, 0.1, 0.05], [0.3, 7, 0.48, 0.12, 0.09], [0.08, 8, 0.6, 0.12, 0.15]]) {
    const s = tube.length - back;
    const { N, T, B } = tube.frame(s);
    for (let k = 0; k < count; k++) {
      const phi = ((k + rand() * 0.4) / count) * Math.PI * 2;
      const out = N.clone().multiplyScalar(Math.cos(phi)).addScaledVector(B, Math.sin(phi));
      const base = tube.point(s, phi, -0.01);
      const reach = length * (0.85 + rand() * 0.3);
      plume(buf, rand, {
        base,
        bend: base.clone().addScaledVector(T, reach * 0.5).addScaledVector(out, flare * 0.9),
        tip: base.clone().addScaledVector(T, reach).addScaledVector(out, flare),
        width, facing: out, arc: s,
        color: tinted(PALETTE.flank, rand), tipColor: PALETTE.glint,
      });
    }
  }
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
  const tipStart = spine.length - 0.68; // where the tail tuft takes over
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

  // Darker bands run across the back; the underside fades to a pale lime.
  const hide = (s, phi) => {
    const up = Math.cos(phi);
    const colour = PALETTE.flank.clone();
    if (up > 0) colour.lerp(PALETTE.back, smoothstep(up, 0.1, 0.9));
    else colour.lerp(PALETTE.belly, smoothstep(-up, 0.25, 0.9));
    const band = smoothstep(Math.sin(s * 6.5 + 0.8 * Math.sin(s * 1.9) + up * 0.8), 0.2, 0.8) * smoothstep(up, -0.2, 0.6);
    return colour.multiplyScalar(1 - 0.4 * band);
  };

  const rig = createRig(spine, inner);
  const spineSkin = spine.geometry({ radial: 40, color: (s, phi) => hide(s, phi).multiplyScalar(0.6) });
  const spineFeathers = featherTube(spine, rand, new Buffers(), {
    widthAt: (r) => clamp(r * 0.36, 0.08, 0.17),
    skip: (s, phi) => rig.legCovers(spine.point(s, phi)),
    colorAt: (s, phi) => tinted(hide(s, phi), rand),
    tipAt: pale(0.3),
  });
  const joined = (name, buf, material) => {
    rig.conform(buf.positions);
    return { buf, mesh: rig.skin(buf.geometry(), material, inner, name) };
  };
  const tail = [
    joined('Body and tail', spineSkin, materials.down),
    joined('Body feathers', spineFeathers, materials.feather),
    ...[
      ['Mane', mane(spine, rand, tipStart), materials.feather],
      ['Tail tuft', tailTuft(spine, rand), materials.feather],
    ].map(([name, buf, material]) => ({ buf, mesh: mesh(buf.geometry(), material, inner, name) })),
  ];
  for (const part of tail) {
    part.rest = Float32Array.from(part.buf.positions);
    part.moving = part.buf.arc.map((s, i) => (s > tailStart ? i : -1)).filter((i) => i >= 0);
    part.mesh.frustumCulled = false;
  }

  // Legs: down and feathers bend with the skeleton; toes and claws ride on bones.
  for (const leg of rig.legs) {
    const { tube, bones } = leg;
    const [, , hock, paw] = leg.joints;
    const toeHide = new Buffers();
    const toeFeathers = new Buffers();
    const claws = new Buffers();
    // Rigid parts: built in place, then hung from a bone at `joint`.
    const hang = (buf, material, bone, joint, name) => {
      const geometry = buf.geometry();
      geometry.translate(-joint.x, -joint.y, -joint.z);
      mesh(geometry, material, bone, `${leg.name} ${name}`);
    };

    const outer = Math.sign(leg.points[0][3]);
    const limb = (s, phi) => PALETTE.flank.clone().lerp(PALETTE.back, smoothstep(Math.sin(phi) * outer, -0.2, 0.8) * (1 - (0.5 * s) / tube.length));
    const under = tube.geometry({ radial: 20, step: 0.085, color: (s, phi) => limb(s, phi).multiplyScalar(0.6) });
    const feathers = featherTube(tube, rand, new Buffers(), {
      to: tube.length + tube.samples.at(-1).r * 0.35,
      widthAt: (r) => clamp(r * 0.46, 0.075, 0.14),
      skip: (s, phi) => rig.covered(tube.point(s, phi), leg),
      colorAt: (s, phi) => tinted(limb(s, phi), rand),
      tipAt: pale(0.22),
      lift: 0.8,
    });
    rig.conform(under.positions, leg, 0.012); // just under the body's down
    rig.conform(feathers.positions, leg);
    rig.skin(under.geometry(), materials.down, inner, `${leg.name} hide`, leg);
    rig.skin(feathers.geometry(), materials.feather, inner, `${leg.name} feathers`, leg);

    const offset = (x, y, dz) => paw.clone().add(new THREE.Vector3(x, y, dz));
    for (const k of [-1, 0, 1]) {
      const reach = k === 0 ? 1.15 : 1;
      const points = [offset(0, -0.04, k * 0.08), offset(-0.2 * reach, -0.08, k * 0.16), offset(-0.34 * reach, -0.15, k * 0.21)];
      const toe = new Tube(new THREE.CatmullRomCurve3(points), (t) => lerp(0.1, 0.055, t) * (1 + 0.14 * bump(t, 0.55, 0.14)), { steps: 16 });
      toeHide.append(toe.geometry({ radial: 10, step: 0.06, color: () => PALETTE.flank.clone().multiplyScalar(0.65) }));
      featherTube(toe, rand, toeFeathers, {
        from: 0, to: toe.length - 0.12, widthAt: () => 0.075, long: 2,
        colorAt: () => tinted(PALETTE.flank, rand), tipAt: pale(0.22), lift: 0.5,
      });
      const tip = points[2];
      spike(claws, {
        base: tip.clone(), bend: tip.clone().add(new THREE.Vector3(-0.15, 0.045, k * 0.02)),
        tip: tip.clone().add(new THREE.Vector3(-0.17, -0.105, k * 0.035)),
        radius: 0.056, squash: 0.65, from: PALETTE.claw, to: PALETTE.clawTip,
      });
    }
    hang(toeHide, materials.down, bones[3], paw, 'toes');
    hang(toeFeathers, materials.feather, bones[3], paw, 'toe feathers');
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
  root.traverse((o) => {
    o.geometry?.computeBoundingSphere();
    if (o.material === materials.feather) o.renderOrder = 1; // after the solid parts they blend over
  });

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
