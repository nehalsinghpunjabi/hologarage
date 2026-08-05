/**
 * Offline vehicle adapter (Milestone 8).
 *
 * Restructures a Sketchfab-style GLB into the semantic node layout the runtime `PartResolver`
 * expects, and bakes a correct pivot into each articulated group.
 *
 * ## Why this runs offline rather than at load time
 *
 * The source asset has 1,333 nodes and 660 meshes with Maya-generated `polySurfaceN` names.
 * Clustering those at runtime would cost far more than B-8's 3 s asset budget allows and would
 * repeat identical work on every page load. Doing it once, offline, leaves the runtime resolver
 * doing nothing but name lookups.
 *
 * ## Why the binary chunk is never touched
 *
 * This is a pure JSON transform: it creates group nodes and reparents existing ones. Vertex data,
 * UVs, normals, tangents, vertex colours, materials, textures and their compression all pass
 * through **byte for byte**. Nothing is decimated, re-baked or re-encoded, so there is no way for
 * this step to degrade visual quality.
 *
 * ## Pivots
 *
 * A reparented node keeps its world placement because its baked local matrix is
 * `translate(-groupOrigin) · worldMatrix(node)`. The group itself sits at the cluster centroid,
 * so rotating the group spins the wheel about its own axle rather than about the car's origin.
 *
 * Usage: node build/adaptVehicle.mjs <source.glb> <output.glb>
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [, , sourcePath, outputPath] = process.argv;
if (!sourcePath || !outputPath) {
  console.error('usage: node build/adaptVehicle.mjs <source.glb> <output.glb>');
  process.exit(1);
}

/* --- GLB container ------------------------------------------------------------------- */

const buf = readFileSync(sourcePath);
if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('Not a GLB file');

let offset = 12;
let gltf = null;
let binChunk = null;
while (offset < buf.length) {
  const length = buf.readUInt32LE(offset);
  const type = buf.readUInt32LE(offset + 4);
  const body = buf.subarray(offset + 8, offset + 8 + length);
  if (type === 0x4e4f534a) gltf = JSON.parse(new TextDecoder().decode(body));
  if (type === 0x004e4942) binChunk = Buffer.from(body);
  offset += 8 + length + ((4 - (length % 4)) % 4);
}
if (!gltf || !binChunk) throw new Error('GLB missing JSON or BIN chunk');

/* --- accessors and transforms ---------------------------------------------------------- */

const COMPONENT = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const COMPONENTS_PER = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readAccessor(index) {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  const Ctor = COMPONENT[accessor.componentType];
  const base = binChunk.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  return new Ctor(binChunk.buffer, base, accessor.count * COMPONENTS_PER[accessor.type]);
}

const parentOf = new Map();
gltf.nodes.forEach((node, i) => (node.children ?? []).forEach((c) => parentOf.set(c, i)));

function localMatrix(node) {
  if (node.matrix) return node.matrix;
  const t = node.translation ?? [0, 0, 0];
  const r = node.rotation ?? [0, 0, 0, 1];
  const s = node.scale ?? [1, 1, 1];
  const [x, y, z, w] = r;
  const x2 = x + x,
    y2 = y + y,
    z2 = z + z;
  const xx = x * x2,
    xy = x * y2,
    xz = x * z2;
  const yy = y * y2,
    yz = y * z2,
    zz = z * z2;
  const wx = w * x2,
    wy = w * y2,
    wz = w * z2;
  return [
    (1 - (yy + zz)) * s[0],
    (xy + wz) * s[0],
    (xz - wy) * s[0],
    0,
    (xy - wz) * s[1],
    (1 - (xx + zz)) * s[1],
    (yz + wx) * s[1],
    0,
    (xz + wy) * s[2],
    (yz - wx) * s[2],
    (1 - (xx + yy)) * s[2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ];
}

function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

function worldMatrix(index) {
  let m = localMatrix(gltf.nodes[index]);
  let p = parentOf.get(index);
  while (p !== undefined) {
    m = multiply(localMatrix(gltf.nodes[p]), m);
    p = parentOf.get(p);
  }
  return m;
}

const transform = (m, x, y, z) => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];

/**
 * Inverse of an affine 4×4 (column-major, no projective row).
 *
 * Reparenting has to express a node's placement **relative to its new parent**, not in world
 * space: the group is attached under `RootNode`, which itself carries the Sketchfab Y-up and
 * unit-conversion matrices. Baking world matrices directly would apply that ancestor chain a
 * second time — which showed up as the wheels sitting 0.4 mm high.
 */
function invertAffine(m) {
  const a = m[0],
    b = m[1],
    c = m[2];
  const d = m[4],
    e = m[5],
    f = m[6];
  const g2 = m[8],
    h = m[9],
    i = m[10];

  const A = e * i - f * h;
  const B = -(d * i - f * g2);
  const C = d * h - e * g2;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-20) throw new Error('Non-invertible node transform');
  const inv = 1 / det;

  const r = [
    A * inv,
    -(b * i - c * h) * inv,
    (b * f - c * e) * inv,
    0,
    B * inv,
    (a * i - c * g2) * inv,
    -(a * f - c * d) * inv,
    0,
    C * inv,
    -(a * h - b * g2) * inv,
    (a * e - b * d) * inv,
    0,
    0,
    0,
    0,
    1,
  ];
  const tx = m[12],
    ty = m[13],
    tz = m[14];
  r[12] = -(r[0] * tx + r[4] * ty + r[8] * tz);
  r[13] = -(r[1] * tx + r[5] * ty + r[9] * tz);
  r[14] = -(r[2] * tx + r[6] * ty + r[10] * tz);
  return r;
}

/* --- world bounds per mesh node -------------------------------------------------------- */

const bounds = new Map();
const globalMin = [Infinity, Infinity, Infinity];
const globalMax = [-Infinity, -Infinity, -Infinity];

gltf.nodes.forEach((node, i) => {
  if (node.mesh === undefined) return;
  const world = worldMatrix(i);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const prim of gltf.meshes[node.mesh].primitives ?? []) {
    const positions = readAccessor(prim.attributes.POSITION);
    for (let v = 0; v < positions.length; v += 3) {
      const p = transform(world, positions[v], positions[v + 1], positions[v + 2]);
      for (let a = 0; a < 3; a++) {
        if (p[a] < min[a]) min[a] = p[a];
        if (p[a] > max[a]) max[a] = p[a];
      }
    }
  }
  bounds.set(i, { min, max });
  for (let a = 0; a < 3; a++) {
    if (min[a] < globalMin[a]) globalMin[a] = min[a];
    if (max[a] > globalMax[a]) globalMax[a] = max[a];
  }
});

const modelCentre = [0, 1, 2].map((a) => (globalMin[a] + globalMax[a]) / 2);
const modelSize = [0, 1, 2].map((a) => globalMax[a] - globalMin[a]);
const modelLength = Math.max(...modelSize);

/* --- helpers ---------------------------------------------------------------------------- */

function findNode(name) {
  for (let i = 0; i < gltf.nodes.length; i++) if (gltf.nodes[i].name === name) return i;
  return -1;
}

function meshDescendants(root) {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const i = stack.pop();
    if (gltf.nodes[i].mesh !== undefined) out.push(i);
    for (const c of gltf.nodes[i].children ?? []) stack.push(c);
  }
  return out;
}

function detach(index) {
  const parent = parentOf.get(index);
  if (parent === undefined) return;
  const siblings = gltf.nodes[parent].children ?? [];
  const at = siblings.indexOf(index);
  if (at >= 0) siblings.splice(at, 1);
  parentOf.delete(index);
}

/**
 * Creates a group at `origin` and moves `members` into it, baking each member's world matrix
 * relative to that origin so nothing shifts on screen.
 */
function regroup(name, members, origin, attachTo) {
  /* Everything is expressed in the attach target's local space, so the ancestor chain above it
     is applied exactly once. */
  const toLocal = invertAffine(worldMatrix(attachTo));
  const localByMember = new Map(members.map((m) => [m, multiply(toLocal, worldMatrix(m))]));
  const localOrigin = transform(toLocal, origin[0], origin[1], origin[2]);

  const groupIndex = gltf.nodes.length;
  gltf.nodes.push({ name, translation: [...localOrigin], children: [] });

  for (const member of members) {
    detach(member);
    const local = localByMember.get(member);
    /* translate(-origin) · local — the group's translation puts it back. */
    const baked = [...local];
    baked[12] -= localOrigin[0];
    baked[13] -= localOrigin[1];
    baked[14] -= localOrigin[2];

    const node = gltf.nodes[member];
    delete node.translation;
    delete node.rotation;
    delete node.scale;
    node.matrix = baked;

    gltf.nodes[groupIndex].children.push(member);
    parentOf.set(member, groupIndex);
  }

  gltf.nodes[attachTo].children ??= [];
  gltf.nodes[attachTo].children.push(groupIndex);
  parentOf.set(groupIndex, attachTo);
  return groupIndex;
}

/** Splits mesh nodes into the four plan-view quadrants of the car. */
function quadrants(members) {
  const groups = { frontLeft: [], frontRight: [], rearLeft: [], rearRight: [] };
  for (const i of members) {
    const b = bounds.get(i);
    if (!b) continue;
    const cx = (b.min[0] + b.max[0]) / 2 - modelCentre[0];
    const cz = (b.min[2] + b.max[2]) / 2 - modelCentre[2];
    const key = (cz > 0 ? 'front' : 'rear') + (cx > 0 ? 'Right' : 'Left');
    groups[key].push(i);
  }
  return groups;
}

function centroidOf(members) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const i of members) {
    const b = bounds.get(i);
    if (!b) continue;
    for (let a = 0; a < 3; a++) {
      if (b.min[a] < min[a]) min[a] = b.min[a];
      if (b.max[a] > max[a]) max[a] = b.max[a];
    }
  }
  return [0, 1, 2].map((a) => (min[a] + max[a]) / 2);
}

/* --- adaptation ------------------------------------------------------------------------- */

const rootNode = findNode('RootNode');
if (rootNode === -1) throw new Error('RootNode not found; asset layout is unexpected');

const report = { source: sourcePath, groups: [], skipped: [] };

const WHEEL_NAMES = {
  frontLeft: 'wheelFrontLeft',
  frontRight: 'wheelFrontRight',
  rearLeft: 'wheelRearLeft',
  rearRight: 'wheelRearRight',
};
const CALIPER_NAMES = {
  frontLeft: 'caliperFrontLeft',
  frontRight: 'caliperFrontRight',
  rearLeft: 'caliperRearLeft',
  rearRight: 'caliperRearRight',
};

for (const [sourceGroup, names] of [
  ['Wheel1A_3D', WHEEL_NAMES],
  ['Common', CALIPER_NAMES],
]) {
  const root = findNode(sourceGroup);
  if (root === -1) {
    report.skipped.push(`${sourceGroup} (not found)`);
    continue;
  }

  const members = meshDescendants(root);
  const split = quadrants(members);

  for (const [quadrant, partName] of Object.entries(names)) {
    const nodes = split[quadrant];
    if (!nodes.length) {
      report.skipped.push(`${partName} (empty quadrant)`);
      continue;
    }
    const origin = centroidOf(nodes);
    regroup(partName, nodes, origin, rootNode);
    report.groups.push({
      part: partName,
      nodes: nodes.length,
      pivot: origin.map((v) => Number(v.toFixed(6))),
      pivotNormalized: origin.map((v, a) =>
        Number(((v - modelCentre[a]) / modelLength).toFixed(4)),
      ),
    });
  }
}

/* The remaining body meshes become the selection target for vehicle rotation (FR-SEL-2). */
const bodyRoot = findNode('Body_lodA');
if (bodyRoot !== -1) gltf.nodes[bodyRoot].name = 'body';
const paintRoot = findNode('body:Kit1_Paint_Geo_lodABody_lodA');
if (paintRoot !== -1) gltf.nodes[paintRoot].name = 'bodyPaint';

/* Lights remain one node: front and rear share a mesh and can only be separated by splitting
   geometry, which this JSON-only transform deliberately does not do. */
const lightNode = findNode('Light_Geo_lodA');
if (lightNode !== -1) gltf.nodes[lightNode].name = 'lights';

gltf.asset = gltf.asset ?? {};
gltf.asset.extras = {
  ...(gltf.asset.extras ?? {}),
  hologarage: {
    adapted: true,
    adapterVersion: 1,
    sourceGenerator: gltf.asset.generator ?? 'unknown',
    modelLength: Number(modelLength.toFixed(6)),
    groups: report.groups.map((g) => g.part),
  },
};

/* --- write ------------------------------------------------------------------------------ */

const jsonText = JSON.stringify(gltf);
const jsonBuf = Buffer.from(jsonText, 'utf8');
const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
const binPad = (4 - (binChunk.length % 4)) % 4;

const total = 12 + 8 + jsonBuf.length + jsonPad + 8 + binChunk.length + binPad;
const out = Buffer.alloc(total);
let cursor = 0;
out.writeUInt32LE(0x46546c67, cursor);
cursor += 4;
out.writeUInt32LE(2, cursor);
cursor += 4;
out.writeUInt32LE(total, cursor);
cursor += 4;

out.writeUInt32LE(jsonBuf.length + jsonPad, cursor);
cursor += 4;
out.writeUInt32LE(0x4e4f534a, cursor);
cursor += 4;
jsonBuf.copy(out, cursor);
cursor += jsonBuf.length;
for (let i = 0; i < jsonPad; i++) out[cursor++] = 0x20;

out.writeUInt32LE(binChunk.length + binPad, cursor);
cursor += 4;
out.writeUInt32LE(0x004e4942, cursor);
cursor += 4;
binChunk.copy(out, cursor);
cursor += binChunk.length;
for (let i = 0; i < binPad; i++) out[cursor++] = 0x00;

writeFileSync(outputPath, out);

console.log('Vehicle adaptation complete');
console.log(`  source : ${sourcePath} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
console.log(`  output : ${outputPath} (${(out.length / 1024 / 1024).toFixed(2)} MB)`);
console.log(
  `  BIN chunk unchanged: ${binChunk.length === buf.length - jsonBuf.length ? 'byte-identical' : `${binChunk.length} bytes carried through`}`,
);
console.log(`  model length: ${modelLength.toFixed(4)} world units`);
console.log('\n  groups created:');
for (const g of report.groups) {
  console.log(
    `    ${g.part.padEnd(18)} ${String(g.nodes).padStart(4)} nodes  pivot(normalized)=(${g.pivotNormalized.join(', ')})`,
  );
}
if (report.skipped.length) console.log(`\n  skipped: ${report.skipped.join(', ')}`);
