// Every texture is painted when the page loads, so nothing has to be downloaded.
import * as THREE from 'three';

const { lerp, smoothstep } = THREE.MathUtils;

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

// Paints a colour map and, from the heights `shade` returns, a normal map.
export function surface(width, height, bumpiness, shade, { repeat = false } = {}) {
  const heights = new Float32Array(width * height);
  const color = paint(width, height, (x, y, rgb) => {
    heights[y * width + x] = shade(x, y, rgb);
  });
  const at = (x, y) => heights[((y + height) % height) * width + ((x + width) % width)];
  const normal = paint(width, height, (x, y, rgb) => {
    const dx = (at(x + 1, y) - at(x - 1, y)) * bumpiness;
    const dy = (at(x, y + 1) - at(x, y - 1)) * bumpiness;
    const length = Math.hypot(dx, dy, 1);
    rgb[0] = 0.5 - (0.5 * dx) / length;
    rgb[1] = 0.5 + (0.5 * dy) / length;
    rgb[2] = 0.5 + 0.5 / length;
  });
  return { map: toTexture(color, true, repeat), normalMap: toTexture(normal, false, repeat) };
}

const gray = (rgb, g, warmth = 0.02) => {
  rgb[0] = g;
  rgb[1] = g * (1 - warmth * 0.6);
  rgb[2] = g * (1 - warmth * 1.6);
};

// Half-width of a scale (fraction of its width) from base (a=0) to tip (a=1).
export const scaleOutline = (a) => (a < 0.35 ? 0.5 : 0.5 * Math.max(0, 1 - ((a - 0.35) / 0.65) ** 2) ** 0.6);

// Four scale variants side by side: keel, growth rings, pits and a worn rim.
export function scaleMaps() {
  const size = 128;
  const blotch = fractal(3, 16, 4);
  const grit = fractal(4, 64, 3);
  return surface(size * 4, size, 0.75, (x, y, rgb) => {
    const a = y / size;
    const c = ((x % size) / size - 0.5) * 2;
    const big = blotch(x / (size * 4), y / (size * 4));
    const small = grit(x / (size * 4), y / (size * 4));
    const keel = Math.exp(-((c / 0.12) ** 2)) * smoothstep(a, 0, 0.35) * (1 - smoothstep(a, 0.75, 1));
    const d = Math.hypot(c, (a - 0.2) / 0.8);
    const rings = (0.5 + 0.5 * Math.sin(d * 24 + big * 9)) * smoothstep(d, 0.35, 0.8);
    const pit = Math.max(0, small - 0.66);
    const edge = Math.abs(c / 2) / Math.max(scaleOutline(a), 0.01);
    const rim = Math.max(smoothstep(edge, 0.72, 1), smoothstep(a, 0.9, 1));
    gray(rgb, (0.86 + (big - 0.5) * 0.6 + (small - 0.5) * 0.35 - pit * 0.9) * (1 - 0.3 * rim) + keel * 0.12);
    return keel * 2.6 + rings * 0.9 + small * 2 + big * 2 - pit * 5;
  });
}

// Pebbled hide: a tiling field of tiny rounded cells.
export function skinMaps() {
  const size = 256;
  const n = 18;
  const rand = random(9);
  const seeds = Array.from({ length: n * n }, () => [rand(), rand()]);
  const grit = fractal(10, 32, 3);
  return surface(size, size, 0.6, (x, y, rgb) => {
    const u = (x / size) * n;
    const v = (y / size) * n;
    const i = Math.floor(u);
    const j = Math.floor(v);
    let near = 9;
    let next = 9;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const [px, py] = seeds[((j + dj + n) % n) * n + ((i + di + n) % n)];
        const d = Math.hypot(i + di + px - u, j + dj + py - v);
        if (d < near) [near, next] = [d, near];
        else if (d < next) next = d;
      }
    }
    const bump = smoothstep(next - near, 0, 0.3);
    const noise = grit(x / size, y / size);
    gray(rgb, 0.68 + 0.26 * bump + (noise - 0.5) * 0.35);
    return bump * 3 - near * 1.2 + noise * 1.5;
  }, { repeat: true });
}

// A wide belly plate with growth lines that follow its free edge.
export function plateMaps() {
  const blotch = fractal(12, 8, 4);
  const grit = fractal(13, 64, 3);
  return surface(256, 64, 0.8, (x, y, rgb) => {
    const a = y / 64;
    const big = blotch(x / 256, y / 256);
    const small = grit(x / 256, y / 256);
    const lines = (0.5 + 0.5 * Math.sin(a * 34 + big * 14)) * smoothstep(a, 0.25, 0.9);
    const shade = lerp(0.6, 1, smoothstep(a, 0, 0.45)) * (1 - 0.2 * smoothstep(a, 0.88, 1));
    gray(rgb, (0.9 + (big - 0.5) * 0.55 + (small - 0.5) * 0.25) * shade, 0.03);
    return lines * 1.1 + small * 1.6 + big * 3;
  });
}

// Keratin for horns, claws and teeth: u runs from base to tip, v goes around.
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
