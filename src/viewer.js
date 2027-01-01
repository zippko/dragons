import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { createGround } from './ground.js';
import { createDragon } from './model.js';
import { setUpDrawing } from './drawing.js';

const FOV = 26;
const CENTRE = new THREE.Vector3(0.38, 2.2, 0);
const VIEWS = {
  drawing: { azimuth: 0, elevation: 0 },
  threeQuarter: { azimuth: -0.65, elevation: 0.2 },
};

async function main() {
  const canvas = document.getElementById('scene');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);

  // A studio room for the reflections, a warm key light that casts shadows and
  // a cool rim light from behind to lift the dark hide off the backdrop.
  const room = new THREE.PMREMGenerator(renderer);
  scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;
  room.dispose();
  const sun = new THREE.DirectionalLight(0xffeed8, 3.0);
  sun.position.set(-2.5, 11, 4.5);
  sun.castShadow = true;
  const shadowSize = Math.min(window.innerWidth, window.innerHeight) < 600 ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 7, bottom: -5, near: 1, far: 30 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 6;
  sun.target.position.copy(CENTRE);
  const rim = new THREE.DirectionalLight(0xd5e4ff, 2.6);
  rim.position.set(4, 5, -7);
  scene.add(sun, sun.target, rim, new THREE.HemisphereLight(0xf4efe8, 0x5c5248, 0.7));

  const dragon = await createDragon();
  scene.add(dragon.object);

  // A soft graphite smudge for a shadow.
  const blot = document.createElement('canvas');
  blot.width = blot.height = 128;
  const ctx = blot.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  gradient.addColorStop(0, 'rgba(40,36,32,0.42)');
  gradient.addColorStop(1, 'rgba(40,36,32,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blot), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.3, -0.085, 0);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.09;
  ground.receiveShadow = true;
  const floor = createGround();
  scene.add(ground, floor.object, shadow);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.minDistance = 4;
  controls.maxDistance = 60;
  controls.autoRotateSpeed = 2.2;
  controls.target.copy(CENTRE);

  // Distance at which the whole dragon fits, whatever the window shape.
  const fitDistance = () => {
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    return Math.max(3.9 / t, 3.8 / (t * camera.aspect));
  };

  const place = (azimuth, elevation, distance) => {
    camera.position.set(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      Math.cos(azimuth) * Math.cos(elevation),
    ).multiplyScalar(distance).add(controls.target);
    camera.lookAt(controls.target);
  };

  let flight = null;
  let followed = 0; // how far the camera has risen to follow a flying dragon
  const flyTo = (view) => {
    // Use up any momentum from a drag first, or it carries the camera past the view.
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    const offset = camera.position.clone().sub(controls.target);
    const from = new THREE.Spherical().setFromVector3(offset);
    const turn = Math.atan2(Math.sin(view.azimuth - from.theta), Math.cos(view.azimuth - from.theta));
    flight = {
      t: 0,
      from,
      fromTarget: controls.target.clone(),
      to: { theta: from.theta + turn, phi: Math.PI / 2 - view.elevation, radius: fitDistance() },
    };
  };

  let lastFit = 0;
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const fit = fitDistance();
    if (lastFit) camera.position.sub(controls.target).multiplyScalar(fit / lastFit).add(controls.target);
    lastFit = fit;
  };
  resize();
  window.addEventListener('resize', resize);
  place(VIEWS.drawing.azimuth, VIEWS.drawing.elevation, fitDistance());

  // ---------------------------------------------------------------- controls
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let mode = 'pose';
  const modeButtons = [...document.querySelectorAll('[data-mode]')];
  const setMode = (next) => {
    mode = next;
    for (const b of modeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === next));
  };
  for (const b of modeButtons) b.addEventListener('click', () => { cancelIntro(); setMode(b.dataset.mode); });

  const spin = document.getElementById('spin');
  const setSpin = (on) => {
    controls.autoRotate = on;
    spin.setAttribute('aria-pressed', String(on));
  };
  spin.addEventListener('click', () => { cancelIntro(); setSpin(!controls.autoRotate); });

  const showDrawing = () => {
    cancelIntro();
    setSpin(false);
    setMode('pose');
    flyTo(VIEWS.drawing);
  };
  document.getElementById('compare').addEventListener('click', showDrawing);

  let exporting = false;
  document.getElementById('save').addEventListener('click', async () => {
    if (exporting) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([await exportModel()], { type: 'model/gltf-binary' }));
    link.download = 'dragon.glb';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  });

  // The model file holds the drawn pose.
  async function exportModel() {
    // The exporter is asynchronous, so the animation loop must hold still.
    exporting = true;
    const resume = dragon.still();
    try {
      return await new GLTFExporter().parseAsync(dragon.plain(), { binary: true });
    } finally {
      resume();
      exporting = false;
    }
  }

  // Intro: start on the flat drawing view, then turn to show it is 3D.
  const intro = setTimeout(() => {
    flyTo(VIEWS.threeQuarter);
    setMode(reducedMotion ? 'pose' : 'idle');
  }, 1400);
  function cancelIntro() {
    clearTimeout(intro);
  }
  setMode('pose');
  controls.addEventListener('start', () => { cancelIntro(); flight = null; });

  // Tap or click the dragon to make it flap and blink.
  const ray = new THREE.Raycaster();
  let pressed = null;
  canvas.addEventListener('pointerdown', (e) => { pressed = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!pressed || Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 6) return;
    const box = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(
      ((e.clientX - box.left) / box.width) * 2 - 1,
      -((e.clientY - box.top) / box.height) * 2 + 1), camera);
    if (ray.intersectObject(dragon.object, true).length) {
      dragon.poke();
      if (mode === 'pose') setMode('idle');
    }
  });

  let held = false; // scripts can stop the clock on one moment
  const timer = new THREE.Timer();
  timer.connect(document);
  renderer.setAnimationLoop((now) => {
    if (exporting) return;
    timer.update(now);
    const dt = held ? 0 : Math.min(timer.getDelta(), 0.05);
    dragon.update(dt, mode);
    floor.update(dragon.walking, dragon.travelled);

    const rise = dragon.lift * 1.15; // follow it up, so its head stays clear of the title
    controls.target.y += rise - followed;
    camera.position.y += rise - followed;
    followed = rise;
    shadow.scale.set(6.4 * (1 - 0.3 * dragon.lift), 2.6 * (1 - 0.3 * dragon.lift), 1);
    shadow.material.opacity = 1 - 0.5 * dragon.lift;

    if (flight) {
      flight.t = Math.min(1, flight.t + dt / 1.1);
      const k = THREE.MathUtils.smootherstep(flight.t, 0, 1);
      const { from, to } = flight;
      controls.target.lerpVectors(flight.fromTarget, CENTRE, k);
      controls.target.y += followed * k;
      camera.position.setFromSphericalCoords(
        THREE.MathUtils.lerp(from.radius, to.radius, k),
        THREE.MathUtils.lerp(from.phi, to.phi, k),
        THREE.MathUtils.lerp(from.theta, to.theta, k)).add(controls.target);
      camera.lookAt(controls.target);
      if (flight.t === 1) flight = null;
    } else {
      controls.update(dt);
    }
    renderer.render(scene, camera);
    document.body.classList.add('live'); // swaps the still picture for the 3D view
  });

  // Small hook used to drive the viewer from scripts.
  window.viewer = {
    setMode(next) { cancelIntro(); held = false; setMode(next); },
    seek(next, gait) {
      cancelIntro();
      held = true;
      setMode(next);
      dragon.seek(next, gait);
      floor.update(dragon.walking, dragon.travelled);
    },
    look(azimuth, elevation, zoom = 1, x = CENTRE.x, y = CENTRE.y) {
      cancelIntro();
      flight = null;
      controls.target.set(x, y + followed, 0);
      place(azimuth, elevation, fitDistance() / zoom);
    },
    poke: () => dragon.poke(),
    exportModel,
  };
}

setUpDrawing(); // not part of main, so it works even where the 3D view cannot
main().catch((error) => {
  console.error(error);
  document.getElementById('note').textContent =
    `This is a still picture, because the 3D view could not start: ${error.message}`;
});
