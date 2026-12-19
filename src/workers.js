// A small pool of module workers for procedural generation. Jobs wait in a priority queue and
// each worker takes one at a time, so urgent work (what the first frame needs) is never stuck
// behind background meshing. runJob() falls back to the main thread when workers are unavailable.
let pool = null, nextId = 1;
const queue = [];
const running = new Map();

function pump() {
  for (const w of pool) {
    if (w.job || !queue.length) continue;
    let bi = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].prio > queue[bi].prio) bi = i;
    const job = queue.splice(bi, 1)[0];
    w.job = job;
    running.set(job.id, job);
    try { w.postMessage({ id: job.id, kind: job.kind, data: job.data }); }
    catch (e) { console.warn('worker post:', e.message); w.job = null; running.delete(job.id); job.fallback(); }
  }
}

function getPool() {
  if (pool !== null) return pool;
  pool = [];
  try {
    if (typeof Worker === 'undefined') return pool;
    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w.job = null;
      w.onmessage = (e) => {
        const { id, result, error } = e.data;
        const job = running.get(id);
        w.job = null;
        if (job) {
          running.delete(id);
          if (error) { console.warn('worker:', error); job.fallback(); }
          else job.resolve(result);
        }
        pump();
      };
      w.onerror = (e) => {
        e.preventDefault?.();
        pool = pool.filter((x) => x !== w);
        const job = w.job;
        w.job = null;
        if (job) { running.delete(job.id); job.fallback(); }
        if (!pool.length) while (queue.length) queue.shift().fallback();
        else pump();
      };
      pool.push(w);
    }
  } catch (e) { pool = []; }
  return pool;
}

// kind: 'mesh' | 'tex'; local() computes the same result on this thread; higher prio runs first.
export function runJob(kind, data, local, prio = 0) {
  const ws = getPool();
  if (!ws.length) return Promise.resolve().then(local);
  return new Promise((resolve) => {
    queue.push({ id: nextId++, kind, data, prio, resolve, fallback: () => resolve(local()) });
    pump();
  });
}
