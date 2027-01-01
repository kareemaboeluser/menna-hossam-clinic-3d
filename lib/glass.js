import * as THREE from 'three';

/* ---------- glass as a material, not as a transparency setting ----------

   The previous round set opacity 0.12 and called it glass. That is a picture of glass:
   it lets the background through, but it has no body, so it cannot bend what is behind
   it, it has no edge, and it cannot have a meniscus.

   What is here instead:
   - every vessel is a closed solid with a real wall (2.6 mm dish, 0.55 mm tube), so the
     surface has an inside and an outside and the rim has thickness;
   - transmission 1.0 with ior 1.52 and a per-material `thickness`, so the renderer
     refracts what is behind the wall by the right amount;
   - dispersion 0.35, which splits the refracted ray per channel: the colour fringe on
     the thick part of the rim is the signature of real glass;
   - attenuation, so the thick parts are slightly green and the thin parts are clear,
     which is what volume absorption does;
   - the liquid is NOT transmissive. A transmissive object is excluded from the buffer
     the transmission pass samples, so a transmissive liquid inside a transmissive wall
     is invisible — that is exactly the failure recorded in the spec's table. An opaque
     liquid inside a transmissive wall is both correct and visible. */

export function glassMaterial(o = {}) {
  return new THREE.MeshPhysicalMaterial({
    color: o.color ?? 0xffffff,
    metalness: 0,
    roughness: o.roughness ?? 0.035,
    transmission: 1.0,
    thickness: o.thickness ?? 0.003,
    ior: o.ior ?? 1.52,
    dispersion: o.dispersion ?? 0.35,
    attenuationColor: new THREE.Color(o.attenuation ?? 0xcfeee2),
    attenuationDistance: o.attenuationDistance ?? 0.09,
    specularIntensity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: o.clearcoatRoughness ?? 0.02,
    envMapIntensity: o.envMapIntensity ?? 1.7,
    side: THREE.FrontSide,
    depthWrite: true
  });
}

export function liquidMaterial(o = {}) {
  return new THREE.MeshPhysicalMaterial({
    color: o.color ?? 0x6b1a08,
    metalness: 0,
    roughness: o.roughness ?? 0.12,
    transmission: 0,
    ior: o.ior ?? 1.36,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: o.envMapIntensity ?? 1.3,
    sheen: 0.3,
    sheenColor: new THREE.Color(o.sheen ?? 0xffffff),
    sheenRoughness: 0.4
  });
}

/* offset a 2-D (r,y) profile inward by `d`, using the inward normal of the path.
   The path is traversed outward-then-up, so the inward normal is the tangent
   rotated +90 degrees. */
function offsetPath(pts, d) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const L = Math.hypot(tx, ty) || 1; tx /= L; ty /= L;
    const nx = -ty, ny = tx;
    out.push([Math.max(0, p[0] + d * nx), p[1] + d * ny]);
  }
  return out;
}

/* a walled vessel: the outer profile, then the same profile offset inward, run backwards.
   Both ends sit on the axis, so the revolve closes into a watertight solid. */
export function vesselGeometry(outer, wall, segments = 96) {
  const inner = offsetPath(outer, -wall);
  const loop = outer.concat(inner.slice().reverse());
  const pts = loop.map(([r, y]) => new THREE.Vector2(Math.max(r, 0), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  return geo;
}

/* ---------- the glass dish: a shallow bowl with a thick base and a rolled rim ---------- */
export function dishGeometry({ rOut = 0.0715, height = 0.0225, wall = 0.0026 } = {}) {
  const outer = [
    [0, 0],
    [rOut * 0.52, 0],
    [rOut * 0.70, 0.0006],
    [rOut * 0.90, 0.0042],
    [rOut * 0.985, height * 0.62],
    [rOut, height * 0.90],
    [rOut * 0.995, height],
    [rOut * 0.972, height * 1.02]
  ];
  return vesselGeometry(outer, wall, 128);
}

/* a watch glass foot: the shallow ring the dish stands on */
export function footGeometry({ r = 0.030, tube = 0.0032 } = {}) {
  return new THREE.TorusGeometry(r, tube, 14, 72);
}

/* ---------- the tube: a closed cylinder with a rounded base and a thin lip ---------- */
export function tubeGeometry({ rOut = 0.0044, wall = 0.00055, height = 0.078, segments = 40 } = {}) {
  const outer = [
    [0, 0.0018],
    [rOut * 0.42, 0],
    [rOut * 0.74, 0.0004],
    [rOut * 0.94, 0.0016],
    [rOut, 0.0034],
    [rOut, height - 0.0012],
    [rOut * 1.02, height - 0.0004],
    [rOut * 1.02, height]
  ];
  return vesselGeometry(outer, wall, segments);
}

/* ---------- the liquid: a column whose top surface is a meniscus ----------
   The meniscus is geometry, not a ring drawn on top. The surface climbs from the
   centre to the wall along y = level + mh * (r/rIn)^2, so the contact line is a real
   curve where liquid meets glass and it catches the highlight the way a real one does. */
export function liquidGeometry({ rIn = 0.00385, level = 0.060, meniscus = 0.0012, floor = 0.0020, segments = 40 } = {}) {
  const pts = [];
  pts.push(new THREE.Vector2(0, floor));
  pts.push(new THREE.Vector2(rIn * 0.55, floor));
  pts.push(new THREE.Vector2(rIn * 0.94, floor + 0.0006));
  pts.push(new THREE.Vector2(rIn, floor + 0.0012));
  pts.push(new THREE.Vector2(rIn, level));
  // the climb up the wall
  const N = 12;
  for (let i = 1; i <= N; i++) {
    const u = i / N;                       // 0 at the wall -> 1 at the centre
    const r = rIn * (1 - u);
    pts.push(new THREE.Vector2(r, level + meniscus * (1 - u) * (1 - u)));
  }
  pts.push(new THREE.Vector2(0, level));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  return geo;
}

/* the top cap of a closed tube (a screw cap) — opaque, so it reads as a lid */
export function capGeometry({ r = 0.0047, h = 0.0058, segments = 32 } = {}) {
  const g = new THREE.CylinderGeometry(r, r * 0.98, h, segments, 1);
  return g;
}
