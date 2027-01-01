// Every texture is painted when the page loads, so nothing has to be downloaded.
import * as THREE from 'three';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fractal value noise over the unit square that tiles in both directions.
// The finest octave (cells << octaves - 1) may not exceed 256 cells.
export function fractal(seed, cells, octaves = 4) {
  const rand = random(seed);
  const table = Float32Array.from({ length: 65536 }, () => rand());
  const smooth = (t) => t * t * (3 - 2 * t);
  return (u, v) => {
    let sum = 0;
    let total = 0;
    for (let o = 0, amp = 1; o < octaves; o++, amp /= 2) {
      const n = cells << o;
      const i = Math.floor(u * n);
      const j = Math.floor(v * n);
      const fx = smooth(u * n - i);
      const fy = smooth(v * n - j);
      const i0 = ((i % n) + n) % n;
      const j0 = ((j % n) + n) % n;
      const i1 = (i0 + 1) % n;
      const j1 = (j0 + 1) % n;
      const upper = lerp(table[(j0 << 8) + i0], table[(j0 << 8) + i1], fx);
      const lower = lerp(table[(j1 << 8) + i0], table[(j1 << 8) + i1], fx);
      sum += lerp(upper, lower, fy) * amp;
      total += amp;
    }
    return sum / total;
  };
}

function paint(width, height, fill) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  const rgb = [0, 0, 0];
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      fill(x, y, rgb);
      image.data[i] = rgb[0] * 255;
      image.data[i + 1] = rgb[1] * 255;
      image.data[i + 2] = rgb[2] * 255;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function toTexture(canvas, isColor, repeat) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 8;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

// Colour and opacity (rgb[3]) as raw bytes. A canvas would lose the colour of its
// see-through pixels, which would then bleed dark into the edges.
function cutoutTexture(width, height, fill) {
  const data = new Uint8Array(width * height * 4);
  const rgba = [0, 0, 0, 1];
  for (let y = 0; y < height; y++) {
    // Rows run bottom up, to match a canvas texture, which is flipped on upload.
    for (let x = 0, i = (height - 1 - y) * width * 4; x < width; x++, i += 4) {
      fill(x, y, rgba);
      for (let k = 0; k < 4; k++) data[i + k] = clamp(rgba[k], 0, 1) * 255;
    }
  }
  const texture = new THREE.DataTexture(data, width, height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

// Paints a colour map and, from the heights `shade` returns, a normal map.
export function surface(width, height, bumpiness, shade, { repeat = false, cutout = false } = {}) {
  const heights = new Float32Array(width * height);
  const fill = (x, y, rgb) => {
    heights[y * width + x] = shade(x, y, rgb);
  };
  const map = cutout ? cutoutTexture(width, height, fill) : toTexture(paint(width, height, fill), true, repeat);
  const at = (x, y) => heights[((y + height) % height) * width + ((x + width) % width)];
  const normal = paint(width, height, (x, y, rgb) => {
    const dx = (at(x + 1, y) - at(x - 1, y)) * bumpiness;
    const dy = (at(x, y + 1) - at(x, y - 1)) * bumpiness;
    const length = Math.hypot(dx, dy, 1);
    rgb[0] = 0.5 - (0.5 * dx) / length;
    rgb[1] = 0.5 + (0.5 * dy) / length;
    rgb[2] = 0.5 + 0.5 / length;
  });
  return { map, normalMap: toTexture(normal, false, repeat) };
}

const gray = (rgb, g, warmth = 0.02) => {
  rgb[0] = g;
  rgb[1] = g * (1 - warmth * 0.6);
  rgb[2] = g * (1 - warmth * 1.6);
};

// Four feathers side by side: a shaft down the middle, barbs slanting off it to a
// frayed, rounded point, and notches where the barbs have parted.
export function featherMaps() {
  const width = 128;
  const height = 256;
  const ruffle = fractal(65, 32, 3);
  const blotch = fractal(66, 8, 4);
  const fray = fractal(67, 32, 3);
  return surface(width * 4, height, 0.5, (x, y, rgb) => {
    const a = y / height;
    const variant = Math.floor(x / width);
    const c = (x % width) / width - 0.5;
    const noise = ruffle(x / (width * 4), y / height);
    const big = blotch(x / (width * 4), y / height);
    // Whatever depends on `slant` runs along a barb.
    const slant = a - Math.abs(c) * 0.9 + (noise - 0.5) * 0.04;
    const barb = 0.5 + 0.5 * Math.sin(slant * 165 + variant * 2);
    const shaft = Math.exp(-((c / 0.022) ** 2)) * (1 - smoothstep(a, 0.6, 0.92));
    const half = a < 0.45
      ? lerp(0.1, 0.48, smoothstep(a, 0, 0.36))
      : 0.48 * Math.sqrt(Math.max(0, 1 - ((a - 0.45) / 0.54) ** 2));
    const tuft = fray(variant / 4 + (c < 0 ? 0.05 : 0.15), slant * 1.4);
    const parted = smoothstep(tuft, 0.6, 0.68) * smoothstep(Math.abs(c), half * 0.35, half * 0.7);
    const edge = half * (0.86 + 0.28 * tuft) - Math.abs(c);
    const rim = smoothstep(Math.abs(c), half * 0.55, half);
    gray(rgb, 0.8 + (barb - 0.5) * 0.34 + (big - 0.5) * 0.24 + (noise - 0.5) * 0.14 + shaft * 0.22 + rim * 0.1);
    rgb[3] = (edge * 30 + 0.5) * (1 - parted);
    return barb * 1.3 + shaft * 3 + noise;
  }, { cutout: true });
}

// Soft down under the feathers.
export function downMaps() {
  const blotch = fractal(63, 16, 4);
  const grit = fractal(64, 64, 3);
  return surface(256, 256, 0.6, (x, y, rgb) => {
    const big = blotch(x / 256, y / 256);
    const small = grit(x / 256, y / 256);
    gray(rgb, 0.74 + (big - 0.5) * 0.45 + (small - 0.5) * 0.4);
    return big * 2 + small * 2;
  }, { repeat: true });
}

// Antler bone: grooves and small pearls of rough bone.
export function antlerMaps() {
  const grooves = fractal(61, 8, 3);
  const grit = fractal(62, 64, 3);
  const maps = surface(256, 128, 1.4, (x, y, rgb) => {
    const g = grooves(x / 1024, y / 128);
    const fine = grit(x / 256, y / 128);
    gray(rgb, 0.82 + (g - 0.5) * 0.55 + (fine - 0.5) * 0.3, 0.04);
    return g * 3 + fine * 1.6;
  }, { repeat: true });
  // Stretched along the antler, so the grooves run from burr to point.
  maps.map.repeat.set(0.3, 1);
  maps.normalMap.repeat.set(0.3, 1);
  return maps;
}

// Keratin for claws and teeth: u runs from base to tip, v goes around.
export function hornMaps() {
  const blotch = fractal(15, 8, 4);
  const streak = fractal(16, 32, 3);
  return surface(256, 64, 0.7, (x, y, rgb) => {
    const big = blotch(x / 256, y / 256);
    const lines = streak(x / 2048, y / 64);
    const rings = 0.5 + 0.5 * Math.sin((x / 256) * 95 + big * 8);
    gray(rgb, 0.86 + (lines - 0.5) * 0.45 + (big - 0.5) * 0.25 - rings * 0.02, 0.03);
    return rings * 0.3 + lines * 2.2;
  });
}

// An amber reptile eye with a slit pupil, centred on the +z side of a sphere.
export function eyeMap() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const rand = random(21);
  ctx.fillStyle = '#2a1608';
  ctx.fillRect(0, 0, 512, 256);
  // The eyeball is stretched 1.35x sideways, so the iris is painted narrower.
  ctx.save();
  ctx.translate(128, 128);
  ctx.scale(1 / 1.3, 1);
  const iris = ctx.createRadialGradient(0, 0, 4, 0, 0, 66);
  iris.addColorStop(0, '#ffe27a');
  iris.addColorStop(0.45, '#f2a51f');
  iris.addColorStop(0.82, '#b25a10');
  iris.addColorStop(1, '#3a1c06');
  ctx.fillStyle = iris;
  ctx.beginPath();
  ctx.arc(0, 0, 66, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 420; i++) {
    const angle = rand() * Math.PI * 2;
    const from = 8 + rand() * 30;
    const to = from + 8 + rand() * 30;
    ctx.strokeStyle = rand() < 0.55 ? `rgba(105,45,4,${0.2 + rand() * 0.4})` : `rgba(255,232,150,${0.15 + rand() * 0.4})`;
    ctx.lineWidth = 0.6 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * from, Math.sin(angle) * from);
    ctx.lineTo(Math.cos(angle) * Math.min(to, 63), Math.sin(angle) * Math.min(to, 63));
    ctx.stroke();
  }
  ctx.fillStyle = '#050302';
  ctx.shadowColor = '#050302';
  ctx.shadowBlur = 5;
  ctx.beginPath();
  ctx.ellipse(0, 0, 13, 55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return toTexture(canvas, true, false);
}
