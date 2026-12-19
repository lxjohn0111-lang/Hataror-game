// Renderer, post-processing (bloom + film grade), sky dome and lighting rig.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.38 },
    uGrain: { value: 0.035 },
    uSat: { value: 0.92 },
    uTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uFlash: { value: new THREE.Vector4(0, 0, 0, 0) },
    uUV: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uVignette, uGrain, uSat, uUV;
    uniform vec3 uTint; uniform vec4 uFlash; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.299,0.587,0.114));
      col = mix(vec3(l), col, uSat);
      // split tone: cool shadows, warm highlights
      col += (vec3(-0.012, 0.004, 0.02)) * (1.0 - l) + vec3(0.02, 0.008, -0.015) * l;
      col *= uTint;
      // gentle s-curve
      col = mix(col, col*col*(3.0-2.0*col), 0.25);
      vec2 d = vUv - 0.5;
      float vig = smoothstep(0.85, 0.2, length(d * vec2(1.15, 1.0)));
      col *= mix(1.0 - uVignette, 1.0, vig);
      col = mix(col, col * vec3(0.75, 0.55, 1.15), uUV * 0.25);
      col += (h(vUv * 812.0 + uTime) - 0.5) * uGrain;
      col = mix(col, uFlash.rgb, uFlash.a);
      gl_FragColor = vec4(col, c.a);
    }`,
};

export class Engine {
  // mobile: no MSAA on the HDR target, lighter defaults (see setQuality)
  constructor(container, { mobile = false } = {}) {
    this.mobile = mobile;
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    renderer.setPixelRatio(mobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.viewScene = new THREE.Scene(); // first-person viewmodel (hands/tools)
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.03, 2500);
    this.viewCamera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.01, 10);

    this.quality = 'high';
    this.setupComposer();
    this.setupLights();
    this.setupSky();
    window.addEventListener('resize', () => this.resize());
  }

  setupComposer() {
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: this.mobile ? 0 : 4 });
    this.composer = new EffectComposer(r, rt);
    this.mainPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.mainPass);
    const vp = new RenderPass(this.viewScene, this.viewCamera);
    vp.clear = false;
    vp.clearDepth = true;
    this.composer.addPass(vp);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.28, 0.55, 0.86);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
  }

  setupLights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xc4d2dc, 0x4a5236, 1.15);
    s.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -38; sc.right = 38; sc.top = 38; sc.bottom = -38; sc.near = 1; sc.far = 220;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.position.set(40, 70, -30);
    sun.target.position.set(2, 0, 2);
    s.add(sun, sun.target);
    this.sun = sun;
    this.fog = new THREE.FogExp2(0xb9c3c0, 0.0105);
    s.fog = this.fog;
  }

  setupSky() {
    const geo = new THREE.SphereGeometry(1800, 32, 16);
    this.skyUniforms = {
      uTop: { value: new THREE.Color(0x6f8fae) },
      uHorizon: { value: new THREE.Color(0xc9d2cf) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.6, -0.3).normalize() },
      uSunColor: { value: new THREE.Color(0xfff0d0) },
      uTime: { value: 0 },
      uCloud: { value: 0.55 },
    };
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `
        uniform vec3 uTop, uHorizon, uSunDir, uSunColor; uniform float uTime, uCloud; varying vec3 vDir;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -0.2, 1.0);
          vec3 col = mix(uHorizon, uTop, pow(max(h,0.0), 0.55));
          float sd = max(dot(d, uSunDir), 0.0);
          col += uSunColor * (pow(sd, 900.0) * 6.0 + pow(sd, 12.0) * 0.22);
          if (d.y > 0.0) {
            vec2 uv = d.xz / (d.y + 0.12) * 0.9 + vec2(uTime * 0.004, uTime * 0.002);
            float c = fbm(uv * 1.3);
            c = smoothstep(1.0 - uCloud, 1.0, c + 0.25);
            vec3 cc = mix(vec3(0.78,0.8,0.82), vec3(1.0), smoothstep(0.3, 0.9, fbm(uv*2.0+3.0))) ;
            cc += uSunColor * pow(sd, 6.0) * 0.25;
            col = mix(col, cc, c * smoothstep(0.0, 0.25, d.y) * 0.85);
          }
          col = mix(col, uHorizon, smoothstep(0.08, -0.05, d.y));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);
    // environment map for reflections (sky + dark ground), refreshed with time of day
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat));
    const ground = new THREE.Mesh(new THREE.CircleGeometry(3000, 24), new THREE.MeshBasicMaterial({ color: 0x3c4430 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -12;
    this.envGround = ground;
    this.envScene.add(ground);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envT = -1;
  }

  updateEnv() {
    const rt = this.pmrem.fromScene(this.envScene, 0, 1, 2000);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.5;
  }

  // timeOfDay: 0 (06:00) .. 1 (19:00); weather: 0 clear .. 1 foggy/overcast
  setTimeOfDay(t, weather = 0.3) {
    const ang = THREE.MathUtils.lerp(0.18, Math.PI - 0.25, t);
    const elev = Math.sin(ang);
    const dir = new THREE.Vector3(Math.cos(ang) * 0.8, Math.max(0.08, elev), 0.25 + Math.cos(ang) * 0.15).normalize();
    this.skyUniforms.uSunDir.value.copy(dir);
    this.sun.position.copy(dir).multiplyScalar(90).add(new THREE.Vector3(2, 0, 2));
    const evening = THREE.MathUtils.smoothstep(t, 0.72, 1.0);
    const morning = THREE.MathUtils.smoothstep(0.18, 0.0, t);
    const warm = Math.max(evening, morning * 0.7);
    const sunCol = new THREE.Color(0xfff1dc).lerp(new THREE.Color(0xffa860), warm);
    this.sun.color.copy(sunCol);
    this.sun.intensity = THREE.MathUtils.lerp(2.5, 1.2, warm) * THREE.MathUtils.lerp(1, 0.45, weather);
    this.skyUniforms.uSunColor.value.copy(sunCol);
    const top = new THREE.Color(0x6f8fae).lerp(new THREE.Color(0x3f4f72), evening * 0.8).lerp(new THREE.Color(0x8a959e), weather * 0.7);
    const hor = new THREE.Color(0xc9d2cf).lerp(new THREE.Color(0xe0b38a), warm * 0.75).lerp(new THREE.Color(0xaab3b2), weather * 0.6);
    this.skyUniforms.uTop.value.copy(top);
    this.skyUniforms.uHorizon.value.copy(hor);
    this.skyUniforms.uCloud.value = 0.45 + weather * 0.45;
    this.fog.color.copy(hor).multiplyScalar(0.92);
    this.fog.density = THREE.MathUtils.lerp(0.0075, 0.022, weather);
    this.hemi.intensity = THREE.MathUtils.lerp(1.45, 0.85, evening);
    this.hemi.color.copy(new THREE.Color(0xc4d2dc).lerp(new THREE.Color(0xe0b8a0), warm * 0.5));
    this.hemi.intensity *= 0.72;
    this.envGround.material.color.setHex(0x3c4430).multiplyScalar(1 - evening * 0.6);
    if (Math.abs(t - this.envT) > 0.025 || Math.abs(weather - (this.envW ?? -1)) > 0.08) {
      this.envT = t; this.envW = weather;
      this.updateEnv();
    }
  }

  setQuality(q) {
    this.quality = q;
    const r = this.renderer;
    const dpr = window.devicePixelRatio || 1;
    // phones have dense screens but weak GPUs: render below native resolution
    const pr = this.mobile ? { low: 0.7, medium: Math.min(dpr, 1), high: Math.min(dpr, 1.5) } : { low: 0.75, medium: 1, high: Math.min(dpr, 1.5) };
    r.setPixelRatio(pr[q] ?? 1);
    r.shadowMap.enabled = q !== 'low';
    const ms = q === 'high' && !this.mobile ? 2048 : 1024;
    this.sun.shadow.mapSize.set(ms, ms);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.bloom.enabled = q === 'high' || (q === 'medium' && !this.mobile);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.viewCamera.aspect = w / h;
    this.viewCamera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
  }

  render(time) {
    this.grade.uniforms.uTime.value = time % 100;
    this.skyUniforms.uTime.value = time;
    this.sky.position.copy(this.camera.position);
    this.composer.render();
  }
}
