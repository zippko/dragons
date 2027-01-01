// The leg skeleton, and one continuous hide over body and legs. Surfaces near a
// hip or shoulder are moved onto a smooth union of leg and body, then weighted to
// the bones by where they are, so the parts stay joined however the legs move.
import * as THREE from 'three';
import { LEGS, joints } from './gait.js';
import { Tube } from './geometry.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const FILLET = 0.22; // width of the blend where a leg grows out of the body
const MIDDLE = -0.3; // x that separates the front legs from the back legs
const BONES = ['Leg', 'Shin', 'Foot', 'Toes']; // hip to paw

const smoothMin = (a, b) => {
  const h = Math.max(FILLET - Math.abs(a - b), 0) / FILLET;
  return Math.min(a, b) - h * h * FILLET * 0.25;
};

// Signed distance to a tube up to arc length `end`, negative inside. `hit`, if
// given, receives the arc length and angle of the nearest point.
function distanceTo(tube, end, count) {
  const nodes = Array.from({ length: count + 1 }, (_, i) => {
    const s = (end * i) / count;
    return { s, ...tube.frame(s) };
  });
  return (p, hit) => {
    let best = Infinity;
    let k = 0;
    let t = 0;
    for (let i = 0; i < count; i++) {
      const a = nodes[i].C;
      const b = nodes[i + 1].C;
      const x = b.x - a.x;
      const y = b.y - a.y;
      const z = b.z - a.z;
      const at = clamp(((p.x - a.x) * x + (p.y - a.y) * y + (p.z - a.z) * z) / (x * x + y * y + z * z), 0, 1);
      const d = (p.x - a.x - x * at) ** 2 + (p.y - a.y - y * at) ** 2 + (p.z - a.z - z * at) ** 2;
      if (d < best) [best, k, t] = [d, i, at];
    }
    const a = nodes[k];
    const b = nodes[k + 1];
    const x = p.x - lerp(a.C.x, b.C.x, t);
    const y = p.y - lerp(a.C.y, b.C.y, t);
    const z = p.z - lerp(a.C.z, b.C.z, t);
    const up = x * a.N.x + y * a.N.y + z * a.N.z;
    const side = (x * a.B.x + y * a.B.y + z * a.B.z) / tube.squash;
    const past = t === 0 || t === 1 ? x * a.T.x + y * a.T.y + z * a.T.z : 0;
    const s = lerp(a.s, b.s, t);
    const phi = Math.atan2(side, up);
    if (hit) Object.assign(hit, { s, phi });
    return Math.hypot(up, side, past) - lerp(a.r, b.r, t) - tube.swell(s, phi);
  };
}

export function createRig(spine, parent) {
  const base = new THREE.Bone();
  base.name = 'Rig';
  parent.add(base);
  const bones = [base];

  const legs = LEGS.map((leg) => {
    const tube = Tube.traced(leg.points);
    const arcAt = (i) => tube.samples[Math.round((i / (leg.points.length - 1)) * (tube.samples.length - 1))].s;
    const rest = joints(leg);
    const at = [0, 2, 4, 5].map((i, j) => new THREE.Vector3(rest[j][0], rest[j][1], leg.points[i][3]));
    let above = base;
    let from = new THREE.Vector3();
    const chain = BONES.map((part, j) => {
      const bone = new THREE.Bone();
      bone.name = `${part} ${leg.name}`;
      bone.position.copy(at[j]).sub(from);
      above.add(bone);
      above = bone;
      from = at[j];
      return bone;
    });
    const first = bones.length;
    bones.push(...chain);
    return {
      ...leg, tube, first, bones: chain, joints: at, knee: arcAt(2), ankle: arcAt(4),
      distance: distanceTo(tube, tube.length, 30),
    };
  });
  parent.updateWorldMatrix(true, true);
  const skeleton = new THREE.Skeleton(bones);

  const body = distanceTo(spine, spine.length * 0.72, 72);
  const pairAt = (x) => legs.filter((leg) => leg.front === x < MIDDLE);
  const nearLeg = (p) => Math.abs(p.x - (p.x < MIDDLE ? -1.4 : 0.9)) < 1.2;

  // Moves vertices from their own surface (the body's, or `own` leg's) onto the
  // joined one, keeping each at the same height above it.
  function conform(positions, own, sink = 0) {
    const p = new THREE.Vector3();
    const slope = new THREE.Vector3();
    const mine = own ? own.distance : body;
    for (let i = 0; i < positions.length; i += 3) {
      p.fromArray(positions, i);
      if (!nearLeg(p)) continue;
      const [a, b] = pairAt(p.x);
      const joined = (q) => smoothMin(body(q), Math.min(a.distance(q), b.distance(q)));
      const height = mine(p);
      const gap = height - joined(p);
      // Untouched if far from the joint, or buried deep inside the other part.
      if (gap < 0.002 || gap > FILLET || height > 0.2) continue;
      for (let step = 0; step < 4; step++) {
        const off = joined(p) - height + sink;
        if (Math.abs(off) < 0.002) break;
        for (const axis of ['x', 'y', 'z']) {
          const was = p[axis];
          p[axis] = was + 0.006;
          const up = joined(p);
          p[axis] = was - 0.006;
          slope[axis] = (up - joined(p)) / 0.012;
          p[axis] = was;
        }
        p.addScaledVector(slope, -off / Math.max(slope.lengthSq(), 0.25));
      }
      p.toArray(positions, i);
    }
  }

  // Is this point of one part covered by the other? Used to drop hidden feathers.
  // Body feathers stay a little way into a leg, or the top of the hip shows bare.
  const legCovers = (p) => nearLeg(p) && pairAt(p.x).some((leg) => leg.distance(p) < body(p) - 0.07);
  const covered = (p, own) => body(p) < own.distance(p) - 0.02
    || pairAt(p.x).some((leg) => leg.name !== own.name && leg.distance(p) < own.distance(p) - 0.02);

  // Bone weights depend only on position, so parts that touch move as one. A
  // leg's own surfaces follow that leg alone.
  function weigh(geometry, own) {
    const position = geometry.attributes.position;
    const index = new Uint16Array(position.count * 4);
    const weight = new Float32Array(position.count * 4);
    const p = new THREE.Vector3();
    const hit = {};
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i);
      const found = [];
      if (nearLeg(p)) {
        const pair = own ? [own] : pairAt(p.x);
        const nearShare = smoothstep(p.z, -0.22, 0.22); // near and far legs meet under the chest
        for (const leg of pair) {
          const share = own ? 1 : leg.points[0][3] > 0 ? nearShare : 1 - nearShare;
          if (!share) continue;
          const d = leg.distance(p, hit);
          if (d > 0.34) continue;
          const pull = share * (1 - smoothstep(d, 0.08, 0.34)) * smoothstep(body(p) - d, -0.24, 0.24)
            * smoothstep(hit.s, 0, leg.knee * 0.9);
          const shin = smoothstep(hit.s, leg.knee - 0.22, leg.knee + 0.22);
          const foot = smoothstep(hit.s, leg.ankle - 0.14, leg.ankle + 0.14);
          found.push([leg.first, pull * (1 - shin)], [leg.first + 1, pull * shin * (1 - foot)], [leg.first + 2, pull * shin * foot]);
        }
      }
      found.sort((a, b) => b[1] - a[1]);
      let left = 1;
      for (let k = 0; k < 3 && k < found.length; k++) {
        index[i * 4 + k + 1] = found[k][0];
        weight[i * 4 + k + 1] = found[k][1];
        left -= found[k][1];
      }
      weight[i * 4] = left; // the rest stays with the body
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
  }

  function skin(geometry, material, group, name, own) {
    weigh(geometry, own);
    const mesh = new THREE.SkinnedMesh(geometry, material);
    // Taps test the resting shape: skinning triangles on the CPU is slow on a phone.
    // Both overrides are needed, as SkinnedMesh skins inside getVertexAttribute.
    mesh.raycast = THREE.Mesh.prototype.raycast;
    mesh.getVertexAttribute = THREE.Mesh.prototype.getVertexAttribute;
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    mesh.updateWorldMatrix(true, false);
    mesh.bind(skeleton, mesh.matrixWorld);
    return mesh;
  }

  return { legs, conform, covered, legCovers, skin };
}

// A copy without the skeleton's skin weights, in the resting pose, for the .glb.
export function unrigged(node) {
  let copy;
  if (node.isSkinnedMesh) {
    const geometry = node.geometry.clone();
    geometry.deleteAttribute('skinIndex');
    geometry.deleteAttribute('skinWeight');
    copy = new THREE.Mesh(geometry, node.material);
    THREE.Object3D.prototype.copy.call(copy, node, false); // name and transform
  } else {
    copy = node.clone(false);
  }
  for (const child of node.children) copy.add(unrigged(child));
  return copy;
}
