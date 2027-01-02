// The moth, rebuilt in 3D from the coloured drawing: a round face in a fluffy mauve
// hood, a woolly body, pencil-black paws with little claws, two antennae, and the
// huge spotted ears it flies with. It faces +z; the drawing is its front view.
import * as THREE from 'three';
import { addCurl, core, fleece } from './fluff.js';
import { Buffers, Tube, mesh, spike } from './geometry.js';
import { buildEars } from './moth-ears.js';
import { FACE, FACE_BOX, colour, curve, mx, my, paintFace } from './moth-paint.js';
import { random } from './textures.js';

const { clamp } = THREE.MathUtils;
const TAU = Math.PI * 2;
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
// A point of the drawing at depth z.
const at = (px, py, z = 0) => v3(mx(px), my(py), z);

const BODY = at(357, 420); // the body bobs and leans about this point
const NECK = at(360, 372); // and the head about this one

// A two-footed waddle: each foot is planted for DUTY of the stride.
const CYCLE = 0.9; // seconds
const DUTY = 0.6;
const STRIDE = 0.46;
const SPEED = STRIDE / (DUTY * CYCLE);

// ------------------------------------------------------------------ the head
const HEAD = { centre: at(362, 293), radii: [0.93, 0.79, 0.72] };
const FACE_MIDDLE = [363, 315];
const EYES = [[323, 299], [389, 297]];

// Depth of the front of the head behind a point of the drawing.
function frontZ(px, py) {
  const dx = (mx(px) - HEAD.centre.x) / HEAD.radii[0];
  const dy = (my(py) - HEAD.centre.y) / HEAD.radii[1];
  return HEAD.radii[2] * Math.sqrt(Math.max(0.02, 1 - dx * dx - dy * dy));
}

// Full cheeks, a little muzzle and a chin.
const bump = (px, py, x, y, r, height) => height * Math.exp(-((px - x) ** 2 + (py - y) ** 2) / (r * r));
const faceZ = (px, py) => frontZ(px, py) + 0.025 + bump(px, py, 314, 320, 20, 0.05) + bump(px, py, 397, 314, 20, 0.05)
  + bump(px, py, 355, 325, 17, 0.045) + bump(px, py, 355, 361, 11, 0.03);

// The face outline, pushed out by `grow` pixels.
const around = (grow) => curve(FACE, true).getSpacedPoints(120).slice(0, -1).map((p) => {
  const dx = p.x - FACE_MIDDLE[0];
  const dy = p.y - FACE_MIDDLE[1];
  const k = 1 + grow / Math.hypot(dx, dy);
  return new THREE.Vector2(FACE_MIDDLE[0] + dx * k, FACE_MIDDLE[1] + dy * k);
});

const BARE = around(7);
const onFace = (p) => {
  const px = p.x * 100 + 357;
  const py = 510 - p.y * 100;
  return BARE.reduce((inside, a, i) => {
    const b = BARE.at(i - 1);
    const crosses = (a.y > py) !== (b.y > py) && px < a.x + ((py - a.y) / (b.y - a.y)) * (b.x - a.x);
    return crosses ? !inside : inside;
  }, false);
};

// ------------------------------------------------------------------ the wool
const FUR = {
  base: colour('fur'), dark: colour('furDark'), light: colour('furLight'), pink: colour('furPink'),
  pencil: colour('furPencil'),
};
const PINK_PATCHES = [[at(362, 428, 0.4), 0.26], [at(297, 452, 0.3), 0.24]]; // pinker on the tummy and a knee

function furColour(p, rand) {
  const pick = rand();
  // Mostly the mauve wash, with the odd loop gone over in pencil.
  const base = pick < 0.52 ? FUR.base : pick < 0.7 ? FUR.light : pick < 0.88 ? FUR.dark : pick < 0.95 ? FUR.pencil : FUR.pink;
  const pink = PINK_PATCHES.reduce((most, [centre, r]) => Math.max(most, Math.exp(-p.distanceToSquared(centre) / (r * r))), 0);
  return base.clone().lerp(FUR.pink, pink).multiplyScalar(0.9 + rand() * 0.2);
}

const UNDERWOOL = FUR.dark.clone().lerp(FUR.base, 0.65);

// A woolly ball: a lumpy core with curls all over it.
// shade < 1 paints it darker: the body is, below the hood.
function puff(rand, { centre, radii, gap, size, keep, shade = 1 }, buf = new Buffers()) {
  core(buf, { centre, radii: radii.map((r) => r * 0.93), color: UNDERWOOL.clone().multiplyScalar(shade) });
  fleece(buf, rand, { centre, radii, gap, size, keep, colourAt: (p, r) => furColour(p, r).multiplyScalar(shade) });
  return buf;
}
const BODY_SHADE = 0.76;

// ------------------------------------------------------------------ the limbs
// Each paw is a thick pencil line round the bottom of a woolly puff, with claws.
const ARMS = [
  {
    name: 'Left arm', side: -1, joint: at(330, 385, 0.12), centre: at(306, 404, 0.24), radii: [0.33, 0.37, 0.28],
    line: [[349, 383], [346, 392], [339, 406], [329, 420], [316, 431], [302, 437], [290, 436], [282, 428], [279, 418], [280, 408]],
    claws: [[287, 424], [295, 429], [304, 431]],
  },
  {
    name: 'Right arm', side: 1, joint: at(384, 385, 0.12), centre: at(404, 404, 0.24), radii: [0.3, 0.37, 0.28],
    line: [[377, 383], [379, 398], [383, 414], [391, 427], [402, 436], [414, 439], [424, 434], [430, 424], [432, 414]],
    claws: [[405, 431], [413, 433], [421, 430]],
  },
];
const LEGS = [
  {
    name: 'Left leg', side: -1, joint: at(330, 447, 0.02), centre: at(312, 468, 0.06), radii: [0.35, 0.31, 0.3],
    line: [[285, 463], [275, 477], [269, 493], [273, 506], [287, 512], [303, 510], [315, 502], [320, 495]],
    claws: [[283, 502], [292, 505], [301, 504]],
  },
  {
    name: 'Right leg', side: 1, joint: at(385, 447, 0.02), centre: at(387, 471, 0.06), radii: [0.4, 0.32, 0.3],
    line: [[368, 487], [371, 502], [381, 514], [394, 519], [406, 516], [413, 507], [416, 495], [413, 486]],
    claws: [[385, 508], [394, 510], [403, 508]],
  },
];

const ANTENNAE = [
  {
    bulb: [318, 257],
    line: [[318, 248, 0.65], [316, 232, 0.66], [318, 212, 0.63], [322, 192, 0.58], [328, 176, 0.53], [335, 168, 0.5],
      [343, 172, 0.49], [350, 184, 0.5], [354, 198, 0.52], [355, 212, 0.53], [353, 224, 0.53]],
  },
  {
    bulb: [401, 258],
    line: [[402, 249, 0.65], [404, 232, 0.66], [405, 210, 0.63], [406, 190, 0.58], [405, 177, 0.53], [400, 169, 0.5],
      [393, 173, 0.49], [385, 186, 0.5], [378, 201, 0.52], [373, 214, 0.53], [372, 222, 0.53]],
  },
];

// The two magenta ribbons under the chin.
const COLLAR = [
  [[322, 362, 0.42], [331, 371, 0.51], [341, 376, 0.55], [352, 377, 0.53]],
  [[377, 377, 0.53], [386, 374, 0.55], [394, 368, 0.51], [402, 361, 0.42]],
];

const tube = (points, radiusAt, options) => new Tube(new THREE.CatmullRomCurve3(points, false, 'centripetal'), radiusAt, options);

function makeMaterials() {
  const physical = (params) => new THREE.MeshPhysicalMaterial({ metalness: 0, ...params });
  return {
    fur: physical({
      vertexColors: true, roughness: 0.88, sheen: 0.22, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xd9aab8),
      specularIntensity: 0.2,
    }),
    face: facePaint(physical),
    ink: physical({ vertexColors: true, roughness: 0.58, clearcoat: 0.12, clearcoatRoughness: 0.4 }),
    eye: physical({ color: 0x0a0706, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04 }),
    bulb: physical({ color: 0x151011, roughness: 0.42, clearcoat: 0.25 }),
    ribbon: physical({ vertexColors: true, roughness: 0.7, specularIntensity: 0.25 }),
  };
}

// The face glows a little with its own paint, so the hood never leaves it muddy.
function facePaint(physical) {
  const paint = paintFace();
  return physical({
    ...paint, normalScale: new THREE.Vector2(0.4, 0.4), emissiveMap: paint.map, emissive: new THREE.Color(0x2c2c2c),
    roughness: 0.75, sheen: 0.15, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xffd6b0), specularIntensity: 0.25,
  });
}

// The face is a patch laid over the front of the head, painted from the drawing.
function facePatch() {
  const edge = around(0);
  const rings = 26;
  const buf = new Buffers();
  const white = new THREE.Color(1, 1, 1);
  for (let i = 0; i <= rings; i++) {
    for (let j = 0; j <= edge.length; j++) {
      const p = edge[j % edge.length];
      const px = FACE_MIDDLE[0] + (p.x - FACE_MIDDLE[0]) * (i / rings);
      const py = FACE_MIDDLE[1] + (p.y - FACE_MIDDLE[1]) * (i / rings);
      buf.vertex(at(px, py, faceZ(px, py)), (px - FACE_BOX.x) / FACE_BOX.width, 1 - (py - FACE_BOX.y) / FACE_BOX.height, white);
    }
  }
  buf.grid(0, rings, edge.length);
  return buf;
}

// Whether a point is buried inside the head, where curls would never be seen.
const inHead = (p) => HEAD.radii.reduce((sum, r, i) => sum + ((p.getComponent(i) - HEAD.centre.getComponent(i)) / r) ** 2, 0) < 0.86;

// The thick woolly rim of the hood, all round the face.
function hoodRim(rand) {
  const path = new THREE.CatmullRomCurve3(around(15).map((p) => at(p.x, p.y, 0.92 * frontZ(p.x, p.y))), true, 'centripetal');
  const ring = new Tube(path, () => 0.138, { steps: 240 });
  const buf = ring.geometry({ radial: 14, step: 0.07, color: () => UNDERWOOL });
  for (let s = 0; s < ring.length; s += 0.07) {
    // The last four angles are round the back, which shows where the rim leaves the head.
    for (const phi of [-0.2, 0.7, 1.6, 2.45, 3.1, 3.75, 4.35, 4.95, 5.55]) {
      const along = s + (rand() - 0.5) * 0.06;
      const angle = phi + (rand() - 0.5) * 0.5;
      const p = ring.point(along, angle, 0.005);
      if (phi > 3.5 && inHead(p)) continue;
      addCurl(buf, {
        at: p, out: p.clone().sub(ring.frame(clamp(along, 0, ring.length)).C), size: 0.066 + rand() * 0.028,
        spin: rand() * TAU, lean: (rand() - 0.5) * 0.8, color: furColour(p, rand),
      });
    }
  }
  return buf;
}

export async function createMoth() {
  const rand = random(7);
  const materials = makeMaterials();
  const root = new THREE.Group();
  root.name = 'Moth';
  // A group that turns about `pivot`, a point in world units, inside a parent's.
  const joint = (name, pivot, parent, parentPivot = v3(0, 0, 0)) => {
    const group = new THREE.Group();
    group.name = name;
    group.position.copy(pivot).sub(parentPivot);
    parent.add(group);
    return group;
  };
  const add = (geometry, material, group, pivot, name) => {
    geometry.translate(-pivot.x, -pivot.y, -pivot.z);
    return mesh(geometry, material, group, name);
  };

  // ---------------------------------------------------------------- body
  const body = joint('Body', BODY, root);
  add(puff(rand, { centre: at(357, 420), radii: [0.46, 0.55, 0.4], gap: 0.087, size: 0.08, shade: BODY_SHADE }).geometry(),
    materials.fur, body, BODY, 'Tummy');
  const magenta = colour('collar');
  const collar = new Buffers();
  for (const points of COLLAR) {
    const ribbon = tube(points.map(([px, py, z]) => at(px, py, z)), (t) => 0.045 + 0.03 * Math.sin(Math.PI * t), { steps: 30, squash: 0.5 });
    collar.append(ribbon.geometry({ radial: 14, step: 0.025, color: () => magenta }));
  }
  add(collar.geometry(), materials.ribbon, body, BODY, 'Collar');

  // ---------------------------------------------------------------- head
  const head = joint('Head', NECK, body, BODY);
  const skull = puff(rand, {
    centre: HEAD.centre, radii: HEAD.radii, gap: 0.09, size: 0.083, keep: (p, out) => !(out.z > 0.1 && onFace(p)),
  });
  puff(rand, { centre: at(358, 236, 0.5), radii: [0.36, 0.23, 0.21], gap: 0.075, size: 0.074 }, skull); // the forelock
  add(skull.geometry(), materials.fur, head, NECK, 'Head wool');
  add(hoodRim(rand).geometry(), materials.fur, head, NECK, 'Hood');
  add(facePatch().geometry(), materials.face, head, NECK, 'Face').receiveShadow = false;

  const eyes = EYES.map(([px, py], i) => {
    const centre = at(px, py, faceZ(px, py) + 0.008);
    const eye = joint(`Eye ${i ? 'right' : 'left'}`, centre, head, NECK);
    const ball = mesh(new THREE.SphereGeometry(0.09, 24, 18), materials.eye, eye, `${eye.name} ball`);
    ball.scale.set(1, 1.02, 0.6);
    return eye;
  });

  const ink = colour('ink');
  const antennae = ANTENNAE.map(({ bulb, line }, i) => {
    const side = i ? 1 : -1;
    const base = at(...bulb, 0.66);
    const group = joint(`Antenna ${i ? 'right' : 'left'}`, base, head, NECK);
    const stalk = tube(line.map(([px, py, z]) => at(px, py, z)), (t) => 0.042 - 0.012 * t, { steps: 90 });
    add(stalk.geometry({ radial: 10, step: 0.03, color: () => ink }).geometry(), materials.ink, group, base, `${group.name} stalk`);
    mesh(new THREE.SphereGeometry(0.128, 28, 20), materials.bulb, group, `${group.name} bulb`);
    return { group, side };
  });

  const poseEars = buildEars(head, NECK);

  // ---------------------------------------------------------------- limbs
  const graphite = new THREE.Color(0x3a3032);
  function limb(spec, parent, parentPivot, claw) {
    const { name, centre, radii, line, claws } = spec;
    const group = joint(name, spec.joint, parent, parentPivot);
    add(puff(rand, { centre, radii, gap: 0.086, size: 0.078, shade: BODY_SHADE }).geometry(),
      materials.fur, group, spec.joint, `${name} wool`);
    // The line lies on the front of the puff.
    const surface = (px, py) => {
      const dx = (mx(px) - centre.x) / radii[0];
      const dy = (my(py) - centre.y) / radii[1];
      return centre.z + radii[2] * Math.sqrt(Math.max(0.25, 1 - dx * dx - dy * dy)) + 0.04;
    };
    const path = tube(line.map(([px, py]) => at(px, py, surface(px, py))),
      (t) => 0.02 + 0.022 * Math.sin(Math.PI * clamp(0.1 + 0.8 * t, 0, 1)), { steps: 70 });
    const buf = path.geometry({ radial: 10, step: 0.03, color: () => ink });
    for (const [px, py] of claws) {
      const base = at(px, py, surface(px, py));
      spike(buf, {
        base, bend: base.clone().add(v3(0, -claw * 0.45, 0.035)), tip: base.clone().add(v3(-0.012, -claw, 0.025)),
        radius: 0.032, from: ink, to: graphite, squash: 0.8,
      });
    }
    add(buf.geometry(), materials.ink, group, spec.joint, `${name} paw`);
    return { ...spec, group, rest: group.position.clone() };
  }
  const arms = ARMS.map((spec) => limb(spec, body, BODY, 0.115));
  const legs = LEGS.map((spec) => limb(spec, root, undefined, 0.11));

  // ------------------------------------------------------------ animation
  const weight = { life: 0, walk: 0, fly: 0 };
  const clock = { t: 0, ears: 0, gait: 0 };
  let burst = 0;
  let travelled = 0;
  let nextBlink = 2;

  // Where a foot is, q of the way through its own stride: z along the ground, y up.
  function foot(q) {
    if (q < DUTY) return { z: STRIDE / 2 - (STRIDE * q) / DUTY, y: 0 };
    const u = (q - DUTY) / (1 - DUTY);
    const slope = (-STRIDE * (1 - DUTY)) / DUTY; // leaves and lands at ground speed
    const z = (2 * u ** 3 - 3 * u ** 2 + 1) * (-STRIDE / 2) + (u ** 3 - 2 * u ** 2 + u) * slope
      + (-2 * u ** 3 + 3 * u ** 2) * (STRIDE / 2) + (u ** 3 - u ** 2) * slope;
    return { z, y: 0.16 * Math.sin(Math.PI * u) };
  }

  function update(dt, mode) {
    const ease = 1 - Math.exp(-dt * 4.5);
    const approach = (value, goal) => (Math.abs(goal - value) < 0.002 ? goal : value + (goal - value) * ease);
    weight.life = approach(weight.life, mode === 'pose' ? 0 : 1);
    weight.walk = approach(weight.walk, mode === 'walk' ? 1 : 0);
    weight.fly = approach(weight.fly, mode === 'fly' ? 1 : 0);
    const { life, walk, fly } = weight;
    const idle = life * (1 - walk) * (1 - fly);
    clock.t += dt;
    clock.ears += dt * (1.8 + fly * 7.2 + burst * 9);
    clock.gait = (clock.gait + dt / CYCLE) % 1;
    travelled += dt * SPEED;
    burst = Math.max(0, burst - dt * 0.9);
    const { t, gait } = clock;
    const sway = Math.sin(TAU * gait); // positive while the left foot carries the weight
    const hop = burst > 0.55 ? 0.18 * Math.sin((Math.PI * (1 - burst)) / 0.45) : 0;

    body.position.set(
      BODY.x - walk * 0.045 * sway,
      BODY.y + idle * 0.018 * Math.sin(t * 2.2) + walk * (0.07 * Math.abs(sway) - 0.04)
        + fly * (1.0 - 0.17 * Math.sin(clock.ears - 0.7)) + hop,
      0);
    body.rotation.set(fly * 0.2 + walk * 0.05, walk * 0.1 * sway, walk * 0.08 * sway);
    head.rotation.set(
      -fly * 0.16,
      idle * 0.2 * Math.sin(t * 0.5),
      idle * 0.07 * Math.sin(t * 0.9) - walk * 0.06 * sway);

    for (const arm of arms) {
      arm.group.rotation.x = -walk * arm.side * 0.32 * Math.cos(TAU * gait) - fly * 0.4 + idle * 0.06 * Math.sin(t * 1.7 + arm.side);
      arm.group.rotation.z = arm.side * (fly * 0.14 + idle * 0.025 * Math.sin(t * 2.2));
    }
    for (const leg of legs) {
      const { z, y } = foot((gait + (leg.side > 0 ? 0.5 : 0)) % 1);
      // The leg swings from the hip; sliding the hip too keeps a planted paw on the ground.
      const swing = walk * -Math.asin(clamp((0.45 * z) / 0.55, -1, 1)) + fly * (0.5 + 0.08 * Math.sin(clock.ears - 1.6 + leg.side));
      // Standing or flying, the hip goes where the body takes it.
      leg.group.position.copy(leg.rest).sub(BODY).applyEuler(body.rotation).add(body.position).lerp(leg.rest, walk);
      leg.group.position.z += walk * 0.55 * z;
      leg.group.position.y += walk * (y - 0.55 * (1 - Math.cos(swing)));
      leg.group.rotation.set(swing, 0, fly * leg.side * 0.08);
    }
    for (const { group, side } of antennae) {
      group.rotation.z = side * (life * 0.045 * Math.sin(t * 2.3 + side) + walk * 0.08 * Math.sin(2 * TAU * gait)
        + fly * 0.07 * Math.sin(clock.ears - 1) + burst * 0.14 * Math.sin(t * 19));
      group.rotation.x = -fly * 0.3 + walk * 0.06 * Math.sin(2 * TAU * gait - 0.5);
    }

    if (life > 0.5 && t > nextBlink) nextBlink = t + 2.5 + Math.random() * 3;
    const sinceBlink = nextBlink - t;
    const blink = life > 0.5 && sinceBlink < 0.16 ? Math.sin((sinceBlink / 0.16) * Math.PI) : 0;
    for (const eye of eyes) eye.scale.y = 1 - 0.88 * blink;

    // The ears wave gently, bounce with each step, and beat hard to fly.
    poseEars([
      { amp: life * (1 - fly) * (1 - walk) * 0.06 + fly * 0.72 + burst * 0.35, phase: clock.ears },
      { amp: walk * (1 - fly) * 0.09, phase: 2 * TAU * gait },
    ], fly * 0.12 + burst * 0.08);
  }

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
      clock.ears = gait * TAU;
      travelled = gait * CYCLE * SPEED;
      update(0, mode);
    },
    plain: () => root,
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
    // How far the floor has passed under a walking moth.
    get travelled() {
      return travelled;
    },
  };
}
