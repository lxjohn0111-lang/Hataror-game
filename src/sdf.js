// Mesh helpers on top of the pure SDF core: BufferGeometry output, colour parsing and
// meshing in the worker pool so heavy meshes are built off the main thread.
import * as THREE from 'three';
import { meshArrays, meshDetail } from './sdfcore.js';
import { runJob } from './workers.js';

export * from './sdfcore.js';

export function meshShape(prims, opts = {}) {
  return arraysToGeometry(meshArrays(prims, opts));
}

export function arraysToGeometry(a) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(a.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(a.normal, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(a.color, 3));
  if (a.paint) geo.setAttribute('paint', new THREE.BufferAttribute(a.paint, 1));
  if (a.skinIndex) {
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(a.skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(a.skinWeight, 4));
  }
  geo.setIndex(new THREE.BufferAttribute(a.index, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

// Build a mesh in a worker; falls back to the main thread when workers are unavailable.
export function meshAsync(prims, opts = {}, prio = 0) {
  const o = { ...opts, detail: opts.detail ?? meshDetail() };
  return runJob('mesh', { prims, opts: o }, () => meshArrays(prims, o), prio).then(arraysToGeometry);
}

export const hex = (h) => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
