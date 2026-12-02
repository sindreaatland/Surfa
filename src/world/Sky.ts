import * as THREE from 'three';
import { CONFIG } from '../config';
import { COLORS } from '../render/palette';
import { shadingChunk, sharedUniforms } from '../render/shading';

const vertexShader = /* glsl */ `
varying vec3 vDir;

void main() {
  vDir = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
}
`;

const fragmentShader = /* glsl */ `
${shadingChunk}
uniform vec3 uSunCore;
uniform vec3 uSunGlow;
uniform vec3 uCloud;

varying vec3 vDir;

void main() {
  vec3 dir = normalize(vDir);
  float e = dir.y;
  vec3 color = skyGradient(max(e, 0.0));

  // Lave, langstrakte skyer som driver sakte.
  float around = atan(dir.x, dir.z);
  vec2 cp = vec2(around * 7.0 + uTime * 0.004, e * 34.0);
  float cloud = valueNoise(cp) * 0.6 + valueNoise(cp * vec2(2.3, 2.0) + 7.1) * 0.4;
  float band = smoothstep(0.03, 0.09, e) * smoothstep(0.42, 0.2, e);
  color = mix(color, uCloud, step(0.63, cloud * band + 0.12 * band));

  // Pikselsol: hard skive med en ring av glød rundt.
  float angle = acos(clamp(dot(dir, uSunVisualDir), -1.0, 1.0));
  color = mix(color, uSunGlow, 0.75 * smoothstep(0.2, 0.05, angle));
  color = mix(color, uSunCore, step(angle, 0.04));

  writeOutput(color, vec3(0.0, 0.0, 1.0), 0.0);
}
`;

/** Himmelen: en stor kule som alltid følger kameraet, med gradient, skyer og sol. */
export class Sky {
  readonly mesh: THREE.Mesh;

  constructor() {
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        ...sharedUniforms,
        uSunCore: { value: new THREE.Color(COLORS.sunCore) },
        uSunGlow: { value: new THREE.Color(COLORS.sunGlow) },
        uCloud: { value: new THREE.Color('#f6f1e6') },
      },
      vertexShader,
      fragmentShader,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(CONFIG.render.far * 0.5, 24, 16), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
  }
}
