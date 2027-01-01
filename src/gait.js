// How the dragon walks: a four-beat gait (hind paw, fore paw on the same side,
// then the other side), planted paws sliding back at the speed of the ground, and
// two-bone inverse kinematics for each leg. Plain maths, testable without a browser.
import { toX, toY } from './geometry.js';

// Each leg runs shoulder, upper limb, knee, shin, ankle, paw: [px, py, radius, z].
export const LEGS = [
  { name: 'front-near', front: true, offset: 0.25, points: [[252, 626, 40, 0.18], [228, 663, 33, 0.36], [208, 701, 26, 0.45], [193, 737, 23, 0.47], [180, 769, 19, 0.47], [173, 793, 22, 0.47]] },
  { name: 'front-far', front: true, offset: 0.75, points: [[262, 630, 39, -0.18], [255, 668, 32, -0.36], [262, 708, 26, -0.44], [256, 746, 22, -0.45], [249, 786, 19, -0.45], [247, 816, 22, -0.45]] },
  { name: 'back-near', front: false, offset: 0, points: [[440, 636, 45, 0.2], [428, 672, 39, 0.37], [416, 712, 28, 0.46], [435, 749, 21, 0.47], [445, 781, 19, 0.47], [436, 815, 22, 0.47]] },
  { name: 'back-far', front: false, offset: 0.5, points: [[490, 640, 43, -0.2], [482, 676, 37, -0.38], [471, 716, 27, -0.45], [492, 751, 21, -0.45], [501, 783, 19, -0.45], [492, 814, 22, -0.45]] },
];
// Which of those points are joints: hip or shoulder, knee or elbow, hock or wrist, paw.
export const JOINTS = [0, 2, 4, 5];
// The body rises, pitches and rolls about this point.
export const PIVOT = [toX(370), toY(627)];

export const GAIT = {
  cycle: 1.25, // seconds per stride
  duty: 0.68, // share of the stride a paw spends on the ground
  stride: 0.66, // how far a planted paw travels
  crouch: 0.16, // the body sinks so the legs have room to bend
  ground: 0.15, // height of a paw joint when the paw is planted
};
export const WALK_SPEED = GAIT.stride / (GAIT.duty * GAIT.cycle);

const TAU = Math.PI * 2;
const frac = (x) => x - Math.floor(x);
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const heading = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export const joints = (leg) => JOINTS.map((i) => [toX(leg.points[i][0]), toY(leg.points[i][1])]);

// The torso bobs twice and rolls once per stride.
export function bodyMotion(phase) {
  return {
    rise: -GAIT.crouch + 0.03 * Math.cos(2 * TAU * (phase - 0.12)),
    pitch: 0.04 + 0.012 * Math.sin(2 * TAU * phase),
    roll: 0.025 * Math.sin(TAU * (phase - 0.2)),
  };
}

// Direction from hock or wrist to paw, in degrees, through one stride of a leg:
// the heel peels up, the paw folds back in the air, then reaches forward.
const ANKLE = {
  front: [[0, -112], [0.3, -102], [0.55, -92], [0.68, -68], [0.8, -48], [0.9, -82], [0.96, -114]],
  back: [[0, -112], [0.3, -102], [0.55, -92], [0.68, -68], [0.8, -64], [0.9, -94], [0.96, -116]],
};

// Catmull-Rom curve through [time, value] keys that repeat every 1.
function cyclic(keys, t) {
  const n = keys.length;
  const key = (k) => {
    const [time, value] = keys[((k % n) + n) % n];
    return [time + Math.floor(k / n), value];
  };
  let i = n - 1;
  while (i > 0 && keys[i][0] > t) i--;
  const [[t0, v0], [t1, v1], [t2, v2], [t3, v3]] = [key(i - 1), key(i), key(i + 1), key(i + 2)];
  const h = t2 - t1;
  const u = (t - t1) / h;
  return (2 * u ** 3 - 3 * u ** 2 + 1) * v1 + (u ** 3 - 2 * u ** 2 + u) * ((v2 - v0) / (t2 - t0)) * h
    + (-2 * u ** 3 + 3 * u ** 2) * v2 + (u ** 3 - u ** 2) * ((v3 - v1) / (t3 - t1)) * h;
}

const restX = (leg) => toX(leg.points[0][0]) + (leg.front ? -0.08 : 0.04);

// Where the paw joint is, q of the way through this leg's own stride.
export function pawPath(leg, q) {
  const { duty, stride, ground } = GAIT;
  const middle = restX(leg);
  const touch = middle - stride / 2; // the dragon faces -x
  const leave = middle + stride / 2;
  if (q < duty) return { x: touch + (stride * q) / duty, y: ground, air: 0 };
  // Swing forward on a curve that leaves and meets the ground at ground speed.
  const u = (q - duty) / (1 - duty);
  const speed = (stride * (1 - duty)) / duty;
  const x = (2 * u ** 3 - 3 * u ** 2 + 1) * leave + (u ** 3 - 2 * u ** 2 + u) * speed
    + (-2 * u ** 3 + 3 * u ** 2) * touch + (u ** 3 - u ** 2) * speed;
  const air = Math.sin(Math.PI * u) ** 2;
  return { x, y: ground + (leg.front ? 0.24 : 0.22) * air, air };
}

// Turns of hip, knee, hock and toes away from the drawn pose, each relative to
// the bone above it, and how far the hip or shoulder moves. `overreach` is
// positive if the paw is out of the leg's reach.
export function solveLeg(leg, phase) {
  const [rest, K, A, P] = joints(leg);
  const upperLength = distance(rest, K);
  const lowerLength = distance(K, A);
  const footLength = distance(A, P);
  const q = frac(phase - leg.offset);
  const paw = pawPath(leg, q);
  const { rise, pitch } = bodyMotion(phase);
  // Shoulder blades and hips swing with the paw and ride up as they take weight.
  const load = q < GAIT.duty ? Math.sin((Math.PI * q) / GAIT.duty) ** 2 : 0;
  const slide = [(paw.x - restX(leg)) * (leg.front ? 0.2 : 0.08), (leg.front ? 0.055 : 0.03) * load];
  const H = [rest[0] + slide[0], rest[1] + slide[1]];
  // Bring the paw into the frame of the body, which sinks and pitches.
  const dx = paw.x - PIVOT[0];
  const dy = paw.y - PIVOT[1] - rise;
  const px = PIVOT[0] + dx * Math.cos(pitch) + dy * Math.sin(pitch);
  const py = PIVOT[1] - dx * Math.sin(pitch) + dy * Math.cos(pitch);
  const foot = (cyclic(leg.front ? ANKLE.front : ANKLE.back, q) * Math.PI) / 180 - pitch;
  const ankle = [px - footLength * Math.cos(foot), py - footLength * Math.sin(foot)];
  const reach = distance(H, ankle);
  const d = clamp(reach, Math.abs(upperLength - lowerLength) + 1e-3, upperLength + lowerLength - 1e-3);
  const bend = Math.acos(clamp((upperLength ** 2 + d ** 2 - lowerLength ** 2) / (2 * upperLength * d), -1, 1));
  // Elbows point back, knees point forward.
  const upper = heading(H, ankle) + (leg.front ? bend : -bend);
  const knee = [H[0] + upperLength * Math.cos(upper), H[1] + upperLength * Math.sin(upper)];
  const hip = wrap(upper - heading(rest, K));
  const shin = wrap(heading(knee, ankle) - heading(K, A));
  const hock = wrap(foot - heading(A, P));
  // Flat on the floor; in the air they follow the paw a little.
  const toes = 0.35 * paw.air * hock - pitch;
  return {
    turns: [hip, wrap(shin - hip), wrap(hock - shin), wrap(toes - hock)],
    slide,
    overreach: reach - (upperLength + lowerLength),
    paw,
    q,
  };
}
