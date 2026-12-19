// Source models generated with Tripo (text to model, HD v3.5) and how the processing script
// fits each one to the game: orientation, scale, and the regions that become separate parts.
// All lengths are in metres in the game's vehicle frame: +Z forward, +X driver side, y up.
const Q = -Math.PI / 2; // these exports face +X: turn them to face +Z

export const CARS = {
  volna: {
    tripo: '01a28dea-3017-7bc3-b39e-aab88f35994b', rot: 0, scale: 4.6,
    axles: [{ z: 1.505, r: 0.35 }, { z: -1.222, r: 0.35 }], wheelX: 0.66,
    steer: { c: [0.4, 1.01, 0.55], r: 0.23 },
    lid: { kind: 'trunk', box: [-0.86, 0.86, 0.88, 1.25, -2.32, -1.53], ny: 0.3, hinge: [1.02, -1.53] },
    cabin: [-0.86, 0.86, 0.28, 1.12, -1.5, 0.78],
  },
  kometa: {
    tripo: '01a28df2-3d01-78ab-a86d-ef940c8a1c5c', rot: Q, scale: 2.87,
    axles: [{ z: 0.875, r: 0.295 }, { z: -0.94, r: 0.295 }], wheelX: 0.48,
    steer: { c: [0.26, 0.93, 0.29], r: 0.22 },
    lid: { kind: 'hatch', box: [-0.68, 0.68, 0.62, 1.6, -1.5, -1.17], nz: -0.25, hinge: [1.55, -1.2] },
    glass: { band: [0.95, 1.58] },
    cabin: [-0.7, 0.7, 0.2, 1.05, -1.25, 0.55],
  },
  tundra: {
    tripo: '01a28df2-2e99-7b27-ae66-0bbb7464c615', rot: Q, scale: 4.2,
    axles: [{ z: 1.38, r: 0.35 }, { z: -1.36, r: 0.35 }], wheelX: 0.58,
    steer: { c: [0.34, 0.99, 0.52], r: 0.23 },
    lid: { kind: 'hatch', box: [-0.84, 0.84, 0.6, 1.62, -2.15, -1.94], nz: -0.25, hinge: [1.56, -1.97] },
    cabin: [-0.86, 0.86, 0.25, 1.05, -2.0, 0.78],
  },
  bubo: {
    tripo: '01a28df2-51bf-77c1-a195-82feeca18492', rot: Q, scale: 4.0,
    axles: [{ z: 1.07, r: 0.33 }, { z: -1.08, r: 0.33 }], wheelX: 0.7,
    steer: { c: [0.32, 1.2, 1.25], r: 0.27 },
    lid: { kind: 'hatch', box: [-0.92, 0.92, 0.7, 2.12, -2.05, -1.86], nz: -0.25, hinge: [2.08, -1.9] },
    glass: { band: [1.18, 2.02] },
    cabin: [-1.0, 1.0, 0.4, 1.3, -1.9, 1.6],
  },
  truck: {
    tripo: '01a28df2-6c88-79c8-904c-b4f7de6310fe', rot: Q, scale: 6.0,
    axles: [{ z: 1.835, r: 0.525 }, { z: -1.23, r: 0.525 }], wheelX: 0.74,
    steer: { c: [0.45, 1.75, 1.58], r: 0.25 },
    cabin: [-1.05, 1.05, 1.0, 2.45, 0.62, 1.98],
  },
  comet: {
    tripo: '01a28df2-7b8e-7154-9163-38922efa4410', rot: Q, scale: 5.2,
    axles: [{ z: 1.695, r: 0.4 }, { z: -1.25, r: 0.4, fixed: true }], wheelX: 0.63,
    steer: { c: [0.33, 1.11, 0.5], r: 0.24 },
    cabin: [-0.88, 0.88, 0.3, 1.25, -1.05, 0.78],
  },
};

// height: standing height in metres
// Characters: joints read off front renders (x on the figure's left, +X; y up), refined
// against the mesh by the script. sh/el/wr: shoulder, elbow, wrist [x, y]; hip: [x, y];
// knee, ankle, neck: heights.
export const CHARS = {
  farmer: { tripo: '01a28dea-c8fb-77b3-b7d4-5c39f6338c21', rot: Q, height: 1.72, sh: [0.35, 1.32], el: [0.72, 1.06], wr: [0.8, 0.9], hip: [0.15, 0.55], knee: 0.3, ankle: 0.1, neck: 1.36 },
  mullet: { tripo: '01a28df2-3c51-7bd0-9217-7634f64f1673', rot: Q, height: 1.76, sh: [0.21, 1.23], el: [0.48, 1.18], wr: [0.63, 1.22], hip: [0.1, 0.82], knee: 0.46, ankle: 0.12, neck: 1.33 },
  trucker: { tripo: '01a28df2-52ae-7d55-95e5-ddebdbc9fa5e', rot: Q, height: 1.86, sh: [0.24, 1.4], el: [0.5, 1.02], wr: [0.57, 0.84], hip: [0.13, 0.8], knee: 0.45, ankle: 0.15, neck: 1.47 },
  grandpa: { tripo: '01a28df2-a441-7477-9837-aaca3fd873ae', rot: Q, height: 1.64, sh: [0.23, 1.04], el: [0.4, 0.97], wr: [0.55, 0.95], hip: [0.1, 0.45], knee: 0.25, ankle: 0.08, neck: 1.1 },
  gentleman: { tripo: '01a28df2-7b85-7a7a-8884-5e708a37417e', rot: Q, height: 1.8, sh: [0.2, 1.23], el: [0.4, 1.05], wr: [0.5, 0.9], hip: [0.08, 0.72], knee: 0.42, ankle: 0.1, neck: 1.31 },
  permgirl: { tripo: '01a28df2-b301-7866-9414-caa0d14d72b3', rot: Q, height: 1.68, sh: [0.21, 1.25], el: [0.42, 1.08], wr: [0.5, 0.94], hip: [0.1, 0.8], knee: 0.47, ankle: 0.2, neck: 1.3 },
  beretlady: { tripo: '01a28df4-ee75-74ef-8961-67230b591908', rot: Q, height: 1.7, sh: [0.17, 1.24], el: [0.33, 0.98], wr: [0.42, 0.8], hip: [0.08, 0.72], knee: 0.4, ankle: 0.1, neck: 1.29 },
  babushka: { tripo: '01a28df5-2ab6-7b72-88e3-06829123364b', rot: Q, height: 1.56, sh: [0.28, 1.05], el: [0.52, 0.95], wr: [0.64, 0.88], hip: [0.09, 0.55], knee: 0.3, ankle: 0.1, neck: 1.12 },
  guard: { tripo: '01a28df5-2183-7f2d-9e73-dabcd5dd7ccd', rot: Q, height: 1.78, sh: [0.3, 1.2], el: [0.72, 1.06], wr: [0.85, 0.93], hip: [0.17, 0.6], knee: 0.33, ankle: 0.12, neck: 1.3 },
};
