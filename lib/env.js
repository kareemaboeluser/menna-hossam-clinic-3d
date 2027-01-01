import * as THREE from 'three';
import { kelvin, dirFrom } from './kit.js?v=8';

/* The environment IS the lighting design. There are no analytic lights in the scene
   except the single shadow-casting key (which contributes almost nothing to the image).

   Three things were added this round:
   1. a floor and a horizon in the environment, so metal and glass reflect a room rather
      than a gradient;
   2. the rim panel is built as a window — a bright rectangle with mullions — so the
      reflections carry a shape that can be recognised as architecture;
   3. bounce cards below the horizon. In a real photograph the bench is the second
      largest light source in the frame: it throws light up into undersides. That is a
      direction, so it belongs in the environment, not in an added lamp. */

function panel(scene, az, el, k, intensity, w, h, dist = 6) {
  const m = new THREE.MeshBasicMaterial({ color: kelvin(k).multiplyScalar(intensity), side: THREE.DoubleSide });
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  p.position.copy(dirFrom(az, el).multiplyScalar(dist));
  p.lookAt(0, 0, 0);
  scene.add(p);
  return p;
}

/* a window: bright pane with a frame and mullions in front of it */
function windowPanel(scene, az, el, k, intensity, w, h, dist = 6) {
  const g = new THREE.Group();
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ color: kelvin(k).multiplyScalar(intensity), side: THREE.DoubleSide }));
  g.add(pane);
  const bar = new THREE.MeshBasicMaterial({ color: kelvin(k).multiplyScalar(intensity * 0.06), side: THREE.DoubleSide });
  const barW = Math.max(w * 0.03, 0.02), barH = Math.max(h * 0.025, 0.02);
  for (const u of [-0.5, 0.5]) {
    const v = new THREE.Mesh(new THREE.PlaneGeometry(barW, h), bar); v.position.set(u * w, 0, 0.001); g.add(v);
    const hbar = new THREE.Mesh(new THREE.PlaneGeometry(w, barH), bar); hbar.position.set(0, u * h, 0.001); g.add(hbar);
  }
  const mid = new THREE.Mesh(new THREE.PlaneGeometry(barW * 1.4, h), bar); g.add(mid);
  const sill = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.12, barH * 2.2), bar);
  sill.position.set(0, -h / 2, 0.001); g.add(sill);
  g.position.copy(dirFrom(az, el).multiplyScalar(dist));
  g.lookAt(0, 0, 0);
  scene.add(g);
  return g;
}

export function buildEnv(sp, renderer, opts = {}) {
  const envScene = new THREE.Scene();
  const dome = sp.dome || ['#1a1d21', '#0a0b0d', '#040506'];
  const c = document.createElement('canvas'); c.width = 8; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0.0, dome[0]); g.addColorStop(0.55, dome[1]); g.addColorStop(1.0, dome[2]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 8, 128);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const domeMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide });
  domeMat.color.multiplyScalar(sp.domeScale ?? 0.12);
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(12, 32, 24), domeMat));

  const boxes = sp.boxes || [];
  let keyI = 40;
  boxes.forEach((b, i) => {
    if (i === 0) keyI = b.i;
    // the panel the rim light comes from is built as a window
    if (i === 2) windowPanel(envScene, b.az, b.el, b.k, b.i, b.w, b.h, b.dist || 6);
    else panel(envScene, b.az, b.el, b.k, b.i, b.w, b.h, b.dist || 6);
  });

  /* ---- the floor: a dark, wide, slightly graded plane below the horizon ---- */
  const floorCanvas = document.createElement('canvas'); floorCanvas.width = floorCanvas.height = 64;
  const fx = floorCanvas.getContext('2d');
  const fg = fx.createRadialGradient(32, 32, 2, 32, 32, 46);
  fg.addColorStop(0, sp.floorBounce || '#2a2622');
  fg.addColorStop(1, '#050505');
  fx.fillStyle = fg; fx.fillRect(0, 0, 64, 64);
  const floorTex = new THREE.CanvasTexture(floorCanvas); floorTex.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 40),
    new THREE.MeshBasicMaterial({ map: floorTex, side: THREE.DoubleSide }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.15;
  envScene.add(floor);

  /* ---- bounce cards below the horizon: the bench, throwing light up ---- */
  const bounceGain = (sp.bounceGain ?? 0.05) * (sp.bounceMul ?? 1);
  const bounceK = sp.bounceK ?? 3300;
  // a broad warm card, tilted up: the whole surface of the bench
  const card = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 4.5),
    new THREE.MeshBasicMaterial({ color: kelvin(bounceK).multiplyScalar(keyI * bounceGain), side: THREE.DoubleSide }));
  card.position.set(0, -2.6, 0); card.rotation.x = -Math.PI / 2; envScene.add(card);
  // a nearer, smaller, hotter card: the bench right under the object, where bounce is strongest
  const near = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9),
    new THREE.MeshBasicMaterial({ color: kelvin(bounceK - 200).multiplyScalar(keyI * bounceGain * 0.45), side: THREE.DoubleSide }));
  near.position.set(0.15, -1.35, 0.25); near.rotation.x = -Math.PI / 2; envScene.add(near);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.02, 0.1, 40);
  pmrem.dispose();
  return rt.texture;
}

/* where the window sits in the room: the rim panel's own numbers.
   The room is not decorated independently of the light — the wall's window is the
   same object as the bright panel the reflection is built from. */
export function windowFromSpec(sp) {
  const b = (sp.boxes || [])[2];
  if (!b) return { az: 170, el: 40, k: 5600, w: 1.2, h: 2.8 };
  return { az: b.az, el: b.el, k: b.k, w: b.w, h: b.h };
}
