import * as THREE from 'three';
import { lerp, smooth, span, clamp } from './kit.js?v=8';

/* ---------- the 3D as a shot ----------

   The 2D pages in this series move with three mechanisms: dolly in, drift across,
   settle. The scene used one of them (a dolly that also drifted) and it was applied to
   a fixed camera object, so the scene was a widget that happened to be framed well.

   This is the same vocabulary, written as a timeline over t in [0,1]:
     0.00 - 0.42  ENTER   the camera comes in from outside the room, low, across the bench
     0.30 - 0.78  TRAVEL  it drifts across the set, the light and the reflection travel with it
     0.68 - 1.00  SETTLE  it stops and only creeps; the typography takes the frame
   The last 12% barely moves on purpose: that is the handoff. */

const E = {
  enter:  (t) => span(t, 0.00, 0.42),
  travel: (t) => span(t, 0.26, 0.78),
  settle: (t) => span(t, 0.64, 1.00)
};

export function makeShot(cfg) {
  const { variant = 'art', portrait = false } = cfg;
  const wide = variant === 'matched';

  const START = { az: -56, el: wide ? 34 : 26, d: 1.38, tx: 0.070, ty: 0.026, tz: 0.060, fov: 31 };
  const MID   = { az: -36, el: wide ? 36 : 28, d: 0.54, tx: 0.030, ty: 0.021, tz: 0.032, fov: 32 };
  const END   = { az: -16, el: wide ? 32 : 24, d: 0.445, tx: 0.002, ty: 0.024, tz: 0.018, fov: 33 };

  function at(t) {
    t = clamp(t);
    const a = E.enter(t), b = E.travel(t), c = E.settle(t);
    // enter blends START->MID, travel blends MID->END, settle removes the last creep
    let az = lerp(lerp(START.az, MID.az, a), END.az, b);
    let el = lerp(lerp(START.el, MID.el, a), END.el, b);
    let d  = lerp(lerp(START.d, MID.d, a), END.d, b);
    let fov = lerp(lerp(START.fov, MID.fov, a), END.fov, b);
    let tx = lerp(lerp(START.tx, MID.tx, a), END.tx, b);
    let ty = lerp(lerp(START.ty, MID.ty, a), END.ty, b);
    let tz = lerp(lerp(START.tz, MID.tz, a), END.tz, b);
    // the settle: a slow creep inward, 6% of the remaining distance, so the frame breathes
    const creep = smooth(clamp((t - 0.64) / 0.36));
    d *= (1 - creep * 0.05);
    el -= creep * 2.2;
    az += creep * 6.0;
    return { az, el, d, fov, target: new THREE.Vector3(tx, ty, tz), enter: a, travel: b, settle: c };
  }

  /* the shot is also the light: the environment turns with the camera, so the reflection
     on brass and steel travels instead of sitting still, and the window's spill slides
     across the wall. Both are in the same timeline as the camera, not on a second clock. */
  function light(t) {
    t = clamp(t);
    return {
      envRotY: -0.22 - 0.62 * t,
      keyDrift: -0.10 * t,
      exposureLift: 1 - 0.10 * (1 - smooth(t * 1.4))
    };
  }

  function fit(aspect, s) {
    if (aspect >= 1) return s;
    const vfov = s.fov * Math.PI / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const dW = 0.20 / Math.tan(hfov / 2);
    const dH = 0.125 / Math.tan(vfov / 2);
    s.d = Math.max(dW, dH);
    return s;
  }

  return { at, light, fit };
}
