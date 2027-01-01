import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const Q = new URLSearchParams(location.search);
const variant = Q.get('v') || 'art';
const isStill = Q.get('still') === '1';

/* ---------- measured constants: every number here has a source in spec.md ---------- */
const SPEC = {
  matched: {
    keyAz: -42, keyEl: 46, keyK: 5150, keyI: 1.00,
    fillAz: 75, fillEl: 18, fillK: 6800, fillStops: 2.1,
    rimAz: 168, rimEl: 52, rimK: 5600, rimStops: -0.3,
    env: 1.0, exposure: 1.0, bg: 0xdfd8cb, dof: 0.0012, bgDim: 1.0
  },
  art: {
    keyAz: -50, keyEl: 52, keyK: 5600, keyI: 1.00,
    fillAz: 82, fillEl: 12, fillK: 7600, fillStops: 4.5,
    rimAz: 172, rimEl: 58, rimK: 5000, rimStops: -1.2,
    env: 1.8, exposure: 0.92, bg: 0x07080a, dof: 0.0017, bgDim: 0.0
  },
  default: { env: 0, exposure: 1.0, bg: 0x1a1a1a, dof: 0.0 }
}[variant] || {};

/* ---------- colour temperature -> linear RGB ---------- */
function kelvin(k) {
  const t = k / 100; let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); b = 255; }
  const c = new THREE.Color(Math.min(r, 255) / 255, Math.min(g, 255) / 255, Math.min(b, 255) / 255);
  c.convertSRGBToLinear();
  return c;
}
const dirFrom = (az, el) => {
  const a = az * Math.PI / 180, e = el * Math.PI / 180;
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
};

/* ---------- studio environment: two softboxes in a graded box ---------- */
function buildEnv(sp, renderer) {
  const envScene = new THREE.Scene();
  const dim = sp.bgDim;
  // graded backdrop sphere
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0.0, variant === 'matched' ? '#6f6a60' : '#1a1d21');
  g.addColorStop(0.55, variant === 'matched' ? '#413d37' : '#0a0b0d');
  g.addColorStop(1.0, variant === 'matched' ? '#9c968a' : '#040506');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const domeMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide });
  domeMat.color.multiplyScalar(variant === 'art' ? 0.10 : 0.45);
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(12, 32, 24), domeMat);
  envScene.add(sphere);

  const softbox = (az, el, k, intensity, w, h, dist) => {
    const m = new THREE.MeshBasicMaterial({ color: kelvin(k).multiplyScalar(intensity), side: THREE.DoubleSide });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    p.position.copy(dirFrom(az, el).multiplyScalar(dist));
    p.lookAt(0, 0, 0);
    envScene.add(p);
  };
  softbox(sp.keyAz, sp.keyEl, sp.keyK, 40.0 * sp.keyI, 2.2, 1.5, 6);
  softbox(sp.fillAz, sp.fillEl, sp.fillK, 40.0 / Math.pow(2, sp.fillStops), 2.6, 1.8, 6);
  softbox(sp.rimAz, sp.rimEl, sp.rimK, 40.0 / Math.pow(2, sp.rimStops), 0.9, 2.6, 6);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.02, 0.1, 40);
  pmrem.dispose();
  return rt.texture;
}

/* ---------- a roughness map so metal is not a mirror of nothing ---------- */
function roughnessMap(seed = 7) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  const img = x.createImageData(256, 256);
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 256 * 256; i++) {
    const v = 150 + (rnd() - 0.5) * 90 + (rnd() < 0.02 ? 60 : 0);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6);
  return t;
}
const ROUGH = roughnessMap();

/* ---------- materials: colour read off the clinic's own photograph ---------- */
const MAT = {
  steel: () => new THREE.MeshPhysicalMaterial({ color: 0xc8ccd1, metalness: 1.0, roughness: 0.24, roughnessMap: ROUGH, envMapIntensity: 1.0 }),
  mirror: () => new THREE.MeshPhysicalMaterial({ color: 0xe9edf0, metalness: 1.0, roughness: 0.02, envMapIntensity: 1.0 }),
  brass: () => new THREE.MeshPhysicalMaterial({ color: 0x9c8558, metalness: 1.0, roughness: 0.34, roughnessMap: ROUGH, envMapIntensity: 1.0 }),
  glass: () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.06, transmission: 1.0, thickness: 0.012, ior: 1.52, transparent: true, envMapIntensity: 1.0 }),
  paper: () => new THREE.MeshPhysicalMaterial({ color: 0xf1ece3, metalness: 0, roughness: 0.88, envMapIntensity: 1.0 }),
  blue: () => new THREE.MeshPhysicalMaterial({ color: 0x8fb9cc, metalness: 0, roughness: 0.55, envMapIntensity: 1.0 }),
  gold: () => new THREE.MeshPhysicalMaterial({ color: 0xc9a44e, metalness: 1.0, roughness: 0.34, envMapIntensity: 1.0 })
};

function addTube(parent, pts, radius, mat, tubular = 96) {
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, tubular, radius, 14, false);
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}

function buildObjects(root) {
  const g = new THREE.Group(); root.add(g);
  const steel = MAT.steel(), mirrorM = MAT.mirror(), brass = MAT.brass(), glass = MAT.glass(), paper = MAT.paper(), blue = MAT.blue(), gold = MAT.gold();

  // table
  const tableMat = variant === 'art'
    ? new THREE.MeshPhysicalMaterial({ color: 0x16181a, metalness: 0.0, roughness: 0.55, envMapIntensity: 1.0 })
    : paper;
  const table = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), tableMat);
  table.rotation.x = -Math.PI / 2; table.receiveShadow = true; root.add(table);

  // glass dish: lathe profile, open top
  const pts = [];
  pts.push(new THREE.Vector2(0.0, 0.0));
  pts.push(new THREE.Vector2(0.062, 0.0));
  pts.push(new THREE.Vector2(0.070, 0.002));
  pts.push(new THREE.Vector2(0.072, 0.022));
  pts.push(new THREE.Vector2(0.068, 0.023));
  pts.push(new THREE.Vector2(0.066, 0.004));
  pts.push(new THREE.Vector2(0.058, 0.003));
  const dish = new THREE.Mesh(new THREE.LatheGeometry(pts, 96), glass);
  dish.position.set(0.010, 0.0, 0.012); dish.castShadow = true; dish.receiveShadow = true; g.add(dish);

  // endodontic files inside the dish
  const fileGeo = new THREE.CylinderGeometry(0.0009, 0.0009, 0.030, 6);
  for (let i = 0; i < 22; i++) {
    const m = new THREE.Mesh(fileGeo, i % 3 ? steel : gold);
    const a = (i / 22) * Math.PI * 2 + 0.4, r = 0.012 + Math.random() * 0.035;
    m.position.set(0.010 + Math.cos(a) * r, 0.004 + Math.random() * 0.004, 0.012 + Math.sin(a) * r);
    m.rotation.set(Math.PI / 2 + (Math.random() - 0.5) * 0.5, Math.random() * Math.PI, Math.random() * 0.7);
    m.castShadow = true; g.add(m);
  }

  // forceps: two arms + rings + hinge, lying across the dish
  const forceps = new THREE.Group();
  for (const side of [-1, 1]) {
    addTube(forceps, [
      [-0.085, 0.0, side * 0.020], [-0.045, 0.004, side * 0.016], [-0.005, 0.010, side * 0.008],
      [0.030, 0.012, side * 0.001], [0.062, 0.010, side * -0.002], [0.085, 0.006, side * -0.004]
    ], 0.0026, steel);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0030, 16, 48), steel);
    ring.position.set(-0.098, 0.0, side * 0.022); ring.rotation.y = Math.PI / 2; ring.rotation.x = 0.12 * side;
    ring.castShadow = true; forceps.add(ring);
  }
  const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.012, 24), steel);
  hinge.rotation.z = Math.PI / 2; hinge.position.set(-0.005, 0.011, 0); hinge.castShadow = true; forceps.add(hinge);
  forceps.position.set(0.012, 0.020, 0.014); forceps.rotation.y = 0.38; forceps.rotation.z = -0.06;
  g.add(forceps);

  // dental mirror: handle + bezel + mirror face, leaning
  const mirror = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0026, 0.115, 24), steel);
  handle.rotation.z = Math.PI / 2; handle.position.x = -0.045; handle.castShadow = true; mirror.add(handle);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.030, 16), steel);
  neck.rotation.z = Math.PI / 2.6; neck.position.set(0.012, 0.006, 0); neck.castShadow = true; mirror.add(neck);
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.004, 64), steel);
  bezel.rotation.x = Math.PI / 2; bezel.position.set(0.030, 0.014, 0); bezel.castShadow = true; mirror.add(bezel);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.0165, 64), mirrorM);
  face.position.set(0.030, 0.014, 0.0022); mirror.add(face);
  mirror.position.set(0.058, 0.030, -0.048); mirror.rotation.set(-0.62, -0.42, 0.10);
  g.add(mirror);

  // probe: lathe shaft with knurl rings + fine tip
  const prof = [];
  prof.push(new THREE.Vector2(0.0, -0.070));
  prof.push(new THREE.Vector2(0.0022, -0.068));
  for (let i = 0; i <= 10; i++) { const t = i / 10; prof.push(new THREE.Vector2(0.0024 + (i % 2) * 0.0004, -0.055 + t * 0.075)); }
  prof.push(new THREE.Vector2(0.0030, 0.028));
  prof.push(new THREE.Vector2(0.0011, 0.040));
  prof.push(new THREE.Vector2(0.0004, 0.052));
  const probe = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), steel);
  probe.rotation.z = Math.PI / 2; probe.rotation.y = -0.5; probe.position.set(-0.055, 0.004, 0.062);
  probe.castShadow = true; g.add(probe);

  // brass lid
  const lidPts = [new THREE.Vector2(0, 0), new THREE.Vector2(0.050, 0), new THREE.Vector2(0.054, 0.003),
    new THREE.Vector2(0.054, 0.012), new THREE.Vector2(0.050, 0.014), new THREE.Vector2(0.047, 0.011),
    new THREE.Vector2(0.047, 0.003), new THREE.Vector2(0, 0.002)];
  const lid = new THREE.Mesh(new THREE.LatheGeometry(lidPts, 64), brass);
  lid.position.set(-0.125, 0.002, 0.028); lid.rotation.y = 0.6; lid.castShadow = true; lid.receiveShadow = true; g.add(lid);

  // blue tray with a few files
  const tray = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.010, 0.055), blue);
  tray.position.set(0.098, 0.005, 0.078); tray.rotation.y = -0.25; tray.castShadow = true; tray.receiveShadow = true; g.add(tray);
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(fileGeo, i % 2 ? gold : steel);
    m.position.set(0.078 + (i % 4) * 0.012, 0.012, 0.066 + Math.floor(i / 4) * 0.014);
    m.rotation.set(Math.PI / 2, 0.2 + i * 0.05, 0.1); m.castShadow = true; g.add(m);
  }
  return g;
}

/* ---------- renderer ---------- */
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const HOST = isStill ? null : (document.getElementById('scene') || document.body);
const W = isStill ? Number(Q.get('w') || 1440) : (HOST.clientWidth || window.innerWidth);
const H = isStill ? Number(Q.get('h') || 900) : (HOST.clientHeight || window.innerHeight);
renderer.setSize(W, H);
renderer.shadowMap.enabled = variant !== 'default';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = variant === 'default' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = SPEC.exposure;
renderer.outputColorSpace = THREE.SRGBColorSpace;
HOST ? HOST.appendChild(renderer.domElement) : document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
{
  const bc = document.createElement('canvas'); bc.width = 8; bc.height = 256;
  const bx = bc.getContext('2d');
  const grd = bx.createLinearGradient(0, 0, 0, 256);
  if (variant === 'matched') { grd.addColorStop(0, '#c9c2b4'); grd.addColorStop(0.62, '#efeade'); grd.addColorStop(1, '#fbf8f2'); }
  else if (variant === 'art') { grd.addColorStop(0, '#0a0b0d'); grd.addColorStop(0.7, '#101215'); grd.addColorStop(1, '#050607'); }
  else { grd.addColorStop(0, '#1a1a1a'); grd.addColorStop(1, '#141414'); }
  bx.fillStyle = grd; bx.fillRect(0, 0, 8, 256);
  const bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace;
  scene.background = bt;
}

const SHOT = Q.get('shot') || 'wide';
const SHOTS = {
  wide: { target: new THREE.Vector3(-0.004, 0.014, 0.020), az: -24, el: variant === 'art' ? 26 : 34, d: 0.52, fov: 32 },
  hero: { target: new THREE.Vector3(0.050, 0.028, -0.042), az: -30, el: 18, d: 0.235, fov: 30 },
  mid:  { target: new THREE.Vector3(0.020, 0.020, -0.005), az: -28, el: 24, d: 0.30, fov: 32 }
};
const SH = SHOTS[SHOT] || SHOTS.wide;
const camera = new THREE.PerspectiveCamera(SH.fov, W / H, 0.005, 20);
const target = SH.target;
const camPos = dirFrom(Number(Q.get('az') ?? SH.az), Number(Q.get('el') ?? SH.el)).multiplyScalar(Number(Q.get('d') ?? SH.d)).add(target);
camera.position.copy(camPos);
camera.lookAt(target);

if (variant === 'default') {
  const amb = new THREE.AmbientLight(0xffffff, 0.45); scene.add(amb);
  const d = new THREE.DirectionalLight(0xffffff, 1.0); d.position.set(0.5, 1, 0.6); scene.add(d);
} else {
  scene.environment = buildEnv(SPEC, renderer);
  // one analytic key for the cast shadow only; the light itself comes from the environment
  const spot = new THREE.SpotLight(kelvin(SPEC.keyK), Number(Q.get('sp') ?? 6), 2.6, 0.60, 0.9, 2);
  spot.position.copy(dirFrom(SPEC.keyAz, SPEC.keyEl).multiplyScalar(0.62));
  spot.target.position.copy(target);
  spot.castShadow = true;
  spot.shadow.mapSize.set(2048, 2048);
  spot.shadow.radius = 8; spot.shadow.bias = -0.0008; spot.shadow.normalBias = 0.002;
  spot.shadow.camera.near = 0.2; spot.shadow.camera.far = 2.0;
  scene.add(spot); scene.add(spot.target);
  if (variant === 'art') {
    const kick = new THREE.SpotLight(kelvin(SPEC.rimK), Number(Q.get('ki') ?? 5), 3.0, 0.7, 1.0, 2);
    kick.position.copy(dirFrom(SPEC.rimAz, SPEC.rimEl).multiplyScalar(0.75));
    kick.target.position.copy(target); scene.add(kick); scene.add(kick.target);
  }
}

buildObjects(scene);
if (variant === 'default') {
  scene.traverse(o => {
    if (o.isMesh && o.material && o.material.isMeshPhysicalMaterial) {
      o.material.roughness = 0.5; o.material.metalness = 0.5;
      o.material.transmission = 0; o.material.opacity = 1; o.material.transparent = false;
      o.material.envMapIntensity = 0; o.material.needsUpdate = true;
    }
  });
}
scene.traverse(o => { if (o.isMesh && o.material && o.material.envMapIntensity !== undefined && variant !== 'default') o.material.envMapIntensity = SPEC.env * Number(Q.get('ev') ?? 1); });

/* ---------- post: shallow depth of field, then tone map ---------- */
let composer = null;
if (variant !== 'default' && SPEC.dof > 0) {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bokeh = new BokehPass(scene, camera, { focus: camera.position.distanceTo(target), aperture: SPEC.dof, maxblur: 0.008 });
  composer.addPass(bokeh);
  const grain = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, amount: { value: variant === 'art' ? 0.055 : 0.03 }, vig: { value: variant === 'art' ? 0.55 : 0.18 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float amount; uniform float vig; varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      void main(){ vec4 c = texture2D(tDiffuse, vUv);
        vec2 d = vUv - 0.5; float v = smoothstep(0.95, 0.15, length(d));
        c.rgb *= mix(1.0, v, vig);
        float g = (hash(vUv * 1024.0 + fract(amount*97.0)) - 0.5) * amount;
        c.rgb = clamp(c.rgb + g, 0.0, 1.0);
        gl_FragColor = c; }`
  });
  composer.addPass(grain);
  composer.addPass(new OutputPass());
}

function render() {
  if (composer) composer.render(); else renderer.render(scene, camera);
  window.__ready = true;
}
render();
window.addEventListener('resize', () => {
  const w = isStill ? W : (HOST.clientWidth || window.innerWidth), h = isStill ? H : (HOST.clientHeight || window.innerHeight);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.setSize(w, h); if (composer) composer.setSize(w, h);
  render();
});
window.__scene = { scene, camera, renderer, SPEC, variant };
