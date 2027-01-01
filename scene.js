import * as THREE from 'three';
import { kelvin, dirFrom, clamp, span, lerp, verticalTexture } from './lib/kit.js?v=8';
import { buildEnv, windowFromSpec } from './lib/env.js?v=8';
import { buildRoom } from './lib/room.js?v=8';
import { buildDental, buildLab } from './lib/set.js?v=8';
import { makeShot } from './lib/shot.js?v=8';
import { makeComposer } from './lib/post.js?v=8';

const Q = new URLSearchParams(location.search);
const VARIANTS = ['art', 'matched', 'default'];
const vRaw = Q.get('v');
// an unknown ?v= must not build an empty scene: fall back to the page's own variant
const variant = VARIANTS.includes(vRaw) ? vRaw : 'art';
const isStill = Q.get('still') === '1' || !document.querySelector('.shot-track');
const FILM = Q.get('film');
const isFilm = FILM !== null && FILM !== '' && !Number.isNaN(Number(FILM));

/* ---------- measured constants: every number here has a source in the spec ---------- */
const BASE = {
  matched: {
    keyAz: -22, keyEl: 50, keyK: 5150, keyI: 1.25,
    fillAz: 64, fillEl: 14, fillK: 6800, fillStops: 1.8,
    rimAz: 168, rimEl: 52, rimK: 5600, rimStops: -0.3,
    env: 2.5, exposure: 1.0, bg: 0x8d887e, dof: 0.0012
  },
  art: {
    keyAz: -50, keyEl: 52, keyK: 5600, keyI: 1.00,
    fillAz: 82, fillEl: 12, fillK: 7600, fillStops: 4.5,
    rimAz: 172, rimEl: 58, rimK: 5000, rimStops: -1.2,
    env: 1.8, exposure: 0.92, bg: 0x07080a, dof: 0.0017
  },
  default: { env: 0, exposure: 1.0, bg: 0x1a1a1a, dof: 0.0 }
};

/* Three environments, each built to an intent rather than to a default.
   Same geometry, same camera: only this block changes the mood.
   `bounceGain` is new: how much light the bench throws back up into the undersides. */
const ENVS = {
  soft: {
    name: 'soft studio',
    dome: ['#6f6a60', '#413d37', '#9c968a'], domeScale: 0.45,
    boxes: [
      { az: -35, el: 40, k: 5100, i: 40, w: 3.4, h: 2.6 },
      { az: 70, el: 15, k: 6800, i: 40 / Math.pow(2, 2.1), w: 3.0, h: 2.2 },
      { az: 168, el: 50, k: 5600, i: 40 * 1.23, w: 1.2, h: 2.8 },
      { az: 186, el: 30, k: 6000, i: 12, w: 2.2, h: 1.4 }
    ],
    bounceGain: 0.09, bounceK: 3400, floorBounce: '#3a352d',
    env: 1.0, exposure: 0.58, bg: 0xdfd8cb, dof: 0.0012
  },
  theatre: {
    name: 'dark theatre',
    dome: ['#101216', '#070809', '#020303'], domeScale: 0.06,
    boxes: [
      { az: -62, el: 58, k: 4300, i: 60, w: 0.9, h: 0.7 },
      { az: 80, el: 10, k: 8000, i: 60 / Math.pow(2, 5.0), w: 1.6, h: 1.2 },
      { az: 176, el: 64, k: 4200, i: 60 * Math.pow(2, 1.6), w: 0.6, h: 3.2 },
      { az: 186, el: 28, k: 6000, i: 4, w: 1.6, h: 1.0 }
    ],
    bounceGain: 0.035, bounceK: 3000, floorBounce: '#241f1a',
    env: 1.6, exposure: 0.70, bg: 0x07080a, dof: 0.0017
  },
  daylight: {
    name: 'daylight window',
    dome: ['#c8d4e2', '#9fb0c4', '#e6ecf2'], domeScale: 0.8,
    boxes: [
      { az: -15, el: 32, k: 7200, i: 30, w: 5.0, h: 3.6 },
      { az: 95, el: 8, k: 5600, i: 30 / Math.pow(2, 0.9), w: 4.0, h: 2.6 },
      { az: 170, el: 40, k: 7000, i: 34 / Math.pow(2, 0.2), w: 2.0, h: 2.4 },
      { az: 186, el: 30, k: 6500, i: 14, w: 2.4, h: 1.6 }
    ],
    bounceGain: 0.13, bounceK: 5200, floorBounce: '#5a5c5e',
    env: 1.0, exposure: 0.86, bg: 0xe8edf2, dof: 0.0012
  },
  clinic: {
    name: 'lab night',
    dome: ['#161b20', '#0b0e11', '#050708'], domeScale: 0.20,
    boxes: [
      { az: -104, el: 74, k: 4100, i: 6.0, w: 1.3, h: 1.3 },
      { az: 10, el: 74, k: 4100, i: 2.4, w: 1.1, h: 1.1 },
      { az: 166, el: 20, k: 9000, i: 9.0, w: 0.90, h: 3.0 },
      { az: -86, el: 22, k: 6200, i: 5.0, w: 0.12, h: 2.4 },
      { az: 84, el: 12, k: 5200, i: 1.6, w: 2.4, h: 1.2 }
    ],
    bounceGain: 0.05, bounceK: 4200, floorBounce: '#1a1e21',
    env: 1.0, exposure: 0.90, bg: 0x0b0f12, dof: 0.0007
  }
};
const ENVKEY = Q.get('e') || null;   // the page and the strip now use the same environment: the shot opens where the strip's first frame is

const SPEC = Object.assign({}, BASE[variant] || {}, ENVKEY ? ENVS[ENVKEY] : {});
const keyOf = (sp) => sp.boxes && sp.boxes[0]
  ? { az: sp.boxes[0].az, el: sp.boxes[0].el, k: sp.boxes[0].k, i: sp.boxes[0].i }
  : { az: sp.keyAz, el: sp.keyEl, k: sp.keyK, i: 1 };

if (Q.get('bounce') === '0') SPEC.bounceMul = 0;
if (Q.get('bounce')) SPEC.bounceMul = Number(Q.get('bounce'));

const QUALITY = Q.get('q') || ((window.innerWidth < 900 || (navigator.deviceMemory || 8) < 4) ? 'low' : 'high');
const QL = QUALITY === 'low';

/* ---------- renderer ---------- */
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, QL ? 1.5 : 2));
const HOST = isStill ? null : (document.getElementById('scene') || document.body);
const W = isStill ? Number(Q.get('w') || 1440) : (HOST.clientWidth || window.innerWidth);
const H = isStill ? Number(Q.get('h') || 900) : (HOST.clientHeight || window.innerHeight);
renderer.setSize(W, H);
renderer.shadowMap.enabled = variant !== 'default';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = variant === 'default' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = SPEC.exposure * Number(Q.get('ex') ?? (variant === 'art' ? 1 : 0.72));
renderer.outputColorSpace = THREE.SRGBColorSpace;
if ('transmissionResolutionScale' in renderer) renderer.transmissionResolutionScale = QL ? 0.6 : 1.0;
HOST ? HOST.appendChild(renderer.domElement) : document.body.appendChild(renderer.domElement);

/* ---------- scene, background ---------- */
const scene = new THREE.Scene();
{
  const bc = document.createElement('canvas'); bc.width = 8; bc.height = 256;
  const bx = bc.getContext('2d');
  const grd = bx.createLinearGradient(0, 0, 0, 256);
  if (ENVKEY && SPEC.dome) { grd.addColorStop(0, SPEC.dome[0]); grd.addColorStop(0.62, SPEC.dome[1]); grd.addColorStop(1, SPEC.dome[2]); }
  else if (variant === 'matched') { grd.addColorStop(0, '#4a463f'); grd.addColorStop(0.62, '#6e695f'); grd.addColorStop(1, '#8a8479'); }
  else if (variant === 'art') { grd.addColorStop(0, '#0a0b0d'); grd.addColorStop(0.7, '#101215'); grd.addColorStop(1, '#050607'); }
  else { grd.addColorStop(0, '#1a1a1a'); grd.addColorStop(1, '#141414'); }
  bx.fillStyle = grd; bx.fillRect(0, 0, 8, 256);
  const bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace;
  scene.background = bt;
}

/* ---------- camera and the shot ---------- */
const shot = makeShot({ variant });
const START_T = isStill ? Number(Q.get('t') ?? 0) : (isFilm ? Number(FILM) : 0);
let camState = shot.at(START_T);
shot.fit(W / H, camState);

const camera = new THREE.PerspectiveCamera(camState.fov, W / H, 0.005, 30);
const TGV = (Q.get('tg') || '').split(',').map(Number);
const overrideTarget = (TGV.length === 3 && TGV.every(v => !Number.isNaN(v))) ? new THREE.Vector3(TGV[0], TGV[1], TGV[2]) : null;

function placeCamera(t) {
  const s = shot.at(t);
  shot.fit(camera.aspect, s);
  const tg = overrideTarget || s.target;
  const az = Number(Q.get('az') ?? s.az), el = Number(Q.get('el') ?? s.el), d = Number(Q.get('d') ?? s.d);
  camera.fov = Number(Q.get('fov') ?? s.fov);
  camera.updateProjectionMatrix();
  camera.position.copy(dirFrom(az, el).multiplyScalar(d).add(tg));
  camera.lookAt(tg);
  return { s, tg };
}

/* ---------- light: the environment, and one analytic key for the cast shadow only ---------- */
if (variant === 'default') {
  scene.add(new THREE.AmbientLight(0xffffff, 0.45));
  const d = new THREE.DirectionalLight(0xffffff, 1.0); d.position.set(0.5, 1, 0.6); scene.add(d);
} else {
  scene.environment = buildEnv(SPEC, renderer);
  const key = keyOf(SPEC);
  const spot = new THREE.SpotLight(kelvin(key.k), Number(Q.get('sp') ?? (Q.get('kit') === 'lab' ? 0.5 : 6)), 2.6, 0.60, 0.9, 2);
  spot.position.copy(dirFrom(key.az, key.el).multiplyScalar(0.62));
  spot.castShadow = true;
  spot.shadow.mapSize.set(2048, 2048);
  spot.shadow.radius = 8; spot.shadow.bias = -0.0008; spot.shadow.normalBias = 0.002;
  spot.shadow.camera.near = 0.2; spot.shadow.camera.far = 2.0;
  scene.add(spot); scene.add(spot.target);
  if (variant === 'art') {
    const rim = (SPEC.boxes || [])[2] || { az: SPEC.rimAz, el: SPEC.rimEl, k: SPEC.rimK };
    const kick = new THREE.SpotLight(kelvin(rim.k), Number(Q.get('ki') ?? (Q.get('kit') === 'lab' ? 2.2 : 5)), 3.0, 0.7, 1.0, 2);
    kick.position.copy(dirFrom(rim.az, rim.el).multiplyScalar(0.75));
    scene.add(kick); scene.add(kick.target);
    scene.userData.kick = kick;
  }
  if (variant === 'matched') {
    const steelKick = new THREE.SpotLight(0xffffff, Number(Q.get('sl') ?? 3.2), 1.3, 0.55, 0.9, 2);
    steelKick.position.set(0.16, 0.24, 0.20);
    steelKick.target.position.set(0.0, 0.015, 0.0);
    scene.add(steelKick); scene.add(steelKick.target);
  }
  scene.userData.spot = spot;
}

/* ---------- the set, and the room behind it ---------- */
const isLab = Q.get('kit') === 'lab';
const wantRoom = Q.get('room') !== '0' && variant !== 'matched';
const built = isLab ? buildLab(scene) : buildDental(scene);

/* a probe card: fine rules behind the set, so refraction has something to bend.
   ?probe=grid — used for the glass strip only, never in the page. */
if (Q.get('probe') === 'grid') {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#efe9dc'; x.fillRect(0, 0, 1024, 512);
  x.strokeStyle = '#12100e'; x.lineWidth = 3;
  for (let i = 0; i <= 64; i++) { const px = i * 16; x.beginPath(); x.moveTo(px, 0); x.lineTo(px, 512); x.stroke(); }
  for (let i = 0; i <= 32; i++) { const py = i * 16; x.beginPath(); x.moveTo(0, py); x.lineTo(1024, py); x.stroke(); }
  const bands = ['#b8261b', '#d98a17', '#1d6b3a', '#1a4d8f'];
  bands.forEach((col, i) => { x.fillStyle = col; x.fillRect(0, 40 + i * 30, 1024, 20); });
  x.fillStyle = '#12100e'; x.font = '700 84px system-ui, sans-serif';
  x.fillText('REFRACTION  TEST  1 : 1', 40, 470);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const card = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.13),
    new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.85, metalness: 0, envMapIntensity: 1.0 }));
  card.position.set(0.010, 0.062, -0.155);
  card.rotation.x = -0.10;
  scene.add(card);
}

if (variant === 'default') {
  scene.traverse(o => {
    if (o.isMesh && o.material && o.material.isMeshPhysicalMaterial) {
      o.material.roughness = 0.5; o.material.metalness = 0.5;
      o.material.transmission = 0; o.material.opacity = 1; o.material.transparent = false;
      o.material.envMapIntensity = 0; o.material.needsUpdate = true;
    }
  });
} else {
  scene.traverse(o => {
    if (o.isMesh && o.material && o.material.envMapIntensity !== undefined) o.material.envMapIntensity = SPEC.env * Number(Q.get('ev') ?? 1);
  });
}

/* ---------- the room, built after the environment scale so it keeps its own numbers ---------- */
if (wantRoom) {
  const win = windowFromSpec(SPEC);
  const roomG = buildRoom(scene, {
    spec: SPEC, kind: isLab ? 'lab' : 'dental', win,
    dark: variant !== 'matched',
    tableColor: isLab ? parseInt(Q.get('bcol') ?? '22262a', 16) : undefined,
    tableRoughness: isLab ? Number(Q.get('brough') ?? 0.75) : undefined
  });
  /* the room gets its own light, on its own layer: the set's key never touches the wall,
     so the wall/floor corner and the value change are lit rather than inferred. */
  const roomLight = new THREE.SpotLight(kelvin(win.k - 700), Number(Q.get('rf') ?? 4.6), 11, 1.38, 1.0, 2.2);
  roomLight.position.set(win.x * 0.3, 2.25, -0.5);
  roomLight.target.position.set(0.0, -0.74, -1.02);
  scene.add(roomLight); scene.add(roomLight.target);
  // a raking directional on the room: no falloff to fight, so the wall/floor corner has a gradient
  const roomDir = new THREE.DirectionalLight(kelvin(win.k - 500), 0.6);
  roomDir.position.set(-0.7, 1.1, -0.35);
  roomDir.target.position.set(0.2, -0.76, -1.05);
  scene.add(roomDir); scene.add(roomDir.target);
} else {
  const tableMat = variant === 'art'
    ? new THREE.MeshPhysicalMaterial({ color: 0x14161a, metalness: 0.0, roughness: 0.42, envMapIntensity: 1.0 })
    : new THREE.MeshPhysicalMaterial({ color: 0x736d63, metalness: 0, roughness: 0.86, envMapIntensity: 1.0 });
  const table = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), tableMat);
  table.rotation.x = -Math.PI / 2; table.receiveShadow = true; scene.add(table);
}


/* ---------- post ---------- */
const useAO = Q.get('ao') !== '0' && variant !== 'default' && SPEC.dof !== undefined;
const dofAmount = Number(Q.get('dof') ?? SPEC.dof ?? 0);
const post = makeComposer(renderer, scene, camera, {
  dof: dofAmount,
  ao: useAO,
  aoRadius: Number(Q.get('aor') ?? 0.022),
  aoStrength: Q.get('aos') ?? 2.6,
  aoMaxDistance: Q.get('aomd') ?? 0.85,
  aoSamples: QL ? 8 : 16,
  grainAmount: variant === 'art' ? 0.055 : 0.010,
  vignette: variant === 'art' ? 0.55 : 0.34,
  quality: QL ? 0.6 : 1,
  aoMode: Q.get('aomode') || null,
  screenSpace: Q.get('aoss') === '1'
});

/* ---------- render ---------- */
let lastCam = null;
function render(t = 0, intro = 1) {
  const { s, tg } = placeCamera(t);
  const L = shot.light(t);
  if (scene.environment) {
    scene.environmentRotation = new THREE.Euler(0, L.envRotY, 0);
  }
  const spot = scene.userData.spot, kick = scene.userData.kick;
  if (spot) spot.target.position.copy(tg);
  if (kick) kick.target.position.copy(tg);
  // the entrance: the camera arrives from slightly further out and the frame lifts
  if (intro < 1) {
    const extra = (1 - intro) * 0.30;
    camera.position.lerp(camera.position.clone().add(dirFrom(s.az, s.el).multiplyScalar(extra)), 1);
    camera.lookAt(tg);
  }
  renderer.toneMappingExposure = (SPEC.exposure * Number(Q.get('ex') ?? (variant === 'art' ? 1 : 0.72))) * L.exposureLift * lerp(0.55, 1, intro);
  if (post.bokeh) post.setFocus(camera.position.distanceTo(tg));
  post.composer.render();
  lastCam = { s, tg };
  window.__ready = true;
}

/* ---------- page: the 3D as a shot in the page ----------
   The canvas is pinned for the length of the track. Scroll position is the time axis.
   t drives the camera, the light, and the typography; nothing runs on a second clock. */
if (!isStill) {
  const track = document.querySelector('.shot-track');
  const stage = document.querySelector('.shot-stage');
  const veil = document.querySelector('.veil');
  const cardA = document.querySelectorAll('[data-card="a"] [data-p]');
  const cardB = document.querySelectorAll('[data-card="b"] [data-p]');
  const cue = document.querySelector('.cue');
  const railFill = document.querySelector('.rail-fill');
  const railMark = document.querySelector('.rail-mark');

  const setCard = (nodes, t) => nodes.forEach(el => {
    const from = Number(el.dataset.from ?? 0), to = Number(el.dataset.to ?? 1);
    el.style.setProperty('--p', span(t, from, to).toFixed(4));
  });

  // card A is fully in from the first paint: the page opens with the name on it, not with
  // an unlabelled image that only gets a title once the visitor scrolls.
  const CARD_A_HOLD = 0.22;
  const typeAt = (t) => {
    const ca = Math.max(t, CARD_A_HOLD);
    setCard(cardA, ca);
    // card A leaves the frame as the camera starts to travel
    const out = 1 - span(ca, 0.30, 0.40);
    cardA.forEach(el => el.style.setProperty('--q', out.toFixed(4)));
    setCard(cardB, t);
    if (cue) cue.style.opacity = (1 - span(t, 0.02, 0.12)).toFixed(3);
    if (railFill) railFill.style.width = (t * 100).toFixed(2) + '%';
    if (railMark) railMark.style.insetInlineStart = (t * 100).toFixed(2) + '%';
  };

  let target = 0, t = 0, introStart = performance.now(), intro = isFilm ? 1 : 0;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function readScroll() {
    if (!track) return 0;
    const total = track.offsetHeight - window.innerHeight;
    const y = -track.getBoundingClientRect().top;
    return clamp(total > 0 ? y / total : 0);
  }

  if (isFilm) { t = Number(FILM); target = t; }
  else if (reduced) { t = 0.94; target = t; }

  let dirty = true;
  const tick = () => {
    if (!isFilm && !reduced) {
      target = readScroll();
      t += (target - t) * 0.10;
      if (Math.abs(target - t) < 0.0004) t = target;
      if (intro < 1) { intro = clamp((performance.now() - introStart) / 2200); dirty = true; }
    }
    if (dirty || Math.abs(t - (window.__lastT ?? -1)) > 0.0002) {
      render(t, intro);
      // the film opens: while the entrance plays the type timeline runs too, so the
      // title lands even if nobody has scrolled yet
      typeAt(t);
      if (veil) veil.style.opacity = (1 - clamp(intro * 1.4)).toFixed(3);
      window.__lastT = t;
      dirty = false;
    }
    requestAnimationFrame(tick);
  };
  render(t, intro); typeAt(t); if (veil) veil.style.opacity = (1 - clamp(intro * 1.4)).toFixed(3);
  window.__lastT = t;
  requestAnimationFrame(tick);

  window.addEventListener('resize', () => {
    const w = HOST.clientWidth || window.innerWidth, h = HOST.clientHeight || window.innerHeight;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.setSize(w, h); post.setSize(w, h);
    window.__lastT = -1;
  });

  window.__film = {
    set(v) { t = target = Number(v); intro = 1; if (veil) veil.style.opacity = 0; render(t, 1); typeAt(t); window.__lastT = t; return t; },
    get() { return t; }
  };
} else {
  render(START_T, 1);
  window.addEventListener('resize', () => {
    const w = Number(Q.get('w') || W), h = Number(Q.get('h') || H);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.setSize(w, h); post.setSize(w, h);
    render(START_T, 1);
  });
  window.__film = { set(v) { render(Number(v), 1); return Number(v); } };
}

window.__scene = { scene, camera, renderer, SPEC, variant, post, shot, render };
