// Worker: heavy procedural work off the main thread (SDF meshes and texture pixels).
// Results are sent back as transferable typed arrays.
import { meshArrays } from './sdfcore.js';
import { genPixels } from './texgen.js';

self.onmessage = (e) => {
  const { id, kind, data } = e.data;
  try {
    if (kind === 'mesh') {
      const a = meshArrays(data.prims, data.opts);
      const transfer = [a.position.buffer, a.normal.buffer, a.color.buffer, a.index.buffer];
      if (a.paint) transfer.push(a.paint.buffer);
      if (a.skinIndex) transfer.push(a.skinIndex.buffer, a.skinWeight.buffer);
      self.postMessage({ id, result: a }, transfer);
    } else if (kind === 'tex') {
      const t = genPixels(data.name, data.args, data.scale);
      self.postMessage({ id, result: t }, t.normal ? [t.rgba.buffer, t.normal.buffer] : [t.rgba.buffer]);
    } else throw new Error('unknown job ' + kind);
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
