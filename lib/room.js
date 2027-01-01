import * as THREE from 'three';
import { kelvin, verticalTexture, radialTexture, clamp } from './kit.js';

/* ---------- a room, not a set ----------

   Every frame up to this round was objects on a surface with a colour gradient behind.
   A gradient has no depth: nothing can be in front of anything except the objects, and
   the eye reads the result as a product render however good the materials are.

   Two photographs set the target. In both, the space behind the subject is the same
   table continuing, a row of things standing on it out of focus, then the room's floor
   and the base of a wall. None of them is a backdrop: they are objects at three
   distances, and the depth of field is what separates them.

   So the room is built in that order:
     z  0.00  the set
     z -0.30  a row on the same bench: bottles, a towel, a steel box — 0.4 m away
     z -0.52  the bench's own far edge, so the bench has an end
     z -0.78  the floor, and the light the room throws across it
     z -1.75  the wall, with a glazed door standing on the floor and a window above
              the frame; only their lower part is in shot, which is what a photograph
              at this height does.

   The window's position and shape are the rim panel's position and shape, so the bright
   rectangle in the room and the highlight travelling on the brass are one object.
   The wall's falloff and the light on the floor are painted, not computed — listed as a
   cheat in the spec. */

const ROOM = { floorY: -0.76, backZ: -1.75, sideX: 2.2, ceilY: 2.1, tableW: 1.45, tableD: 1.06 };

export function buildRoom(root, opts = {}) {
  const { spec = {}, kind = 'dental', win = { az: 170, el: 40, k: 5600, w: 1.2, h: 2.8 }, dark = true } = opts;
  const g = new THREE.Group(); g.name = 'room'; root.add(g);

  const dental = kind !== 'lab';
  const wallCol = dental ? 0x6b665d : 0x7d8486;

  /* ---- the bench: a slab with an end, so the set has a horizon of its own ---- */
  const tableMat = new THREE.MeshPhysicalMaterial({
    color: opts.tableColor ?? (dental ? 0x1c1e22 : 0x24282c),
    metalness: 0.0, roughness: opts.tableRoughness ?? 0.74,
    roughnessMap: opts.tableRoughnessMap ?? null,
    // a matte dark laminate: the specular is there, it is just not a mirror at grazing
    specularIntensity: 0.22, envMapIntensity: 0.22
  });
  const slab = new THREE.Mesh(new THREE.BoxGeometry(ROOM.tableW, 0.042, ROOM.tableD), tableMat);
  slab.position.set(0.0, -0.021, 0.0);
  slab.receiveShadow = true; slab.castShadow = true; g.add(slab);
  // the far edge: one line of light, which is what stops a slab reading as a plane
  const edgeMat = new THREE.MeshPhysicalMaterial({ color: dental ? 0x3b3d41 : 0x4a4e52, metalness: 0.25, roughness: 0.45, envMapIntensity: 1.4 });
  const farEdge = new THREE.Mesh(new THREE.BoxGeometry(ROOM.tableW, 0.0045, 0.005), edgeMat);
  farEdge.position.set(0, -0.0035, -ROOM.tableD / 2 + 0.0025); g.add(farEdge);
  const nearEdge = farEdge.clone(); nearEdge.position.z = ROOM.tableD / 2 - 0.0025; g.add(nearEdge);

  /* ---- the floor ---- */
  const floorMat = new THREE.MeshPhysicalMaterial({
    color: dental ? 0x2e2e2f : 0x3a3d3f, metalness: 0.0, roughness: 0.66, envMapIntensity: 0.7
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, ROOM.floorY, -0.9);
  floor.receiveShadow = true; g.add(floor);

  /* ---- the back wall, with a glazed door on the floor and a window above ---- */
  const wallMap = verticalTexture([[0, '#ffffff'], [0.5, '#cfc8bc'], [1, '#6f6a62']], 8, 256);
  const wallMat = new THREE.MeshPhysicalMaterial({ color: wallCol, metalness: 0.0, roughness: 0.93, map: wallMap, envMapIntensity: 0.85 });
  const WALL = { w: 5.0, h: ROOM.ceilY - ROOM.floorY };

  const wx = clamp(Math.sin(win.az * Math.PI / 180) * 1.75, -1.2, 1.2);
  const ww = clamp(win.w * 0.70, 0.42, 1.6), wh = clamp(win.h * 0.70, 0.6, 1.8);
  const wy = clamp(1.75 * Math.tan(Math.min(win.el, 60) * Math.PI / 180) * 0.55, 0.9, 1.55);

  const wallShape = new THREE.Shape();
  wallShape.moveTo(-WALL.w / 2, 0); wallShape.lineTo(WALL.w / 2, 0);
  wallShape.lineTo(WALL.w / 2, WALL.h); wallShape.lineTo(-WALL.w / 2, WALL.h); wallShape.closePath();
  const rect = (cx, cy, w, h) => {
    const p = new THREE.Path();
    p.moveTo(cx - w / 2, cy - h / 2); p.lineTo(cx + w / 2, cy - h / 2);
    p.lineTo(cx + w / 2, cy + h / 2); p.lineTo(cx - w / 2, cy + h / 2); p.closePath();
    return p;
  };
  // wall-local y is measured from the floor
  const hy = wy - ROOM.floorY, hw = wh;
  wallShape.holes.push(rect(wx, hy, ww, hw));
  // the glazed door: from the floor up, at the other side of the frame
  const doorX = clamp(wx - 1.35, -1.9, -0.6), doorW = 0.92, doorH = 1.55;
  wallShape.holes.push(rect(doorX, doorH / 2, doorW, doorH));
  const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(wallShape, { depth: 0.09, bevelEnabled: false, curveSegments: 4 }), wallMat);
  wall.position.set(0, ROOM.floorY, ROOM.backZ);
  wall.receiveShadow = true; g.add(wall);
  const WALLF = ROOM.backZ + 0.09;

  /* skirting: a light line at the wall's base, the cheapest depth cue there is */
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(WALL.w, 0.075, 0.012),
    new THREE.MeshPhysicalMaterial({ color: dental ? 0xb4ada0 : 0xc3c8c8, roughness: 0.7, metalness: 0, envMapIntensity: 0.9 }));
  skirt.position.set(0, ROOM.floorY + 0.037, WALLF + 0.007); g.add(skirt);

  /* ---- the window: out of frame at this camera height, but its light is not ---- */
  const paneMat = new THREE.MeshBasicMaterial({ color: kelvin(win.k).multiplyScalar(0.95) });
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(ww * 0.99, wh * 0.99), paneMat);
  pane.position.set(wx, wy, ROOM.backZ + 0.05); g.add(pane);
  const band = new THREE.MeshBasicMaterial({ color: kelvin(win.k - 900).multiplyScalar(0.55), transparent: true, opacity: 0.6, depthWrite: false });
  for (const [bx, bw] of [[-ww * 0.2, ww * 0.16], [ww * 0.24, ww * 0.1]]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(bw, wh * 0.95), band);
    b.position.set(wx + bx, wy, ROOM.backZ + 0.055); g.add(b);
  }
  const frameMat = new THREE.MeshPhysicalMaterial({ color: 0x14161a, metalness: 0.2, roughness: 0.5, envMapIntensity: 1.0 });
  const barT = 0.026;
  for (const [ox, oy, bw, bh] of [
    [0, wh / 2 + barT / 2, ww + barT * 2, barT],
    [0, -wh / 2 - barT / 2, ww + barT * 2, barT],
    [-ww / 2 - barT / 2, 0, barT, wh],
    [ww / 2 + barT / 2, 0, barT, wh],
    [0, 0, barT * 0.5, wh],
    [0, wh * 0.06, ww, barT * 0.5]
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.03), frameMat);
    m.position.set(wx + ox, wy + oy, WALLF + 0.012); g.add(m);
  }
  const sill = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.16, 0.022, 0.11), frameMat);
  sill.position.set(wx, wy - wh / 2 - barT, WALLF + 0.05); g.add(sill);

  /* ---- the glazed door: the part of the room that is actually in shot ---- */
  const doorPaneMat = new THREE.MeshBasicMaterial({ color: kelvin(win.k + 300).multiplyScalar(0.42) });
  const doorPane = new THREE.Mesh(new THREE.PlaneGeometry(doorW * 0.96, doorH * 0.96), doorPaneMat);
  doorPane.position.set(doorX, ROOM.floorY + doorH / 2, ROOM.backZ + 0.05); g.add(doorPane);
  for (const [ox, oy, bw, bh] of [
    [0, doorH + 0.03, doorW + 0.12, 0.05],
    [-doorW / 2 - 0.03, doorH / 2, 0.05, doorH],
    [doorW / 2 + 0.03, doorH / 2, 0.05, doorH],
    [0, doorH / 2, 0.035, doorH],
    [0, doorH * 0.42, doorW, 0.035]
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.04), frameMat);
    m.position.set(doorX + ox, ROOM.floorY + oy, WALLF + 0.015); g.add(m);
  }
  // the room beyond the glass: a dimmer, warmer space, so the pane has something in it
  const beyond = new THREE.Mesh(new THREE.PlaneGeometry(doorW * 1.5, doorH * 1.4),
    new THREE.MeshBasicMaterial({ color: kelvin(3600).multiplyScalar(0.055) }));
  beyond.position.set(doorX + 0.3, ROOM.floorY + doorH * 0.55, ROOM.backZ - 1.1); g.add(beyond);

  /* ---- the light the room throws: wall wash and a pool on the floor ---- */
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(ww * 6.0, wh * 3.0),
    new THREE.MeshBasicMaterial({
      map: radialTexture([[0, 'rgba(255,255,255,0.85)'], [0.36, 'rgba(255,255,255,0.3)'], [0.72, 'rgba(255,255,255,0.06)'], [1, 'rgba(255,255,255,0)']]),
      color: kelvin(win.k).multiplyScalar(0.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    }));
  wash.position.set(wx, wy - wh * 0.2, WALLF + 0.004); g.add(wash);
  // the door's own wash, at floor level, which is the part in shot
  const doorWash = new THREE.Mesh(new THREE.PlaneGeometry(doorW * 3.4, doorH * 1.5),
    new THREE.MeshBasicMaterial({
      map: radialTexture([[0, 'rgba(255,255,255,0.9)'], [0.4, 'rgba(255,255,255,0.28)'], [1, 'rgba(255,255,255,0)']]),
      color: kelvin(win.k).multiplyScalar(0.34), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    }));
  doorWash.position.set(doorX, ROOM.floorY + doorH * 0.30, WALLF + 0.005); g.add(doorWash);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(doorW * 3.2, doorH * 1.6),
    new THREE.MeshBasicMaterial({
      map: radialTexture([[0, 'rgba(255,255,255,0.8)'], [0.42, 'rgba(255,255,255,0.2)'], [1, 'rgba(255,255,255,0)']]),
      color: kelvin(win.k).multiplyScalar(0.30), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(doorX + 0.35, ROOM.floorY + 0.006, ROOM.backZ + 0.95); g.add(pool);

  /* ---- side wall, with the room's dark corner ---- */
  const SD = { z0: ROOM.backZ - 0.1, z1: 1.9 };
  const sideShape = new THREE.Shape();
  sideShape.moveTo(0, 0); sideShape.lineTo(SD.z1 - SD.z0, 0);
  sideShape.lineTo(SD.z1 - SD.z0, WALL.h); sideShape.lineTo(0, WALL.h); sideShape.closePath();
  const side = new THREE.Mesh(new THREE.ExtrudeGeometry(sideShape, { depth: 0.09, bevelEnabled: false }), wallMat);
  side.rotation.y = -Math.PI / 2;
  side.position.set(ROOM.sideX + 0.09, ROOM.floorY, SD.z0);
  side.receiveShadow = true; g.add(side);

  /* ---- ceiling ---- */
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(6, 6),
    new THREE.MeshPhysicalMaterial({ color: dental ? 0x6a675f : 0x7a7f80, roughness: 0.95, metalness: 0, envMapIntensity: 0.4 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, ROOM.ceilY, -0.8); g.add(ceil);

  /* ---- the row on the bench, 0.4 m behind the set: this is the depth in the photo ---- */
  buildBenchRow(g, kind, spec, win, dental);

  /* ---- and one thing on the floor by the wall, in the band that is actually visible ---- */
  buildFloorProps(g, dental, doorX);

  g.userData.window = { x: wx, y: wy, w: ww, h: wh };
  g.userData.door = { x: doorX, w: doorW, h: doorH };
  return g;
}

/* the row behind the subject: bottles for the lab, a towel and a steel box for the clinic.
   All of it is 0.3-0.5 m behind the set, so the depth of field turns it into shapes. */
function buildBenchRow(g, kind, spec, win, dental) {
  const z = -0.30;
  const bg = new THREE.Group(); g.add(bg);
  const glassBody = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0, roughness: 0.06, transmission: 1.0, thickness: 0.0018,
    ior: 1.5, dispersion: 0.25, attenuationColor: new THREE.Color(0xdfeee8), attenuationDistance: 0.06,
    envMapIntensity: 1.4, clearcoat: 1
  });
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  if (!dental) {
    // amber reagent bottles, tall, the ones standing behind the rack in the photograph
    const amberGlass = new THREE.MeshPhysicalMaterial({
      color: 0x3a1a06, metalness: 0, roughness: 0.08, transmission: 0.85, thickness: 0.006,
      ior: 1.5, attenuationColor: new THREE.Color(0x5a2408), attenuationDistance: 0.05, envMapIntensity: 1.6, clearcoat: 1
    });
    for (let i = 0; i < 4; i++) {
      const r = 0.030 + rnd() * 0.012, h = 0.13 + rnd() * 0.07;
      const prof = [[0, 0], [r * 0.92, 0], [r, 0.01], [r, h * 0.66], [r * 0.62, h * 0.8], [r * 0.34, h * 0.9], [r * 0.36, h]];
      const b = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([a, c]) => new THREE.Vector2(a, c)), 28), amberGlass);
      b.position.set(-0.34 + i * 0.135 + (rnd() - 0.5) * 0.03, 0, z - 0.03 + (rnd() - 0.5) * 0.05);
      bg.add(b);
      const liq = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.008], [r * 0.9, 0.008], [r * 0.9, h * 0.55], [0, h * 0.55]].map(([a, c]) => new THREE.Vector2(a, c)), 24),
        new THREE.MeshPhysicalMaterial({ color: 0x4a1204, roughness: 0.12, metalness: 0, clearcoat: 1, envMapIntensity: 1.2 }));
      liq.position.copy(b.position); bg.add(liq);
      // a paper label, the one thing that says "a bottle" rather than "a cylinder"
      const lab = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.01, r * 1.01, h * 0.24, 28, 1, true),
        new THREE.MeshPhysicalMaterial({ color: 0xe8e2d4, roughness: 0.88, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.7 }));
      lab.position.set(b.position.x, h * 0.36, b.position.z); bg.add(lab);
    }
    // a beaker, the second glass reference in the photograph
    const beaker = new THREE.Mesh(new THREE.LatheGeometry(
      [[0, 0], [0.030, 0], [0.033, 0.003], [0.033, 0.072], [0.0345, 0.074], [0.0335, 0.0755]].map(([a, c]) => new THREE.Vector2(a, c)), 40),
      glassBody);
    beaker.position.set(0.30, 0, z + 0.02); bg.add(beaker);
  } else {
    // folded towel, a steel instrument box, a jar of cotton
    const towel = new THREE.MeshPhysicalMaterial({ color: 0x9a948a, roughness: 0.92, metalness: 0 });
    for (let i = 0; i < 3; i++) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.018, 0.12), towel);
      t.position.set(-0.30, 0.009 + i * 0.019, z + 0.01); t.rotation.y = 0.05 * i; bg.add(t);
    }
    const boxMat = new THREE.MeshPhysicalMaterial({ color: 0x9aa0a4, metalness: 0.85, roughness: 0.38, envMapIntensity: 1.3 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.052, 0.11), boxMat);
    box.position.set(0.30, 0.026, z - 0.02); box.rotation.y = -0.22; bg.add(box);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.175, 0.006, 0.115), boxMat);
    lid.position.set(0.30, 0.055, z - 0.02); lid.rotation.y = -0.22; bg.add(lid);
    const jar = new THREE.Mesh(new THREE.LatheGeometry(
      [[0, 0], [0.038, 0], [0.040, 0.004], [0.040, 0.085], [0.042, 0.087], [0.040, 0.089]].map(([a, c]) => new THREE.Vector2(a, c)), 36),
      glassBody);
    jar.position.set(-0.10, 0, z - 0.02); bg.add(jar);
    const cotton = new THREE.Mesh(new THREE.SphereGeometry(0.034, 20, 14),
      new THREE.MeshPhysicalMaterial({ color: 0xd8d3c9, roughness: 1.0, metalness: 0, envMapIntensity: 0.6 }));
    cotton.scale.y = 0.7; cotton.position.set(-0.10, 0.050, z - 0.02); bg.add(cotton);
  }
  // the row must sit on the bench, not float over it: shadows plus a dimmer albedo
  bg.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
}

/* something standing on the floor against the wall: the band the camera actually sees */
function buildFloorProps(g, dental, doorX) {
  const binMat = new THREE.MeshPhysicalMaterial({ color: dental ? 0x7d7f80 : 0x5b6b6e, metalness: 0.55, roughness: 0.55, envMapIntensity: 1.0 });
  const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.115, 0.34, 24, 1, true), binMat);
  bin.material.side = THREE.DoubleSide;
  bin.position.set(doorX + 0.95, ROOM.floorY + 0.17, ROOM.backZ + 0.32); g.add(bin);
  // a stack of two crates, the sort of thing that lives under a bench
  const crateMat = new THREE.MeshPhysicalMaterial({ color: dental ? 0x4a423a : 0x3f4a52, roughness: 0.85, metalness: 0 });
  for (let i = 0; i < 2; i++) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.28), crateMat);
    c.position.set(doorX - 0.85 - i * 0.04, ROOM.floorY + 0.11 + i * 0.225, ROOM.backZ + 0.38);
    c.rotation.y = 0.08 * (i + 1); g.add(c);
  }
}
