import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { AOPass } from './ao.js?v=8';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/* ---------- post: occlusion, then depth of field, then the film ----------

   GTAO is the change that matters here. Every contact in the previous rounds was a
   radial gradient decal laid on the table, which darkens a circle and cannot darken the
   inside of a joint. GTAO traces the real depth and normal buffers, so the crevice
   between the blade and the hinge, the gap under the dish's foot and the inside corner
   where the tube meets the rack get darker because the geometry there is closed. */

export function makeComposer(renderer, scene, camera, opts = {}) {
  const { dof = 0.0015, ao = true, aoRadius = 0.014, aoSamples = 16, grainAmount = 0.05, vignette = 0.5, quality = 1 } = opts;
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  let gtao = null;
  if (ao) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    gtao = new AOPass(scene, camera, Math.max(2, Math.floor(size.x * quality)), Math.max(2, Math.floor(size.y * quality)), {
      radius: aoRadius,
      strength: Number(opts.aoStrength ?? 1.6),
      bias: Number(opts.aoBias ?? 0.0009),
      maxDistance: Number(opts.aoMaxDistance ?? 0.85)
    });
    composer.addPass(gtao);
  }

  let bokeh = null;
  if (dof > 0) {
    bokeh = new BokehPass(scene, camera, { focus: 0.45, aperture: dof, maxblur: 0.010 });
    composer.addPass(bokeh);
  }

  const film = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, amount: { value: grainAmount }, vig: { value: vignette } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float amount; uniform float vig; varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      void main(){ vec4 c = texture2D(tDiffuse, vUv);
        vec2 d = vUv - 0.5; float v = smoothstep(1.05, 0.15, length(d));
        c.rgb *= mix(1.0, v, vig);
        float g = (hash(vUv * 1024.0 + fract(amount*97.0)) - 0.5) * amount;
        c.rgb = clamp(c.rgb + g, 0.0, 1.0);
        gl_FragColor = c; }`
  });
  composer.addPass(film);
  composer.addPass(new OutputPass());

  return {
    composer, gtao, bokeh, film,
    setFocus(dist) { if (bokeh) bokeh.uniforms.focus.value = dist; },
    setSize(w, h) {
      composer.setSize(w, h);
      if (gtao) gtao.setSize(Math.max(2, Math.floor(w * quality)), Math.max(2, Math.floor(h * quality)));
    }
  };
}
