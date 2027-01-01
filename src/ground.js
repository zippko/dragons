// Pencil pebbles and grass ticks on the floor. They pass under the dragon at the
// speed of its planted paws, so a walk reads as moving forward.
import * as THREE from 'three';
import { random } from './textures.js';

const WIDTH = 14;
const DEPTH = 5;
const TILE = 3.5; // world units covered by one copy of the marks

function canvasTexture(size, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'), size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

export function createGround() {
  const marks = canvasTexture(512, (ctx, size) => {
    const rand = random(77);
    ctx.lineCap = 'round';
    for (let i = 0; i < 70; i++) {
      const x = 16 + rand() * (size - 32);
      const y = 16 + rand() * (size - 32);
      ctx.strokeStyle = ctx.fillStyle = `rgba(52, 46, 42, ${0.35 + rand() * 0.4})`;
      ctx.lineWidth = 1.5 + rand() * 1.5;
      ctx.beginPath();
      if (i % 3) {
        ctx.ellipse(x, y, 3 + rand() * 6, 2 + rand() * 3, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        for (const k of [-1, 0, 1]) {
          ctx.moveTo(x + k * 4, y);
          ctx.lineTo(x + k * 9 + rand() * 3, y - 10 - rand() * 12);
        }
        ctx.stroke();
      }
    }
  });
  marks.colorSpace = THREE.SRGBColorSpace;
  marks.wrapS = marks.wrapT = THREE.RepeatWrapping;
  marks.repeat.set(WIDTH / TILE, DEPTH / TILE);

  // Fades the marks out towards the edges; alpha maps read the green channel.
  const fade = canvasTexture(128, (ctx, size) => {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, '#fff');
    gradient.addColorStop(1, '#000');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  });

  const material = new THREE.MeshBasicMaterial({
    map: marks, alphaMap: fade, transparent: true, depthWrite: false, toneMapped: false,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH, DEPTH), material);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0.3, -0.087, 0);
  floor.visible = false;

  return {
    object: floor,
    update(walking, travelled) {
      floor.visible = walking > 0.01;
      material.opacity = 0.7 * walking;
      marks.offset.x = -(travelled / TILE) % 1; // the dragon faces -x, so the floor slides to +x
    },
  };
}
