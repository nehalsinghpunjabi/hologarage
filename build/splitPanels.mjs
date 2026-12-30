/**
 * Cuts the opening panels — doors, hood, engine cover — out of the merged body meshes.
 *
 * The source asset merges the whole body by material, so "the paint" is one mesh. But the panels are
 * still separate shells inside it: no triangle joins a door to the car. `agera.panels.json` lists which
 * triangles belong to which panel, and this moves them, with exactly the vertices they use, into meshes
 * of their own. Nothing is re-modelled; every vertex is copied bit for bit.
 *
 * Each panel becomes a group at the scene root, with its origin on its hinge and its axes along the
 * car's (x left, y up, z forward), so opening it is a plain rotation.
 *
 * Usage: node build/splitPanels.mjs <adapted.glb> <output.glb>
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [, , sourcePath, outputPath] = process.argv;
if (!sourcePath || !outputPath) {
  console.error('usage: node build/splitPanels.mjs <adapted.glb> <output.glb>');
  process.exit(1);
}

/** Hinge points in metres on the real car: origin at its centre on the ground, z forward. */
const HINGES = {
  doorDriver: [0.85, 0.55, 0.5],
  doorPassenger: [-0.85, 0.55, 0.5],
  hood: [0, 0.56, 1.98],
  engineCover: [0, 0.55, -2.0],
};

const file = readFileSync(sourcePath);
if (file.readUInt32LE(0) !== 0x46546c67) throw new Error('Not a GLB file');
const jsonLength = file.readUInt32LE(12);
const gltf = JSON.parse(file.toString('utf8', 20, 20 + jsonLength));
const bin = file.subarray(28 + jsonLength);
const manifest = JSON.parse(readFileSync(new URL('./agera.panels.json', import.meta.url), 'utf8'));

if (gltf.nodes.some((node) => node.name in HINGES)) throw new Error('Panels are already split');

/* --- reading ------------------------------------------------------------------------------ */

const BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** An accessor's elements packed tightly, whatever stride they were stored with. */
function packed(index) {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  const size = BYTES[accessor.componentType] * WIDTH[accessor.type];
  const stride = view.byteStride ?? size;
  const base = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const out = Buffer.alloc(size * accessor.count);
  for (let i = 0; i < accessor.count; i++) {
    bin.copy(out, i * size, base + i * stride, base + i * stride + size);
  }
  return { data: out, size, accessor };
}

function readIndices(index) {
  const { data, size, accessor } = packed(index);
  return Uint32Array.from({ length: accessor.count }, (_, i) =>
    size === 4 ? data.readUInt32LE(i * 4) : size === 2 ? data.readUInt16LE(i * 2) : data[i],
  );
}

/* --- writing: every accessor is repacked, so vertices moved out leave no dead bytes behind --- */

const contents = gltf.accessors.map((_, i) => packed(i).data);

function addAccessor(template, data, count, extra = {}) {
  const { componentType, type, normalized } = template;
  gltf.accessors.push({ componentType, type, count, ...(normalized && { normalized }), ...extra });
  contents.push(data);
  return gltf.accessors.length - 1;
}

/** A primitive holding only `triangles` of `source`, and only the vertices those use. */
function extract(source, indices, triangles) {
  const remap = new Map();
  const next = new Uint32Array(triangles.length * 3);
  triangles.forEach((t, i) => {
    for (let corner = 0; corner < 3; corner++) {
      const vertex = indices[t * 3 + corner];
      if (!remap.has(vertex)) remap.set(vertex, remap.size);
      next[i * 3 + corner] = remap.get(vertex);
    }
  });

  const attributes = {};
  for (const [name, index] of Object.entries(source.attributes)) {
    const { data, size, accessor } = packed(index);
    const out = Buffer.alloc(remap.size * size);
    for (const [from, to] of remap) data.copy(out, to * size, from * size, (from + 1) * size);
    const extra = {};
    if (name === 'POSITION') {
      extra.min = [Infinity, Infinity, Infinity];
      extra.max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < remap.size * 3; i++) {
        const value = out.readFloatLE(i * 4);
        extra.min[i % 3] = Math.min(extra.min[i % 3], value);
        extra.max[i % 3] = Math.max(extra.max[i % 3], value);
      }
    }
    attributes[name] = addAccessor(accessor, out, remap.size, extra);
  }
  return {
    ...source,
    attributes,
    indices: addAccessor(
      { componentType: 5125, type: 'SCALAR' },
      Buffer.from(next.buffer),
      next.length,
    ),
  };
}

/* --- transforms (column-major) --------------------------------------------------------------- */

const parentOf = new Map();
gltf.nodes.forEach((node, i) => node.children?.forEach((child) => parentOf.set(child, i)));

function multiply(a, b) {
  return Array.from({ length: 16 }, (_, i) => {
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += a[k * 4 + (i % 4)] * b[Math.floor(i / 4) * 4 + k];
    return sum;
  });
}

function local({
  matrix,
  translation: t = [0, 0, 0],
  rotation = [0, 0, 0, 1],
  scale: s = [1, 1, 1],
}) {
  if (matrix) return matrix;
  const [x, y, z, w] = rotation;
  // prettier-ignore
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    ...t, 1,
  ];
}

function world(index) {
  let matrix = local(gltf.nodes[index]);
  for (let p = parentOf.get(index); p !== undefined; p = parentOf.get(p)) {
    matrix = multiply(local(gltf.nodes[p]), matrix);
  }
  return matrix;
}

/* The car's bounds, to turn hinge positions in real metres into model units. */
const low = [Infinity, Infinity, Infinity];
const high = [-Infinity, -Infinity, -Infinity];
gltf.nodes.forEach((node, i) => {
  if (node.mesh === undefined) return;
  const m = world(i);
  for (const primitive of gltf.meshes[node.mesh].primitives) {
    const { data, accessor } = packed(primitive.attributes.POSITION);
    for (let v = 0; v < accessor.count; v++) {
      const [x, y, z] = [0, 4, 8].map((offset) => data.readFloatLE(v * 12 + offset));
      for (let a = 0; a < 3; a++) {
        const value = m[a] * x + m[a + 4] * y + m[a + 8] * z + m[a + 12];
        low[a] = Math.min(low[a], value);
        high[a] = Math.max(high[a], value);
      }
    }
  }
});
const unitsPerMetre = Math.max(...high.map((value, a) => value - low[a])) / manifest.length;
const ground = [(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2];

/* --- splitting --------------------------------------------------------------------------------- */

const scene = gltf.scenes[gltf.scene ?? 0];
const groups = Object.fromEntries(
  Object.entries(HINGES).map(([name, hinge]) => {
    const translation = hinge.map((value, a) => ground[a] + value * unitsPerMetre);
    gltf.nodes.push({ name, translation, children: [] });
    scene.nodes.push(gltf.nodes.length - 1);
    return [name, { node: gltf.nodes.at(-1), translation, triangles: 0 }];
  }),
);

for (const [name, panels] of Object.entries(manifest.meshes)) {
  const index = gltf.nodes.findIndex((node) => node.name === name && node.mesh !== undefined);
  if (index < 0) throw new Error(`${name} not found; the manifest is for a different model`);
  const node = gltf.nodes[index];
  const mesh = gltf.meshes[node.mesh];
  if (mesh.primitives.length !== 1) throw new Error(`${name} has several primitives`);
  const [primitive] = mesh.primitives;
  const indices = readIndices(primitive.indices);
  const matrix = world(index);
  const taken = new Set();

  for (const [panel, runs] of Object.entries(panels)) {
    const triangles = [];
    for (let r = 0; r < runs.length; r += 2) {
      for (let t = runs[r]; t < runs[r] + runs[r + 1]; t++) triangles.push(t);
    }
    for (const t of triangles) {
      if (taken.has(t) || t * 3 >= indices.length) throw new Error(`${name}: bad triangle ${t}`);
      taken.add(t);
    }
    const { node: group, translation } = groups[panel];
    const placed = [...matrix];
    for (let a = 0; a < 3; a++) placed[12 + a] -= translation[a];
    gltf.meshes.push({
      name: `${panel}:${name}`,
      primitives: [extract(primitive, indices, triangles)],
    });
    gltf.nodes.push({ name: `${panel}:mesh`, mesh: gltf.meshes.length - 1, matrix: placed });
    group.children.push(gltf.nodes.length - 1);
    groups[panel].triangles += triangles.length;
  }

  const rest = [];
  for (let t = 0; t < indices.length / 3; t++) if (!taken.has(t)) rest.push(t);
  gltf.meshes.push({ name: mesh.name, primitives: [extract(primitive, indices, rest)] });
  node.mesh = gltf.meshes.length - 1;
}

/* --- repacking ----------------------------------------------------------------------------------- */

const used = new Set();
const liveMeshes = new Map();
const meshes = [];
for (const node of gltf.nodes) {
  if (node.mesh === undefined) continue;
  if (!liveMeshes.has(node.mesh)) {
    liveMeshes.set(node.mesh, meshes.length);
    meshes.push(gltf.meshes[node.mesh]);
  }
  node.mesh = liveMeshes.get(node.mesh);
}
gltf.meshes = meshes;
for (const { primitives } of meshes) {
  for (const { attributes, indices, targets } of primitives) {
    if (targets) throw new Error('Morph targets are not supported');
    for (const accessor of [...Object.values(attributes), indices]) used.add(accessor);
  }
}
if (gltf.animations?.length || gltf.skins?.length) throw new Error('Animated models not supported');

const chunks = [];
let length = 0;
const views = [];
function append(data) {
  const offset = length;
  chunks.push(data);
  length += data.length;
  const pad = (4 - (length % 4)) % 4;
  if (pad) chunks.push(Buffer.alloc(pad));
  length += pad;
  return offset;
}

const indexAccessors = new Set(meshes.flatMap((m) => m.primitives.map((p) => p.indices)));
const byFormat = new Map();
for (const i of used) {
  const { componentType, type } = gltf.accessors[i];
  const key = `${indexAccessors.has(i) ? 'index' : 'vertex'}|${componentType}|${type}`;
  byFormat.set(key, [...(byFormat.get(key) ?? []), i]);
}
const renumbered = new Map();
const accessors = [];
for (const [key, members] of byFormat) {
  const [kind, componentType, type] = key.split('|');
  const size = BYTES[componentType] * WIDTH[type];
  if (kind === 'vertex' && size % 4) throw new Error(`Unaligned vertex format ${key}`);
  const byteOffset = length;
  for (const i of members) {
    renumbered.set(i, accessors.length);
    const at = append(contents[i]) - byteOffset;
    accessors.push({ ...gltf.accessors[i], bufferView: views.length, byteOffset: at });
  }
  views.push({
    buffer: 0,
    byteOffset,
    byteLength: length - byteOffset,
    ...(kind === 'vertex' ? { byteStride: size, target: 34962 } : { target: 34963 }),
  });
}
for (const { primitives } of meshes) {
  for (const primitive of primitives) {
    primitive.indices = renumbered.get(primitive.indices);
    for (const name of Object.keys(primitive.attributes)) {
      primitive.attributes[name] = renumbered.get(primitive.attributes[name]);
    }
  }
}
for (const image of gltf.images ?? []) {
  if (image.bufferView === undefined) continue;
  const { byteOffset = 0, byteLength } = gltf.bufferViews[image.bufferView];
  const data = bin.subarray(byteOffset, byteOffset + byteLength);
  views.push({ buffer: 0, byteOffset: append(data), byteLength });
  image.bufferView = views.length - 1;
}
gltf.accessors = accessors;
gltf.bufferViews = views;
gltf.buffers = [{ byteLength: length }];

const json = Buffer.from(JSON.stringify(gltf));
const jsonPad = Buffer.alloc((4 - (json.length % 4)) % 4, 0x20);
const header = Buffer.alloc(20);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + json.length + jsonPad.length + length, 8);
header.writeUInt32LE(json.length + jsonPad.length, 12);
header.writeUInt32LE(0x4e4f534a, 16);
const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(length, 0);
binHeader.writeUInt32LE(0x004e4942, 4);
writeFileSync(outputPath, Buffer.concat([header, json, jsonPad, binHeader, ...chunks]));

for (const [name, { triangles, node }] of Object.entries(groups)) {
  console.log(
    `${name.padEnd(14)} ${String(triangles).padStart(6)} triangles, ${node.children.length} meshes`,
  );
}
console.log(
  `${(file.length / 1e6).toFixed(1)} MB in, ${((28 + json.length + length) / 1e6).toFixed(1)} MB out`,
);
