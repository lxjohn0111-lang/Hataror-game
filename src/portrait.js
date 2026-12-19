// Renders character head-and-shoulders portraits to image URLs (passport photos, wanted posters, live view).
import * as THREE from 'three';
import { G } from './core.js';
import { clamp } from './util.js';
import { Character, randomLook, otherModel } from './character.js';

let scene, cam, rt, canvas, ctx, buf;
const W = 200, H = 240;

function setup() {
  if (scene) return;
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(22, W / H, 0.05, 10);
  scene.add(new THREE.HemisphereLight(0xf2efe6, 0x6a6458, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(1.2, 2.2, 2.5);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.7);
  fill.position.set(-2, 0.5, 1.5);
  scene.add(fill);
  rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  ctx = canvas.getContext('2d');
  buf = new Uint8Array(W * H * 4);
}

// mode: 'passport' | 'live' | 'wanted'
export function portrait(ch, mode = 'passport') {
  setup();
  const r = G.engine.renderer;
  const g = ch.group;
  const parent = g.parent;
  const pos = g.position.clone(), rot = g.rotation.clone(), scl = g.scale.clone();
  const state = ch.state, handOut = ch.handOut, talk = ch.talk, reaction = ch.reaction, mood = ch.mood;
  scene.add(g);
  g.position.set(0, 0, 0);
  g.rotation.set(0, mode === 'live' ? 0.25 : 0, 0);
  g.scale.set(1, 1, 1);
  ch.setState('stand');
  ch.handOut = 0; ch.talk = 0; ch.reaction = null;
  ch.mood = mode === 'wanted' ? -0.6 : mode === 'live' ? ch.mood : 0;
  ch.blinkT = 3;
  const hy = ch.headCenter[1];
  // big sculpted heads (and hats) need the camera further back
  const dist = 0.95 * clamp(ch.headRadius / 0.13, 1, 2);
  cam.position.set(mode === 'live' ? 0.12 : 0, hy + 0.02, dist);
  cam.lookAt(0, hy - 0.05, 0);
  ch.lookTarget = cam.position.clone();
  ch._look = null;
  for (let i = 0; i < 12; i++) ch.update(0.05, cam.position);
  scene.background = new THREE.Color(mode === 'wanted' ? '#b9b6ae' : mode === 'live' ? '#7d8a86' : '#cfc6ae');
  const prevTarget = r.getRenderTarget();
  r.setRenderTarget(rt);
  r.clear();
  r.render(scene, cam);
  r.readRenderTargetPixels(rt, 0, 0, W, H, buf);
  r.setRenderTarget(prevTarget);
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const src = (H - 1 - y) * W * 4;
    img.data.set(buf.subarray(src, src + W * 4), y * W * 4);
  }
  ctx.putImageData(img, 0, 0);
  // restore
  scene.remove(g);
  if (parent) parent.add(g);
  g.position.copy(pos); g.rotation.copy(rot); g.scale.copy(scl);
  ch.setState(state); ch.handOut = handOut; ch.talk = talk; ch.reaction = reaction; ch.mood = mood;
  ch.lookTarget = null;
  return canvas.toDataURL('image/jpeg', 0.86);
}

// portrait for a look without keeping the character around
export function portraitOfLook(look, mode = 'passport') {
  const ch = new Character(look, { sync: true });
  const url = portrait(ch, mode);
  ch.dispose();
  return url;
}

export function similarLook(look, seed) {
  // a different person who could pass at a glance: same sex & age, different face
  return randomLook(seed, { female: look.female, old: look.old, hat: look.hat, model: otherModel(look, seed) });
}
