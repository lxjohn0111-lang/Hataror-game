// Loads the sculpted car and character models (public/models, made by tools/process-models.mjs).
// Each model is fetched once; geometry is shared by every vehicle or person built from it.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { G } from './core.js';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();
const pending = new Map();
let texScale = 1;

// phones get half-size model textures
export function setModelTextureScale(s) { texScale = s; }

function shrink(tex) {
  const img = tex.image;
  if (texScale >= 1 || !img || !img.width) return;
  const w = Math.max(256, Math.round(img.width * texScale)), h = Math.max(256, Math.round(img.height * texScale));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  if (img.close) img.close();
  tex.image = c;
  tex.needsUpdate = true;
}

// Bake each node's transform (incl. mesh quantization) into float positions so every part
// lives in the model's own frame with identity transforms.
function prepare(gltf) {
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const parts = {};
  const v = new THREE.Vector3();
  const textures = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry, p = g.attributes.position;
    const out = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; }
    g.setAttribute('position', new THREE.BufferAttribute(out, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const m = o.material;
    for (const k of ['map', 'roughnessMap', 'metalnessMap']) if (m[k]) textures.add(m[k]);
    // a node with one primitive is the mesh itself; several become a group of meshes
    const node = o.parent && o.parent !== root ? o.parent.name : o.name;
    (parts[node] ||= []).push({ geometry: g, material: m });
  });
  const aniso = G.engine ? Math.min(4, G.engine.renderer.capabilities.getMaxAnisotropy()) : 1;
  for (const t of textures) { shrink(t); t.anisotropy = aniso; }
  return { parts, info: root.userData, textures };
}

// Hosts that cannot serve .glb files get the same bytes as base64 text (models/<name>.glb.txt).
async function fetchModel(name) {
  const url = `models/${name}.glb`;
  try {
    return await loader.loadAsync(url);
  } catch (e) {
    const res = await fetch(url + '.txt');
    if (!res.ok) throw e;
    const bin = atob((await res.text()).trim());
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return loader.parseAsync(buf.buffer, '');
  }
}

export function loadModel(name) {
  if (cache.has(name)) return Promise.resolve(cache.get(name));
  if (!pending.has(name)) {
    pending.set(name, fetchModel(name).then((gltf) => {
      const m = prepare(gltf);
      cache.set(name, m);
      pending.delete(name);
      return m;
    }));
  }
  return pending.get(name);
}

export const modelLoaded = (name) => cache.has(name);
export const getModel = (name) => cache.get(name);
