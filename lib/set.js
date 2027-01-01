import * as THREE from 'three';
import { kelvin, dirFrom, roughnessMap, radialTexture, makerStamp } from './kit.js?v=8';
import { glassMaterial, liquidMaterial, dishGeometry, footGeometry, tubeGeometry, liquidGeometry, capGeometry } from './glass.js?v=8';

const ROUGH = roughnessMap(7, 6);

/* ---------- materials ---------- */
export const MAT = {
  steel: () => new THREE.MeshPhysicalMaterial({ color: 0xe8ecef, metalness: 0.82, roughness: 0.19, roughnessMap: ROUGH, envMapIntensity: 3.0 }),
  mirror: () => new THREE.MeshPhysicalMaterial({ color: 0xe9edf0, metalness: 1.0, roughness: 0.02, envMapIntensity: 1.0 }),
  brass: () => new THREE.MeshPhysicalMaterial({ color: 0x9c8558, metalness: 1.0, roughness: 0.34, roughnessMap: ROUGH, envMapIntensity: 1.0 }),
  paper: () => new THREE.MeshPhysicalMaterial({ color: 0xf1ece3, metalness: 0, roughness: 0.88, envMapIntensity: 1.0 }),
  blue: () => new THREE.MeshPhysicalMaterial({ color: 0x8fb9cc, metalness: 0, roughness: 0.55, envMapIntensity: 1.0 }),
  gold: () => new THREE.MeshPhysicalMaterial({ color: 0xc9a44e, metalness: 1.0, roughness: 0.34, envMapIntensity: 1.0 })
};

/* ---------- contact shadow ----------
   Kept, but demoted: it is now the soft ambient occlusion of a broad contact, not the
   only thing holding the objects down. Real occlusion comes from the GTAO pass. */
let CONTACT_TEX = null;
function contactTexture() {
  if (CONTACT_TEX) return CONTACT_TEX;
  CONTACT_TEX = radialTexture([[0, 'rgba(0,0,0,0.85)'], [0.45, 'rgba(0,0,0,0.42)'], [1, 'rgba(0,0,0,0)']]);
  return CONTACT_TEX;
}
export function contact(root, x, z, rx, rz, opacity = 0.8, rot = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(rx * 2, rz * 2),
    new THREE.MeshBasicMaterial({ map: contactTexture(), transparent: true, opacity, depthWrite: false, color: 0x000000 }));
  m.rotation.x = -Math.PI / 2; m.rotation.z = rot;
  m.position.set(x, 0.0006, z); m.renderOrder = 2; root.add(m);
  return m;
}

function addTube(parent, pts, radius, mat, tubular = 96, flatten = 1) {
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, tubular, radius, 18, false);
  if (flatten !== 1) {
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

/* ---------- the dental still life ---------- */
export function buildDental(root, opts = {}) {
  const g = new THREE.Group(); g.name = 'dental'; root.add(g);
  const steel = MAT.steel(), mirrorM = MAT.mirror(), brass = MAT.brass(), paper = MAT.paper(), blue = MAT.blue(), gold = MAT.gold();

  /* the dish: a solid glass bowl with a 2.6 mm wall, a 4 mm base and a rolled rim */
  const dishMat = glassMaterial({ thickness: 0.0042, ior: 1.52, dispersion: 0.42, roughness: 0.03, envMapIntensity: 1.9, attenuation: 0xcdece0, attenuationDistance: 0.075 });
  const dish = new THREE.Mesh(dishGeometry({ rOut: 0.0715, height: 0.0225, wall: 0.0026 }), dishMat);
  dish.position.set(0.010, 0.0, 0.012);
  dish.castShadow = true; dish.receiveShadow = true; g.add(dish);
  const foot = new THREE.Mesh(footGeometry({ r: 0.030, tube: 0.0032 }), dishMat);
  foot.rotation.x = Math.PI / 2; foot.position.set(0.010, 0.0032, 0.012); foot.castShadow = true; g.add(foot);
  contact(root, 0.010, 0.012, 0.082, 0.082, 0.30);

  /* endodontic files lying in the dish */
  const fileGeo = new THREE.CylinderGeometry(0.0009, 0.0009, 0.030, 6);
  for (let i = 0; i < 22; i++) {
    const m = new THREE.Mesh(fileGeo, i % 3 ? steel : gold);
    const a = (i / 22) * Math.PI * 2 + 0.4, r = 0.012 + Math.random() * 0.035;
    m.position.set(0.010 + Math.cos(a) * r, 0.0052 + Math.random() * 0.003, 0.012 + Math.sin(a) * r);
    m.rotation.set(Math.PI / 2 + (Math.random() - 0.5) * 0.5, Math.random() * Math.PI, Math.random() * 0.7);
    m.castShadow = true; g.add(m);
  }

  /* forceps: two bevelled blades, a hinge screw, a knurled grip, a maker's stamp */
  const forceps = new THREE.Group();
  for (const side of [-1, 1]) {
    const blade = makeBlade(0.150, 0.0092, 0.0030, 0.0022, steel, 0.008);
    blade.rotation.y = side * 0.055;
    blade.position.set(0.012, side * 0.0016, side * 0.0016);
    forceps.add(blade);
    for (let k = 0; k < 4; k++) {
      const kn = new THREE.Mesh(new THREE.TorusGeometry(0.0049, 0.0009, 8, 28), steel);
      kn.rotation.y = Math.PI / 2; kn.position.set(-0.058 - k * 0.0042, side * 0.0017, side * 0.0092);
      kn.castShadow = true; forceps.add(kn);
    }
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0036, 0.030, 18), steel);
    shank.rotation.z = Math.PI / 2; shank.position.set(-0.079, side * 0.0019, side * 0.0105);
    shank.castShadow = true; forceps.add(shank);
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
  const stamp = new THREE.Mesh(new THREE.PlaneGeometry(0.020, 0.0038),
    new THREE.MeshBasicMaterial({ map: makerStamp('MENNA · STAINLESS'), transparent: true, opacity: 0.5, depthWrite: false }));
  stamp.position.set(0.030, 0.0058, 0.0012); stamp.rotation.x = -Math.PI / 2; stamp.rotation.z = 0.02;
  forceps.add(stamp);
  forceps.position.set(0.012, 0.0225, 0.014); forceps.rotation.y = 0.38; forceps.rotation.z = -0.02;
  g.add(forceps);
  contact(root, -0.075, 0.028, 0.030, 0.022, 0.28, 0.4);

  /* mirror */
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
  contact(root, 0.010, -0.030, 0.045, 0.030, 0.26, -0.5);

  /* probe lying flat */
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
  contact(root, -0.052, 0.062, 0.055, 0.010, 0.30, -0.45);

  /* brass lid */
  const lidPts = [new THREE.Vector2(0, 0), new THREE.Vector2(0.050, 0), new THREE.Vector2(0.054, 0.003),
    new THREE.Vector2(0.054, 0.012), new THREE.Vector2(0.050, 0.014), new THREE.Vector2(0.047, 0.011),
    new THREE.Vector2(0.047, 0.003), new THREE.Vector2(0, 0.002)];
  const lid = new THREE.Mesh(new THREE.LatheGeometry(lidPts, 64), brass);
  lid.position.set(-0.122, 0.0, 0.026); lid.rotation.y = 0.6; lid.castShadow = true; lid.receiveShadow = true; g.add(lid);
  contact(root, -0.122, 0.026, 0.062, 0.062, 0.30);

  /* blue tray */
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
  contact(root, 0.098, 0.078, 0.055, 0.042, 0.26, -0.25);
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(fileGeo, i % 2 ? gold : steel);
    m.position.set(0.078 + (i % 4) * 0.012, 0.0112, 0.066 + Math.floor(i / 4) * 0.014);
    m.rotation.set(Math.PI / 2, 0.2 + i * 0.05, 0.1); m.castShadow = true; g.add(m);
  }

  return { group: g, mirror, dish };
}

/* ---------- the second clinic: a sample rack ---------- */
export function buildLab(root, opts = {}) {
  const g = new THREE.Group(); g.name = 'lab'; root.add(g);
  const steel = new THREE.MeshPhysicalMaterial({ color: 0xbfc3c6, metalness: 0.35, roughness: 0.52, envMapIntensity: 1.05 });

  const tubeGlass = glassMaterial({ thickness: 0.0011, ior: 1.5, dispersion: 0.30, roughness: 0.03, envMapIntensity: 2.1, attenuation: 0xd8efe6, attenuationDistance: 0.05 });
  const amber = liquidMaterial({ color: 0x7d1a06, roughness: 0.14, envMapIntensity: 1.5 });
  const serum = liquidMaterial({ color: 0xa8850f, roughness: 0.20, envMapIntensity: 1.3, sheen: 0xffd98a });

  const rack = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.126, 0.0055, 0.058), steel);
  base.position.y = 0.0028; base.castShadow = true; base.receiveShadow = true; rack.add(base);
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
  contact(root, 0.006, 0.004, 0.118, 0.056, 0.42);

  const caps = [0xc9541f, 0x8d2a6b, 0xb03518];
  for (let i = 0; i < 8; i++) {
    const x = -0.048 + i * 0.0137, z = (i % 2 ? 0.0135 : -0.0135);
    const t = new THREE.Group();
    const wall = new THREE.Mesh(tubeGeometry({ rOut: 0.0044, wall: 0.00055, height: 0.078 }), tubeGlass);
    wall.position.y = 0; t.add(wall);
    const lvl = 0.056 + ((i * 37) % 4) * 0.0042;
    const liq = new THREE.Mesh(liquidGeometry({ rIn: 0.00382, level: lvl, meniscus: 0.00125, floor: 0.0021 }), i % 3 === 1 ? serum : amber);
    t.add(liq);
    const cap = new THREE.Mesh(capGeometry({ r: 0.00475, h: 0.0058 }), new THREE.MeshPhysicalMaterial({
      color: caps[i % 3], roughness: 0.42, metalness: 0, envMapIntensity: 1.1, clearcoat: 0.6
    }));
    cap.position.y = 0.0785; t.add(cap);
    t.position.set(x, 0, z);
    t.rotation.z = (i % 2 ? 0.012 : -0.008);
    g.add(t);
  }

  /* one tube on its side in front of the rack: the meniscus is visible because the
     liquid surface is a real surface at the open end */
  const loose = new THREE.Group();
  const lw = new THREE.Mesh(tubeGeometry({ rOut: 0.0043, wall: 0.00055, height: 0.072 }), tubeGlass);
  lw.rotation.z = Math.PI / 2; loose.add(lw);
  const ll = new THREE.Mesh(liquidGeometry({ rIn: 0.00374, level: 0.044, meniscus: 0.0011, floor: 0.0020 }), amber);
  ll.rotation.z = Math.PI / 2; ll.position.x = -0.036 + 0.044; loose.add(ll);
  loose.position.set(-0.020, 0.0043, 0.049); loose.rotation.y = 0.22; g.add(loose);
  contact(root, -0.020, 0.049, 0.076, 0.012, 0.30, 0.5);

  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.014, 0.0016), steel);
  plate.position.set(0.062, 0.0072, 0.030); plate.rotation.y = -0.5; plate.castShadow = true; g.add(plate);
  const st = new THREE.Mesh(new THREE.PlaneGeometry(0.026, 0.0062),
    new THREE.MeshBasicMaterial({ map: makerStamp('SADEK · LAB'), transparent: true, opacity: 0.42, depthWrite: false }));
  st.position.set(0.0625, 0.0072, 0.0309); st.rotation.y = -0.5; g.add(st);

  return { group: g, rack };
}
