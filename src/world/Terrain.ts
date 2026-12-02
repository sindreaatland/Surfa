import * as THREE from 'three';
import { COLORS } from '../render/palette';
import { OUTLINE_DEPTH, shadingChunk, sharedUniforms } from '../render/shading';
import type { Bathymetry } from './bathymetry/Bathymetry';

/** En akse med jevne, fine ruter i [fineMin, fineMax] og stadig grovere ruter ut mot min og max. */
function stretchedAxis(min: number, max: number, fineMin: number, fineMax: number, fineStep: number): number[] {
  const points: number[] = [];
  for (let v = fineMin; v <= fineMax + 1e-6; v += fineStep) points.push(v);
  let step = fineStep;
  let v = points[points.length - 1];
  while (v < max) {
    step *= 1.22;
    v = Math.min(max, v + step);
    points.push(v);
  }
  step = fineStep;
  v = points[0];
  while (v > min) {
    step *= 1.22;
    v = Math.max(min, v - step);
    points.unshift(v);
  }
  return points;
}

const vertexShader = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewNormal;

void main() {
  vWorldPos = position;
  vWorldNormal = normal;
  vViewNormal = normalMatrix * normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const fragmentShader = /* glsl */ `
${shadingChunk}
uniform vec3 uSandDry;
uniform vec3 uSandMid;
uniform vec3 uSandWet;
uniform vec3 uGrass;
uniform vec3 uGrassDark;
uniform vec3 uHill;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewNormal;

void main() {
  float h = vWorldPos.y;
  vec2 p = vWorldPos.xz;
  float coarse = valueNoise(p * 0.22);
  float fine = valueNoise(p * 1.9);

  // Våt sand nærmest vannet, tørr sand høyere opp.
  float wetLine = 0.34 + 0.1 * sin(p.x * 0.09) + 0.14 * coarse;
  vec3 color = mix(uSandWet, uSandDry, step(wetLine, h));
  // Litt mørkere flekker i den tørre sanden (fotspor, tang, ujevnheter).
  float patches = step(0.7, valueNoise(p * 0.9) * 0.5 + fine * 0.5) * step(wetLine + 0.15, h);
  color = mix(color, uSandMid, patches);

  // Gress på sanddynene, og åser lenger inn.
  float grassLine = 3.0 + 1.6 * coarse;
  float grass = step(grassLine, h + fine * 1.2);
  color = mix(color, mix(uGrass, uGrassDark, step(0.55, fine * 0.6 + coarse * 0.4)), grass);
  color = mix(color, uHill, smoothstep(9.0, 16.0, h));

  color *= toonLight(vWorldNormal) * blobShadow(vWorldPos);
  writeOutput(applyFog(color, vWorldPos), vViewNormal, ${OUTLINE_DEPTH.toFixed(1)});
}
`;

/** Stranden: sand, sanddyner og åser, pluss bunnen et lite stykke ut (resten skjules av vannet). */
export class Terrain {
  readonly mesh: THREE.Mesh;

  constructor(bathymetry: Bathymetry) {
    const xs = stretchedAxis(bathymetry.xMin, bathymetry.xMax, -320, 320, 2.5);
    const zs = stretchedAxis(bathymetry.zMin, 26, -46, 26, 1.25);
    const cols = xs.length;
    const rows = zs.length;

    const positions = new Float32Array(cols * rows * 3);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = (j * cols + i) * 3;
        positions[k] = xs[i];
        positions[k + 1] = bathymetry.analyticHeight(xs[i], zs[j]);
        positions[k + 2] = zs[j];
      }
    }
    const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
    let n = 0;
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < cols - 1; i++) {
        const a = j * cols + i;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        indices[n++] = a;
        indices[n++] = c;
        indices[n++] = b;
        indices[n++] = b;
        indices[n++] = c;
        indices[n++] = d;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();

    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        ...sharedUniforms,
        uSandDry: { value: new THREE.Color(COLORS.sandDry) },
        uSandMid: { value: new THREE.Color(COLORS.sandMid) },
        uSandWet: { value: new THREE.Color(COLORS.sandWet) },
        uGrass: { value: new THREE.Color(COLORS.grass) },
        uGrassDark: { value: new THREE.Color(COLORS.grassDark) },
        uHill: { value: new THREE.Color(COLORS.hill) },
      },
      vertexShader,
      fragmentShader,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }
}
