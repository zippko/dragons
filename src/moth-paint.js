// The moth's outlines and colours, taken from the photo of the coloured drawing, and
// the textures painted from them. All [x, y] numbers below are pixels in that photo.
import * as THREE from 'three';
import { fractal, random, surface } from './textures.js';

export const mx = (px) => (px - 357) * 0.01;
export const my = (py) => (510 - py) * 0.01;

// Sampled from the drawing with the paper's grey taken out, then lifted or lowered
// so that they come out on screen, lit, as they look on the paper.
export const COLOURS = {
  fur: '#9f6a7a', furDark: '#7a4d5d', furLight: '#b7828f', furPink: '#ba6d88', furPencil: '#5a3848',
  ear: '#a57286', orange: '#e87405', spot: '#e0486e', spotRim: '#a92f4b', spotLight: '#f186a6',
  face: '#cda77b', cheek: '#970246', cheekEdge: '#6a0030', collar: '#6e003c', ink: '#1c1517',
};
export const colour = (name) => new THREE.Color(COLOURS[name]);

export const FACE = [
  [363, 256], [385, 251], [405, 255], [418, 267], [425, 284], [429, 305], [427, 325], [420, 342],
  [408, 356], [392, 367], [375, 373], [357, 374], [340, 370], [323, 361], [311, 349], [303, 335],
  [299, 318], [298, 300], [301, 282], [310, 267], [325, 258], [344, 257],
];
export const FACE_BOX = { x: 284, y: 240, width: 160, height: 146 };

const CHEEKS = [
  [[291, 318], [296, 309], [307, 305], [321, 305], [333, 309], [338, 318], [333, 328], [320, 333], [305, 334], [295, 328]],
  [[374, 319], [380, 309], [392, 303], [404, 297], [414, 298], [421, 305], [421, 317], [413, 327], [399, 332], [385, 330], [376, 325]],
];

// Each ear: the top edge runs out from the head and down round the tip, and the
// scalloped hem runs out to the same corner. `pairs` says which point of the top
// faces which point of the hem, both counted from the head. Above `band` the ear
// is mauve, below it orange.
export const EARS = [
  {
    side: -1,
    orange: COLOURS.orange,
    root: [296, 242],
    box: { x: 0, y: 178, width: 340, height: 170 },
    // The first two points of each edge are hidden inside the head.
    top: [
      [332, 236], [316, 229], [300, 226], [285, 221], [262, 222], [240, 222], [210, 219], [190, 215], [165, 209], [140, 201], [120, 194],
      [100, 191], [80, 192], [60, 196], [45, 203], [30, 213], [21, 224], [15, 236], [12, 250], [10, 266],
      [11, 280], [13, 294], [17, 305], [22, 318], [28, 327], [38, 333],
    ],
    hem: [
      [[334, 258], [318, 262], [300, 262], [272, 255], [268, 266], [258, 276], [245, 283], [230, 285], [215, 282], [202, 273]],
      [[202, 273], [197, 290], [190, 304], [180, 315], [160, 322], [140, 326], [120, 325], [105, 320], [97, 312]],
      [[97, 312], [90, 323], [80, 331], [68, 335], [52, 335], [38, 333]],
    ],
    pairs: [[0, 0], [2, 2], [4, 4], [6, 9], [8, 12], [10, 15], [12, 17], [14, 19], [17, 21], [25, 22]],
    band: [
      [334, 246], [300, 249], [265, 249], [245, 247], [220, 245], [190, 248], [160, 249], [130, 250], [110, 256], [90, 265],
      [70, 281], [55, 296], [45, 312], [39, 326], [38, 333],
    ],
    spots: [[68, 304, 14], [149, 285, 17], [232, 261, 12.5]],
  },
  {
    side: 1,
    orange: '#d06400', // painted a shade deeper on this side
    root: [418, 238],
    box: { x: 380, y: 178, width: 382, height: 190 },
    top: [
      [392, 226], [404, 219], [415, 216], [430, 213], [450, 215], [475, 218], [500, 219], [530, 217], [560, 212], [590, 206], [620, 198],
      [650, 192], [668, 190], [688, 192], [704, 199], [716, 210], [730, 226], [741, 241], [748, 256], [751, 271],
      [750, 286], [746, 300], [739, 314], [731, 325], [722, 334],
    ],
    hem: [
      [[390, 250], [405, 243], [418, 238], [430, 236], [440, 240], [450, 253], [461, 269], [472, 286], [486, 299], [501, 308], [515, 313]],
      [[515, 313], [520, 323], [531, 339], [546, 350], [565, 357], [585, 359], [606, 357], [625, 352], [638, 345], [645, 338]],
      [[645, 338], [655, 350], [666, 355], [686, 355], [701, 350], [713, 344], [722, 334]],
    ],
    pairs: [[0, 0], [2, 2], [4, 4], [6, 7], [7, 10], [9, 14], [11, 19], [14, 21], [17, 23], [24, 25]],
    band: [
      [392, 234], [415, 230], [432, 233], [455, 238], [480, 243], [510, 248], [540, 250], [560, 249], [580, 245], [600, 241],
      [620, 238], [650, 238], [680, 243], [695, 252], [705, 263], [713, 281], [718, 300], [721, 320], [722, 334],
    ],
    spots: [[497, 277, 16], [578, 329, 17], [690, 327, 14.5]],
    shade: [730, 280, 44], // pencilled darker round the outer tip
  },
];

export const curve = (points, closed = false) =>
  new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)), closed, 'centripetal');

// A canvas over a box of the drawing, drawn on in the drawing's own pixels.
function sheet(box, scale, background) {
  const canvas = document.createElement('canvas');
  canvas.width = box.width * scale;
  canvas.height = box.height * scale;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.translate(-box.x, -box.y);
  ctx.lineCap = ctx.lineJoin = 'round';
  return { canvas, ctx };
}

// Watercolour unevenness and paper tooth over a flat painting, with relief to match.
function finish(canvas, seed) {
  const { width, height } = canvas;
  const flat = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const wash = fractal(seed, 8, 4);
  const tooth = fractal(seed + 1, 64, 3);
  return surface(width, height, 0.6, (x, y, rgb) => {
    const big = wash(x / 640, y / 640) - 0.5;
    const fine = tooth(x / 384, y / 384) - 0.5;
    const shade = 1 + big * 0.26 + fine * 0.14;
    const i = (y * width + x) * 4;
    for (let c = 0; c < 3; c++) rgb[c] = (flat[i + c] / 255) * shade;
    return fine * 2.5 + big;
  });
}

function trace(ctx, points, start = true) {
  points.forEach((p, i) => (i || !start ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
}

// A pencil line: gone over twice, never quite in the same place.
function pencil(ctx, points, rand, { width = 1.4, alpha = 0.75, wobble = 1 } = {}) {
  ctx.strokeStyle = `rgba(66, 50, 56, ${alpha})`;
  ctx.lineWidth = width;
  for (let pass = 0; pass < 2; pass++) {
    ctx.beginPath();
    trace(ctx, points.map((p) => ({ x: p.x + (rand() - 0.5) * wobble, y: p.y + (rand() - 0.5) * wobble })));
    ctx.stroke();
  }
}

// Soft patches of lighter and darker paint.
function dabs(ctx, box, rand, count, colours, size) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colours[i % colours.length];
    ctx.beginPath();
    ctx.ellipse(box.x + rand() * box.width, box.y + rand() * box.height,
      size * (0.5 + rand()), size * (1.5 + rand() * 2.5), (rand() - 0.5) * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

// The face: washes of tan, rosy cheeks, the dotted blush over the nose, a curly
// smile, and the little pencil curls on the forehead and chin.
export function paintFace() {
  const { canvas, ctx } = sheet(FACE_BOX, 5, COLOURS.face);
  const rand = random(301);
  dabs(ctx, FACE_BOX, rand, 120, ['rgba(186, 126, 82, 0.14)', 'rgba(246, 210, 166, 0.18)'], 3);
  // Paler towards the chin, as on the paper (and it faces away from the light).
  const paler = ctx.createLinearGradient(0, 290, 0, 374);
  paler.addColorStop(0, 'rgba(255, 226, 188, 0)');
  paler.addColorStop(1, 'rgba(255, 226, 188, 0.62)');
  ctx.fillStyle = paler;
  ctx.fillRect(FACE_BOX.x, FACE_BOX.y, FACE_BOX.width, FACE_BOX.height);
  const shade = ctx.createRadialGradient(363, 318, 38, 363, 318, 76);
  shade.addColorStop(0, 'rgba(150, 80, 72, 0)');
  shade.addColorStop(1, 'rgba(150, 80, 72, 0.26)');
  ctx.fillStyle = shade;
  ctx.fillRect(FACE_BOX.x, FACE_BOX.y, FACE_BOX.width, FACE_BOX.height);

  for (const points of CHEEKS) {
    const outline = curve(points, true).getSpacedPoints(64);
    const x = points.reduce((sum, p) => sum + p[0], 0) / points.length;
    const y = points.reduce((sum, p) => sum + p[1], 0) / points.length;
    const glow = ctx.createRadialGradient(x - 3, y - 2, 2, x, y, 24);
    glow.addColorStop(0, '#ad0552');
    glow.addColorStop(0.6, COLOURS.cheek);
    glow.addColorStop(1, '#7d0138');
    ctx.fillStyle = glow;
    ctx.beginPath();
    trace(ctx, outline);
    ctx.fill();
    ctx.strokeStyle = COLOURS.cheekEdge;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(190, 22, 88, 0.88)';
  ctx.lineWidth = 1.8;
  for (let row = 0; row < 3; row++) {
    for (let x = 339 + row * 1.6; x < 372; x += 4.4) {
      const y = 306.5 + row * 4 + (rand() - 0.5) * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 1.7, y + (rand() - 0.3) * 1.6);
      ctx.stroke();
    }
  }

  ctx.fillStyle = '#3b2226';
  ctx.beginPath();
  ctx.ellipse(354.5, 321.5, 2.3, 1.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#33222a';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(343, 328.5);
  ctx.quadraticCurveTo(348.5, 336, 355, 328.5);
  ctx.quadraticCurveTo(361.5, 335.5, 368.5, 327);
  ctx.stroke();

  // The curl on the forehead.
  pencil(ctx, Array.from({ length: 40 }, (_, i) => {
    const a = (i / 39) * Math.PI * 3.4;
    const r = 1 + a * 0.55;
    return { x: 352.5 + Math.cos(a) * r * 0.9, y: 267 + Math.sin(a) * r };
  }), rand, { width: 1.1, alpha: 0.6, wobble: 0.5 });
  // And the faint round chin.
  pencil(ctx, Array.from({ length: 33 }, (_, i) => {
    const a = (i / 32) * Math.PI * 2;
    return { x: 355 + Math.cos(a) * 13, y: 361 + Math.sin(a) * 8 };
  }), rand, { width: 1, alpha: 0.18, wobble: 0.9 });
  pencil(ctx, curve(FACE, true).getSpacedPoints(120), rand, { width: 1.2, alpha: 0.4, wobble: 1.6 });
  return finish(canvas, 310);
}

// The front of an ear: orange inside, the mauve folded over the top and round the
// tip, and the round pink spots, all ringed in pencil.
export function paintEar(ear) {
  const { canvas, ctx } = sheet(ear.box, 3, ear.orange);
  const rand = random(ear.side > 0 ? 401 : 402);
  const top = curve(ear.top).getSpacedPoints(160);
  const hem = ear.hem.flatMap((arc) => curve(arc).getSpacedPoints(40));
  const band = curve(ear.band).getSpacedPoints(160);
  dabs(ctx, ear.box, rand, 110, ['rgba(176, 70, 0, 0.13)', 'rgba(255, 166, 50, 0.16)'], 7);

  ctx.save();
  ctx.beginPath();
  trace(ctx, top);
  trace(ctx, [...band].reverse(), false);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = COLOURS.ear;
  ctx.fillRect(ear.box.x, ear.box.y, ear.box.width, ear.box.height);
  // Brush and pencil strokes run along the ear.
  for (let i = 0; i < 150; i++) {
    const v = rand();
    const from = Math.floor(rand() * 130);
    const to = Math.min(160, from + 15 + Math.floor(rand() * 45));
    ctx.strokeStyle = i % 2 ? 'rgba(66, 24, 40, 0.24)' : 'rgba(192, 110, 140, 0.2)';
    ctx.lineWidth = 0.8 + rand() * 3;
    ctx.beginPath();
    trace(ctx, Array.from({ length: to - from + 1 }, (_, k) => top[from + k].clone().lerp(band[from + k], v)));
    ctx.stroke();
  }
  if (ear.shade) {
    const [x, y, r] = ear.shade;
    const dark = ctx.createRadialGradient(x, y, 4, x, y, r);
    dark.addColorStop(0, 'rgba(48, 36, 40, 0.92)');
    dark.addColorStop(1, 'rgba(48, 36, 40, 0)');
    ctx.fillStyle = dark;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(222, 130, 162, 0.8)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  trace(ctx, band);
  ctx.stroke();

  for (const [x, y, r] of ear.spots) {
    const fill = ctx.createRadialGradient(x - r * 0.2, y - r * 0.2, 1, x, y, r);
    fill.addColorStop(0, COLOURS.spotLight);
    fill.addColorStop(0.55, COLOURS.spot);
    fill.addColorStop(1, COLOURS.spotRim);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    // The sliver of bare paper the brush left.
    ctx.strokeStyle = 'rgba(255, 232, 226, 0.7)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.8, -0.1 * Math.PI, 0.4 * Math.PI);
    ctx.stroke();
    pencil(ctx, Array.from({ length: 33 }, (_, i) => {
      const a = (i / 32) * Math.PI * 2;
      return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
    }), rand, { width: 1.1, alpha: 0.6, wobble: 1 });
  }
  pencil(ctx, hem, rand, { width: 1.5, alpha: 0.7, wobble: 1.4 });
  pencil(ctx, top, rand, { width: 1.5, alpha: 0.6, wobble: 1.8 });
  return finish(canvas, ear.side > 0 ? 411 : 421);
}

// The back of an ear is not in the drawing: mauve all over, brushed the same way.
export function paintEarBack() {
  const box = { x: 0, y: 0, width: 256, height: 128 };
  const { canvas, ctx } = sheet(box, 2, COLOURS.ear);
  const rand = random(431);
  for (let i = 0; i < 220; i++) {
    const x = rand() * box.width;
    const y = rand() * box.height;
    ctx.strokeStyle = i % 2 ? 'rgba(66, 24, 40, 0.22)' : 'rgba(192, 110, 140, 0.2)';
    ctx.lineWidth = 0.8 + rand() * 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 20, y + (rand() - 0.5) * 10, x + 25 + rand() * 35, y + (rand() - 0.5) * 8);
    ctx.stroke();
  }
  return finish(canvas, 441);
}
