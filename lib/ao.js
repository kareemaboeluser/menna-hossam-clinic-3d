import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/* ---------- occlusion, from the depth buffer ----------

   three's GTAOPass did not survive this scene: on a scene with transmissive glass its
   depth G-buffer came back flat and the pass multiplied the whole frame by zero, which
   is worse than no occlusion. So the occlusion here is a depth prepass plus a shader I
   can read.

   What it does: render view depth once into a half-float target, then for every pixel
   compare its depth with 16 neighbours on a spiral. A neighbour that is closer by less
   than the radius is an occluder, and the closer it is the stronger the occlusion. That
   is the whole idea, and it is why the crevice between the blade and the hinge darkens:
   the depth there really is closed, so the neighbours really are in front.

   It is screen space, so it can only darken what is visible; it does not know about light
   bouncing. The bounce is in the environment (see lib/env.js). */

const depthVert = `
varying float vViewZ;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const depthFrag = `
varying float vViewZ;
void main() { gl_FragColor = vec4(vViewZ, 0.0, 0.0, 1.0); }`;

const aoFrag = `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 resolution;
uniform float radius;      // world units
uniform float projScale;   // 0.5 * height / tan(halfFovY)
uniform float strength;
uniform float bias;
uniform float maxDistance; // beyond this, no occlusion is drawn (the room is not a crevice)
varying vec2 vUv;

float viewZAt(vec2 uv) { return texture2D(tDepth, uv).r; }

void main() {
  vec4 color = texture2D(tDiffuse, vUv);
  float z = viewZAt(vUv);
  if (z <= 0.0 || z > maxDistance) { gl_FragColor = color; return; }

  float rPix = clamp(radius * projScale / z, 2.0, 48.0);
  // a per-pixel rotation so the 16 taps do not line up into a visible pattern
  float a = fract(sin(dot(vUv * resolution, vec2(12.9898, 78.233))) * 43758.5453) * 6.28318;
  float occ = 0.0;
  const int N = 16;
  for (int i = 0; i < N; i++) {
    float fi = float(i);
    float t = fi / float(N);
    float ang = a + fi * 2.39996;          // golden angle
    float rr = sqrt(t) * rPix;
    vec2 o = vec2(cos(ang), sin(ang)) * rr / resolution;
    float sz = viewZAt(vUv + o);
    if (sz <= 0.0) continue;
    float diff = z - sz;                    // positive: the neighbour is in front
    if (diff <= bias) continue;
    occ += clamp(1.0 - diff / (radius * 1.6), 0.0, 1.0);
  }
  float ao = clamp(1.0 - strength * occ / float(N), 0.0, 1.0);
  gl_FragColor = vec4(color.rgb * ao, color.a);
}`;

export class AOPass extends Pass {
  constructor(scene, camera, width, height, opts = {}) {
    super();
    this.scene = scene; this.camera = camera;
    this.radius = opts.radius ?? 0.018;
    this.strength = opts.strength ?? 1.5;
    this.bias = opts.bias ?? 0.0008;
    this.maxDistance = opts.maxDistance ?? 0.9;
    this.depthRT = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true
    });
    this.depthMat = new THREE.ShaderMaterial({ vertexShader: depthVert, fragmentShader: depthFrag, side: THREE.DoubleSide });
    this.aoMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null }, tDepth: { value: this.depthRT.texture },
        resolution: { value: new THREE.Vector2(width, height) },
        radius: { value: this.radius }, projScale: { value: 400 },
        strength: { value: this.strength }, bias: { value: this.bias }, maxDistance: { value: this.maxDistance }
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: aoFrag
    });
    this.fsQuad = new FullScreenQuad(this.aoMat);
    this._hidden = [];
  }

  setSize(w, h) {
    this.depthRT.setSize(w, h);
    this.aoMat.uniforms.resolution.value.set(w, h);
  }

  render(renderer, writeBuffer, readBuffer) {
    // 1. depth prepass
    const prevOverride = this.scene.overrideMaterial;
    const prevBg = this.scene.background;
    this.scene.overrideMaterial = this.depthMat;
    this.scene.background = null;
    // transparent things would write depth they do not deserve; skip them
    this.scene.traverse(o => {
      if (o.isMesh && o.material && (o.material.transmission > 0 || o.material.transparent)) { this._hidden.push(o); o.visible = false; }
    });
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.depthRT);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(prevTarget);
    for (const o of this._hidden) o.visible = true;
    this._hidden.length = 0;
    this.scene.overrideMaterial = prevOverride;
    this.scene.background = prevBg;

    // 2. ao multiply
    this.aoMat.uniforms.tDiffuse.value = readBuffer.texture;
    const tanHalf = Math.tan(this.camera.fov * Math.PI / 360);
    this.aoMat.uniforms.projScale.value = 0.5 * this.depthRT.height / tanHalf;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }
}
