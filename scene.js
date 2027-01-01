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
const BASE = {
  matched: {
    keyAz: -42, keyEl: 46, keyK: 5150, keyI: 1.00,
    fillAz: 75, fillEl: 18, fillK: 6800, fillStops: 2.1,
    rimAz: 168, rimEl: 52, rimK: 5600, rimStops: -0.3,
    env: 1.0, exposure: 1.0, bg: 0xdfd8cb, dof: 0.0012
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
   Same geometry, same camera: only this block changes the mood. */
const ENVS = {
  soft: {  // a soft studio: one huge key, a generous fill, a quiet rim
    name: 'soft studio',
    dome: ['#6f6a60', '#413d37', '#9c968a'], domeScale: 0.45,
    boxes: [
      { az: -35, el: 40, k: 5100, i: 40, w: 3.4, h: 2.6 },
      { az: 70, el: 15, k: 6800, i: 40 / Math.pow(2, 2.1), w: 3.0, h: 2.2 },
      { az: 168, el: 50, k: 5600, i: 40 * 1.23, w: 1.2, h: 2.8 },
      { az: 186, el: 30, k: 6000, i: 12, w: 2.2, h: 1.4 }
    ],
    env: 1.0, exposure: 0.58, bg: 0xdfd8cb, dof: 0.0012
  },
  theatre: {  // a dark theatre: a small hard key, a hot warm rim, black air
    name: 'dark theatre',
    dome: ['#101216', '#070809', '#020303'], domeScale: 0.06,
    boxes: [
      { az: -62, el: 58, k: 4300, i: 60, w: 0.9, h: 0.7 },
      { az: 80, el: 10, k: 8000, i: 60 / Math.pow(2, 5.0), w: 1.6, h: 1.2 },
      { az: 176, el: 64, k: 4200, i: 60 * Math.pow(2, 1.6), w: 0.6, h: 3.2 },
      { az: 186, el: 28, k: 6000, i: 4, w: 1.6, h: 1.0 }
    ],
    env: 1.6, exposure: 0.70, bg: 0x07080a, dof: 0.0017
  },
  daylight: {  // a window: one enormous soft source, a cool sky, a warm bounce
    name: 'daylight window',
    dome: ['#c8d4e2', '#9fb0c4', '#e6ecf2'], domeScale: 0.8,
    boxes: [
      { az: -15, el: 32, k: 7200, i: 30, w: 5.0, h: 3.6 },
      { az: 95, el: 8, k: 5600, i: 30 / Math.pow(2, 0.9), w: 4.0, h: 2.6 },
      { az: 170, el: 40, k: 7000, i: 34 / Math.pow(2, 0.2), w: 2.0, h: 2.4 },
      { az: 186, el: 30, k: 6500, i: 14, w: 2.4, h: 1.6 }
    ],
    env: 1.0, exposure: 0.86, bg: 0xe8edf2, dof: 0.0012
  }  ,
  clinic: {  // a lab at night: one cold ceiling grid, one hard cool rim, black air
    name: 'lab night',
    dome: ['#161b20', '#0b0e11', '#050708'], domeScale: 0.20,
    boxes: [
      { az: -104, el: 74, k: 4100, i: 6.0, w: 1.3, h: 1.3 },
      { az: 10, el: 74, k: 4100, i: 2.4, w: 1.1, h: 1.1 },
      { az: 166, el: 20, k: 9000, i: 9.0, w: 0.90, h: 3.0 },
      { az: -86, el: 22, k: 6200, i: 5.0, w: 0.12, h: 2.4 },
      { az: 84, el: 12, k: 5200, i: 1.6, w: 2.4, h: 1.2 }
    ],
    env: 1.0, exposure: 0.90, bg: 0x0b0f12, dof: 0.0007
  }
};
const ENVKEY = Q.get('e');
const SPEC = Object.assign({}, BASE[variant] || {}, ENVKEY ? ENVS[ENVKEY] : {});
const T = Number(Q.get('t') ?? 0);            // 0..1 along the shot
const LIGHT_TRAVEL = Q.get('move') !== '0';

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
  const c = document.createElement('canvas'); c.width = 8; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  const d = sp.dome || (variant === 'matched' ? ['#6f6a60', '#413d37', '#9c968a'] : ['#1a1d21', '#0a0b0d', '#040506']);
  g.addColorStop(0.0, d[0]); g.addColorStop(0.55, d[1]); g.addColorStop(1.0, d[2]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 8, 128);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const domeMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide });
  domeMat.color.multiplyScalar(sp.domeScale ?? (variant === 'art' ? 0.10 : 0.45));
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(12, 32, 24), domeMat));

  const softbox = (az, el, k, intensity, w, h, dist = 6) => {
    const m = new THREE.MeshBasicMaterial({ color: kelvin(k).multiplyScalar(intensity), side: THREE.DoubleSide });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    p.position.copy(dirFrom(az, el).multiplyScalar(dist));
    p.lookAt(0, 0, 0);
    envScene.add(p);
  };
  if (sp.boxes) {
    for (const b of sp.boxes) softbox(b.az, b.el, b.k, b.i, b.w, b.h, b.dist || 6);
  } else {
    softbox(sp.keyAz, sp.keyEl, sp.keyK, 40.0 * sp.keyI, 2.2, 1.5, 6);
    softbox(sp.fillAz, sp.fillEl, sp.fillK, 40.0 / Math.pow(2, sp.fillStops), 2.6, 1.8, 6);
    softbox(sp.rimAz, sp.rimEl, sp.rimK, 40.0 / Math.pow(2, sp.rimStops), 0.9, 2.6, 6);
    softbox(186, 30, 6000, variant === 'art' ? 7.0 : 12.0, 2.2, 1.4, 5);
  }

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

function addTube(parent, pts, radius, mat, tubular = 96, flatten = 1) {
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, tubular, radius, 18, false);
  if (flatten !== 1) {
    // flatten across the blade's short axis so steel reads as a blade, not a wire
    const p = geo.attributes.position, n = geo.attributes.normal;
    for (let i = 0; i < p.count; i++) { p.setY(i, p.getY(i) * flatten); n.setY(i, n.getY(i) / flatten); }
    p.needsUpdate = true; n.needsUpdate = true; geo.computeVertexNormals();
  }
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}



/* ---------- a real blade: extruded profile, bevelled edges, a bend ---------- */
function makeBlade(len, w0, w1, thick, mat, bend = 0.010) {
  const sh = new THREE.Shape();
  const half0 = w0 / 2, half1 = w1 / 2;
  sh.moveTo(0, -half0);
  sh.lineTo(len * 0.62, -half1 * 1.02);
  sh.quadraticCurveTo(len * 0.92, -half1 * 0.9, len, 0);
  sh.quadraticCurveTo(len * 0.92, half1 * 0.9, len * 0.62, half1 * 1.02);
  sh.lineTo(0, half0);
  sh.quadraticCurveTo(-half0 * 0.55, 0, 0, -half0);
  const geo = new THREE.ExtrudeGeometry(sh, {
    depth: thick, bevelEnabled: true, bevelThickness: thick * 0.35,
    bevelSize: thick * 0.4, bevelSegments: 2, curveSegments: 18
  });
  geo.center();
  // bend the blade: a shallow arc, plus a slight twist toward the tip
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const u = (x / len) + 0.5;
    p.setY(i, y + bend * (u * u) - bend * 0.25);
    p.setZ(i, z + 0.0016 * Math.sin(u * Math.PI) * (y > 0 ? 1 : -1));
  }
  p.needsUpdate = true; geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

function makerStamp(text) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 512, 96);
  x.fillStyle = 'rgba(255,255,255,0.55)';
  x.font = '600 34px system-ui, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 256, 50);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ---------- contact shadow: the thing that makes objects sit on a surface ---------- */
let CONTACT_TEX = null;
function contactTexture() {
  if (CONTACT_TEX) return CONTACT_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(128, 128, 4, 128, 128, 126);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.42)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  CONTACT_TEX = new THREE.CanvasTexture(c);
  return CONTACT_TEX;
}
function contact(root, x, z, rx, rz, opacity = 0.8, rot = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(rx * 2, rz * 2),
    new THREE.MeshBasicMaterial({ map: contactTexture(), transparent: true, opacity, depthWrite: false, blending: THREE.NormalBlending, color: 0x000000 }));
  m.rotation.x = -Math.PI / 2; m.rotation.z = rot;
  m.position.set(x, 0.0006, z); m.renderOrder = 2; root.add(m);
  return m;
}


// ---------- second clinic: a sample rack instead of a dental tray ----------
function buildLab(g, root) {
  const steel = new THREE.MeshPhysicalMaterial({ color: 0xbfc3c6, metalness: 0.35, roughness: 0.52,
    envMapIntensity: 1.05 });
  // glass by alpha, not by transmission: the transmission pass samples the room behind the
  // tube and swallows whatever sits inside it, so the contents vanish. Alpha keeps them.
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x8fb2c0, metalness: 0, roughness: 0.045,
    transparent: true, opacity: 0.12, side: THREE.DoubleSide, envMapIntensity: 2.0,
    clearcoat: 1, clearcoatRoughness: 0.01, ior: 1.52 });
  const amber = new THREE.MeshPhysicalMaterial({ color: 0x4a0a04, metalness: 0, roughness: 0.18,
    transmission: 0.0, ior: 1.36, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.2 });
  const serum = new THREE.MeshPhysicalMaterial({ color: 0x8a6a12, metalness: 0, roughness: 0.2,
    transmission: 0.0, ior: 1.36, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.2 });

  const bench = new THREE.MeshPhysicalMaterial({ color: 0xe4e6e8, metalness: 0.0, roughness: 0.55,
    roughnessMap: ROUGH, envMapIntensity: 1.0 });

  // the rack: a brushed base plate, a top plate the tubes pass through, four posts
  const rack = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.126, 0.0055, 0.058), steel);
  base.position.y = 0.0028; base.castShadow = true; base.receiveShadow = true; rack.add(base);
  // the top plate has real holes: the tubes pass through them, and light does too
  const plateShape = new THREE.Shape();
  plateShape.moveTo(-0.063, -0.029); plateShape.lineTo(0.063, -0.029);
  plateShape.lineTo(0.063, 0.029); plateShape.lineTo(-0.063, 0.029); plateShape.closePath();
  for (let i = 0; i < 8; i++) {
    const hx = -0.048 + i * 0.0137, hz = (i % 2 ? 0.0135 : -0.0135);
    const hole = new THREE.Path();
    hole.absarc(hx, hz, 0.0050, 0, Math.PI * 2, true);
    plateShape.holes.push(hole);
  }
  const plateGeo = new THREE.ExtrudeGeometry(plateShape, { depth: 0.0035, bevelEnabled: true, bevelThickness: 0.0006, bevelSize: 0.0006, bevelSegments: 2, curveSegments: 24 });
  const top = new THREE.Mesh(plateGeo, steel);
  top.rotation.x = -Math.PI / 2; top.position.y = 0.0295; top.castShadow = true; top.receiveShadow = true; rack.add(top);
  for (const sx of [-0.057, 0.057]) for (const sz of [-0.0235, 0.0235]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0021, 0.0021, 0.0305, 16), steel);
    post.position.set(sx, 0.0165, sz); post.castShadow = true; rack.add(post);
  }
  rack.position.set(0.006, 0, 0.004); rack.rotation.y = -0.06;
  g.add(rack);
  contact(root, 0.006, 0.004, 0.118, 0.056, 0.95);

  // eight tubes: glass wall, a liquid column, a cap ring
  for (let i = 0; i < 8; i++) {
    const x = -0.048 + i * 0.0137, z = (i % 2 ? 0.0135 : -0.0135);
    const t = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(0.0044, 0.0044, 0.078, 28),
      Q.get('dbg') === 'liquid' ? new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.15 }) : glass);
    wall.position.y = 0.039; t.add(wall);
    const lvl = 0.056 + ((i * 37) % 4) * 0.0042;
    const liq = new THREE.Mesh(new THREE.CylinderGeometry(0.0033, 0.0033, lvl, 26), i % 3 === 1 ? serum : amber);
    const men = new THREE.Mesh(new THREE.TorusGeometry(0.0033, 0.00035, 8, 32),
      new THREE.MeshPhysicalMaterial({ color: i % 3 === 1 ? 0xd0a52a : 0xb02a14, roughness: 0.25, metalness: 0, clearcoat: 1 }));
    men.rotation.x = Math.PI / 2; men.position.y = lvl / 2 + 0.0004; liq.add(men);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0044, 0.00045, 8, 40), glass);
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.039; t.add(rim);
    liq.position.y = 0.0022 + lvl / 2; t.add(liq);
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.00455, 0.00455, 0.070, 10, 1, true, -0.42, 0.34),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
    hl.position.y = 0.038; t.add(hl);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0046, 0.0055, 24),
      new THREE.MeshPhysicalMaterial({ color: i % 3 === 1 ? 0x8d2a6b : (i % 3 === 2 ? 0xb03518 : 0xc9541f), roughness: 0.45, metalness: 0 }));
    cap.position.y = 0.0785; t.add(cap);
    t.position.set(x, 0, z);
    t.rotation.z = (i % 2 ? 0.012 : -0.008);
    t.castShadow = true;
    g.add(t);
  }

  // one tube on its side in front of the rack, spilling light along the bench
  const loose = new THREE.Group();
  const lw = new THREE.Mesh(new THREE.CylinderGeometry(0.0043, 0.0043, 0.072, 28), glass);
  lw.rotation.z = Math.PI / 2; loose.add(lw);
  const ll = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.034, 26), amber);
  ll.rotation.z = Math.PI / 2; ll.position.x = -0.014; loose.add(ll);
  loose.position.set(-0.020, 0.0043, 0.049); loose.rotation.y = 0.22; loose.castShadow = true;
  g.add(loose);
  contact(root, -0.020, 0.049, 0.076, 0.012, 0.5, 0.5);

  // a steel label plate with the lab's stamp, standing at the rack's end
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.014, 0.0016), steel);
  plate.position.set(0.062, 0.0072, 0.030); plate.rotation.y = -0.5; plate.castShadow = true; g.add(plate);
  const st = new THREE.Mesh(new THREE.PlaneGeometry(0.026, 0.0062),
    new THREE.MeshBasicMaterial({ map: makerStamp('SADEK · LAB'), transparent: true, opacity: 0.42, depthWrite: false }));
  st.position.set(0.0625, 0.0072, 0.0309); st.rotation.y = -0.5; g.add(st);
}

function buildObjects(root) {
  const g = new THREE.Group(); root.add(g);
  const steel = MAT.steel(), mirrorM = MAT.mirror(), brass = MAT.brass(), glass = MAT.glass(), paper = MAT.paper(), blue = MAT.blue(), gold = MAT.gold();

  // second clinic: a different room and a different instrument on the same spec
  if (Q.get('kit') === 'lab') {
    const benchRough = ROUGH.clone(); benchRough.needsUpdate = true; benchRough.repeat.set(26, 26);
    const benchMat = new THREE.MeshPhysicalMaterial({ color: Q.get('dbg') === 'bench' ? 0x0000ff : parseInt(Q.get('bcol') ?? '22262a', 16),
      metalness: 0.0, roughness: Number(Q.get('brough') ?? 0.75), roughnessMap: Q.get('bmap') === '1' ? benchRough : null,
      specularIntensity: Number(Q.get('bspec') ?? 0.25), envMapIntensity: 1.0 });
    const bench = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), benchMat);
    bench.rotation.x = -Math.PI / 2; bench.receiveShadow = true; root.add(bench);
    buildLab(g, root);
    return;
  }

  // the surface: paper for the matched study, dark stone for the art direction
  const tableMat = variant === 'art'
    ? new THREE.MeshPhysicalMaterial({ color: 0x14161a, metalness: 0.0, roughness: 0.42, roughnessMap: ROUGH, envMapIntensity: 1.0 })
    : new THREE.MeshPhysicalMaterial({ color: 0xd6d0c3, metalness: 0, roughness: 0.82, roughnessMap: ROUGH, envMapIntensity: 1.0 });
  const table = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), tableMat);
  table.rotation.x = -Math.PI / 2; table.receiveShadow = true; root.add(table);

  // glass dish: lathe profile, open top, sitting on the surface
  const pts = [
    new THREE.Vector2(0.0, 0.0), new THREE.Vector2(0.062, 0.0), new THREE.Vector2(0.070, 0.002),
    new THREE.Vector2(0.072, 0.021), new THREE.Vector2(0.0675, 0.0225), new THREE.Vector2(0.0655, 0.004),
    new THREE.Vector2(0.058, 0.003)
  ];
  const dishGlass = new THREE.MeshPhysicalMaterial({ color: 0xd3e6ec, metalness: 0, roughness: 0.05,
    transparent: true, opacity: 0.26, side: THREE.DoubleSide, envMapIntensity: 1.8, clearcoat: 1, clearcoatRoughness: 0.02, ior: 1.52 });
  const dish = new THREE.Mesh(new THREE.LatheGeometry(pts, 96), dishGlass);
  const foot = new THREE.Mesh(new THREE.TorusGeometry(0.030, 0.0032, 12, 64), dishGlass);
  foot.rotation.x = Math.PI / 2; foot.position.set(0.010, -0.0022, 0.012); g.add(foot);
  dish.position.set(0.010, 0.0, 0.012); dish.castShadow = true; dish.receiveShadow = true; g.add(dish);
  contact(root, 0.010, 0.012, 0.082, 0.082, 0.55);

  // endodontic files lying in the dish
  const fileGeo = new THREE.CylinderGeometry(0.0009, 0.0009, 0.030, 6);
  for (let i = 0; i < 22; i++) {
    const m = new THREE.Mesh(fileGeo, i % 3 ? steel : gold);
    const a = (i / 22) * Math.PI * 2 + 0.4, r = 0.012 + Math.random() * 0.035;
    m.position.set(0.010 + Math.cos(a) * r, 0.0035 + Math.random() * 0.003, 0.012 + Math.sin(a) * r);
    m.rotation.set(Math.PI / 2 + (Math.random() - 0.5) * 0.5, Math.random() * Math.PI, Math.random() * 0.7);
    m.castShadow = true; g.add(m);
  }

  // forceps: two bevelled blades, a hinge screw, a knurled grip, a maker's stamp
  const forceps = new THREE.Group();
  for (const side of [-1, 1]) {
    const blade = makeBlade(0.150, 0.0092, 0.0030, 0.0022, steel, 0.008);
    blade.rotation.y = side * 0.055;
    blade.position.set(0.012, side * 0.0016, side * 0.0016);
    forceps.add(blade);
    // knurled grip on the shank, not on the ring
    for (let k = 0; k < 4; k++) {
      const kn = new THREE.Mesh(new THREE.TorusGeometry(0.0049, 0.0009, 8, 28), steel);
      kn.rotation.y = Math.PI / 2; kn.position.set(-0.058 - k * 0.0042, side * 0.0017, side * 0.0092);
      kn.castShadow = true; forceps.add(kn);
    }
    // shank from the grip to the handle ring
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0036, 0.030, 18), steel);
    shank.rotation.z = Math.PI / 2; shank.position.set(-0.079, side * 0.0019, side * 0.0105);
    shank.castShadow = true; forceps.add(shank);
    // the handle ring: an oval loop lying in the instrument's own plane, angled like a real forceps handle
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0122, 0.0044, 16, 64), steel);
    ring.scale.set(1.5, 1.0, 0.72);
    ring.rotation.x = Math.PI / 2; ring.rotation.z = side * 0.17; ring.rotation.y = side * 0.06;
    ring.position.set(-0.100, side * 0.0024, side * 0.0105);
    ring.castShadow = true; forceps.add(ring);
  }
  const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.011, 32), steel);
  hinge.rotation.z = Math.PI / 2; hinge.position.set(-0.004, 0, 0); hinge.castShadow = true; forceps.add(hinge);
  for (const zz of [-0.0058, 0.0058]) {
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.0026, 0.0026, 0.0014, 24), steel);
    screw.rotation.z = Math.PI / 2; screw.position.set(-0.004, 0, zz); forceps.add(screw);
  }
  // the maker's stamp, engraved on the blade near the hinge
  const stamp = new THREE.Mesh(new THREE.PlaneGeometry(0.020, 0.0038),
    new THREE.MeshBasicMaterial({ map: makerStamp('MENNA · STAINLESS'), transparent: true, opacity: 0.5, depthWrite: false }));
  stamp.position.set(0.030, 0.0058, 0.0012); stamp.rotation.x = -Math.PI / 2; stamp.rotation.z = 0.02;
  forceps.add(stamp);
  forceps.position.set(0.012, 0.0225, 0.014); forceps.rotation.y = 0.38; forceps.rotation.z = -0.02;
  g.add(forceps);
  contact(root, -0.075, 0.028, 0.030, 0.022, 0.7, 0.4);

  // dental mirror: handle on the surface, head leaning on the dish rim, face to camera
  const mirror = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.0040, 0.0028, 0.118, 24), steel);
  handle.rotation.z = Math.PI / 2; handle.position.x = -0.046; handle.castShadow = true; mirror.add(handle);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.0019, 0.0019, 0.032, 16), steel);
  neck.rotation.z = Math.PI / 2.4; neck.position.set(0.013, 0.007, 0); neck.castShadow = true; mirror.add(neck);
  const head = new THREE.Group(); head.position.set(0.031, 0.015, 0); mirror.add(head);
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.0182, 0.0019, 14, 72), steel);
  bezel.castShadow = true; head.add(bezel);
  const backPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.0186, 0.0186, 0.0016, 64), steel);
  backPlate.rotation.x = Math.PI / 2; backPlate.position.z = -0.0022; backPlate.castShadow = true; head.add(backPlate);
  const faceMat = mirrorM.clone(); faceMat.side = THREE.DoubleSide; faceMat.roughness = 0.035;
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.0168, 64), faceMat);
  face.position.z = 0.0026; head.add(face);
  mirror.userData.head = head;
  mirror.position.set(0.052, 0.019, -0.040);
  mirror.rotation.set(-0.30, -0.55, 0.06);
  g.add(mirror);
  root.updateMatrixWorld(true);
  if (mirror.userData.head) {
    // aim the mirror so the key reflects into the camera: n = bisector(key, camera)
    const headPos = new THREE.Vector3(0.052, 0.019, -0.040);
    const toKey = dirFrom(SPEC.keyAz, SPEC.keyEl).normalize();
    const toCam = camera.position.clone().sub(headPos).normalize();
    const n = toKey.add(toCam).normalize();
    mirror.userData.head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
  }
  contact(root, 0.010, -0.030, 0.045, 0.030, 0.6, -0.5);

  // probe lying flat
  const prof = [];
  prof.push(new THREE.Vector2(0.0, -0.070));
  prof.push(new THREE.Vector2(0.0024, -0.068));
  for (let i = 0; i <= 10; i++) { const t = i / 10; prof.push(new THREE.Vector2(0.0026 + (i % 2) * 0.0004, -0.055 + t * 0.075)); }
  prof.push(new THREE.Vector2(0.0032, 0.028));
  prof.push(new THREE.Vector2(0.0012, 0.040));
  prof.push(new THREE.Vector2(0.0004, 0.052));
  const probe = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), steel);
  probe.rotation.z = Math.PI / 2; probe.rotation.y = -0.5; probe.position.set(-0.052, 0.0034, 0.062);
  probe.castShadow = true; g.add(probe);
  contact(root, -0.052, 0.062, 0.055, 0.010, 0.65, -0.45);

  // brass lid flat on the surface
  const lidPts = [new THREE.Vector2(0, 0), new THREE.Vector2(0.050, 0), new THREE.Vector2(0.054, 0.003),
    new THREE.Vector2(0.054, 0.012), new THREE.Vector2(0.050, 0.014), new THREE.Vector2(0.047, 0.011),
    new THREE.Vector2(0.047, 0.003), new THREE.Vector2(0, 0.002)];
  const lid = new THREE.Mesh(new THREE.LatheGeometry(lidPts, 64), brass);
  lid.position.set(-0.122, 0.0, 0.026); lid.rotation.y = 0.6; lid.castShadow = true; lid.receiveShadow = true; g.add(lid);
  contact(root, -0.122, 0.026, 0.062, 0.062, 0.7);

  // blue tray with a few files, resting on the surface
  const trayShape = new THREE.Shape();
  const rw = 0.0425, rh = 0.0275, rr = 0.006;
  trayShape.moveTo(-rw + rr, -rh);
  trayShape.lineTo(rw - rr, -rh); trayShape.quadraticCurveTo(rw, -rh, rw, -rh + rr);
  trayShape.lineTo(rw, rh - rr); trayShape.quadraticCurveTo(rw, rh, rw - rr, rh);
  trayShape.lineTo(-rw + rr, rh); trayShape.quadraticCurveTo(-rw, rh, -rw, rh - rr);
  trayShape.lineTo(-rw, -rh + rr); trayShape.quadraticCurveTo(-rw, -rh, -rw + rr, -rh);
  const cav = new THREE.Path();
  const iw = 0.0375, ih = 0.0225, ir = 0.005;
  cav.moveTo(-iw + ir, -ih);
  cav.lineTo(iw - ir, -ih); cav.quadraticCurveTo(iw, -ih, iw, -ih + ir);
  cav.lineTo(iw, ih - ir); cav.quadraticCurveTo(iw, ih, iw - ir, ih);
  cav.lineTo(-iw + ir, ih); cav.quadraticCurveTo(-iw, ih, -iw, ih - ir);
  cav.lineTo(-iw, -ih + ir); cav.quadraticCurveTo(-iw, -ih, -iw + ir, -ih);
  trayShape.holes.push(cav);
  const tray = new THREE.Mesh(new THREE.ExtrudeGeometry(trayShape, { depth: 0.0075, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.0012, bevelSegments: 3, curveSegments: 18 }), blue);
  tray.rotation.x = -Math.PI / 2;
  tray.position.set(0.098, 0.0075, 0.078); tray.rotation.z = 0.25; tray.castShadow = true; tray.receiveShadow = true; g.add(tray);
  const trayFloor = new THREE.Mesh(new THREE.ExtrudeGeometry((() => { const f = new THREE.Shape(); f.moveTo(-0.0355, -0.0205); f.lineTo(0.0355, -0.0205); f.lineTo(0.0355, 0.0205); f.lineTo(-0.0355, 0.0205); f.closePath(); return f; })(), { depth: 0.0012, bevelEnabled: false }), blue);
  trayFloor.rotation.x = -Math.PI / 2; trayFloor.position.set(0.098, 0.0018, 0.078); trayFloor.rotation.z = 0.25; trayFloor.receiveShadow = true; g.add(trayFloor);
  contact(root, 0.098, 0.078, 0.055, 0.042, 0.6, -0.25);
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(fileGeo, i % 2 ? gold : steel);
    m.position.set(0.078 + (i % 4) * 0.012, 0.0112, 0.066 + Math.floor(i / 4) * 0.014);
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
renderer.toneMappingExposure = SPEC.exposure * Number(Q.get('ex') ?? (variant === 'art' ? 1 : 0.58));
renderer.outputColorSpace = THREE.SRGBColorSpace;
HOST ? HOST.appendChild(renderer.domElement) : document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
{
  const bc = document.createElement('canvas'); bc.width = 8; bc.height = 256;
  const bx = bc.getContext('2d');
  const grd = bx.createLinearGradient(0, 0, 0, 256);
  if (ENVKEY && SPEC.dome) { grd.addColorStop(0, SPEC.dome[0]); grd.addColorStop(0.62, SPEC.dome[1]); grd.addColorStop(1, SPEC.dome[2]); }
  else if (variant === 'matched') { grd.addColorStop(0, '#c9c2b4'); grd.addColorStop(0.62, '#efeade'); grd.addColorStop(1, '#fbf8f2'); }
  else if (variant === 'art') { grd.addColorStop(0, '#0a0b0d'); grd.addColorStop(0.7, '#101215'); grd.addColorStop(1, '#050607'); }
  else { grd.addColorStop(0, '#1a1a1a'); grd.addColorStop(1, '#141414'); }
  bx.fillStyle = grd; bx.fillRect(0, 0, 8, 256);
  const bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace;
  if (SPEC.bg !== undefined && ENVKEY) { /* environment presets carry their own bg */ }
  scene.background = bt;
}

const SHOT = Q.get('shot') || 'wide';
const SHOTS = {
  wide: { target: new THREE.Vector3(-0.004, 0.014, 0.020), az: -24, el: variant === 'art' ? 26 : 34, d: 0.52, fov: 32 },
  hero: { target: new THREE.Vector3(0.050, 0.028, -0.042), az: -30, el: 18, d: 0.235, fov: 30 },
  mid:  { target: new THREE.Vector3(0.020, 0.020, -0.005), az: -28, el: 24, d: 0.30, fov: 32 },
  lab:  { target: new THREE.Vector3(0.006, 0.030, 0.004), az: -16, el: 24, d: 0.34, fov: 32 },
  photo:{ target: new THREE.Vector3(0.000, 0.012, 0.012), az: -8, el: 44, d: 0.44, fov: 34 }
};
const SH = Object.assign({}, SHOTS[SHOT] || SHOTS.wide);
if (Q.get('t') !== null && Q.get('t') !== undefined && Q.get('path') === '1') {
  // the shot: dolly in, drift across, settle at the end (the same three mechanisms as the 2D pages)
  const ease = (x) => x < 0.8 ? x : 0.8 + (1 - Math.pow(1 - (x - 0.8) / 0.2, 2)) * 0.2;
  const tt = ease(Math.min(1, Math.max(0, T)));
  SH.az = -34 + 24 * tt; SH.el = 34 - 14 * tt; SH.d = 0.60 - 0.20 * tt;
  SH.target = new THREE.Vector3(-0.020 + 0.050 * tt, 0.016 + 0.006 * tt, 0.020 - 0.010 * tt);
  SH.fov = 32 + 3 * tt;
}
// portrait screens: fit the whole still life across the width, not the height
{
  const aspect = W / H;
  if (aspect < 1) {
    const vfov = SH.fov * Math.PI / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const dW = 0.185 / Math.tan(hfov / 2);
    const dH = 0.115 / Math.tan(vfov / 2);
    SH.d = Math.max(dW, dH);
  }
}
const camera = new THREE.PerspectiveCamera(SH.fov, W / H, 0.005, 20);
const TGV = (Q.get('tg') || '').split(',').map(Number);
const target = (TGV.length === 3 && TGV.every(v => !Number.isNaN(v))) ? new THREE.Vector3(TGV[0], TGV[1], TGV[2]) : SH.target;
const camPos = dirFrom(Number(Q.get('az') ?? SH.az), Number(Q.get('el') ?? SH.el)).multiplyScalar(Number(Q.get('d') ?? SH.d)).add(target);
camera.position.copy(camPos);
camera.lookAt(target);

if (variant === 'default') {
  const amb = new THREE.AmbientLight(0xffffff, 0.45); scene.add(amb);
  const d = new THREE.DirectionalLight(0xffffff, 1.0); d.position.set(0.5, 1, 0.6); scene.add(d);
} else {
  scene.environment = buildEnv(SPEC, renderer);
  if (LIGHT_TRAVEL) scene.environmentRotation = new THREE.Euler(0, -0.55 * T, 0);
  // one analytic key for the cast shadow only; the light itself comes from the environment
  const spot = new THREE.SpotLight(kelvin(SPEC.keyK), Number(Q.get('sp') ?? (Q.get('kit') === 'lab' ? 0.5 : 6)), 2.6, 0.60, 0.9, 2);
  spot.position.copy(dirFrom(SPEC.keyAz, SPEC.keyEl).multiplyScalar(0.62));
  spot.target.position.copy(target);
  spot.castShadow = true;
  spot.shadow.mapSize.set(2048, 2048);
  spot.shadow.radius = 8; spot.shadow.bias = -0.0008; spot.shadow.normalBias = 0.002;
  spot.shadow.camera.near = 0.2; spot.shadow.camera.far = 2.0;
  scene.add(spot); scene.add(spot.target);
  if (variant === 'art') {
    const kick = new THREE.SpotLight(kelvin(SPEC.rimK), Number(Q.get('ki') ?? (Q.get('kit') === 'lab' ? 2.2 : 5)), 3.0, 0.7, 1.0, 2);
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
    uniforms: { tDiffuse: { value: null }, amount: { value: variant === 'art' ? 0.055 : 0.03 }, vig: { value: variant === 'art' ? 0.55 : 0.34 } },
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
