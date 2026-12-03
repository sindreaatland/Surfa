import * as THREE from 'three';
import { CONFIG } from '../../config';
import { COLORS } from '../../render/palette';
import { OUTLINE_NONE, shadingChunk, sharedUniforms } from '../../render/shading';
import type { WaveModel } from './WaveModel';

/** Punkter på tvers av leppa (fra kammen og ut til tuppen). */
const ACROSS = 6;
/** Maks antall snitt langs kammene til sammen. */
const MAX_COLUMNS = 700;
/** Hvert stykke mellom to kampunkter deles opp så buen langs kammen blir myk. */
const SUBDIVISIONS = 4;

const vertexShader = /* glsl */ `
attribute float aTip;
varying vec3 vWorldPos;
varying float vTip;

void main() {
  vWorldPos = position;
  vTip = aTip;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const fragmentShader = /* glsl */ `
${shadingChunk}
uniform vec3 uWater;
uniform vec3 uGlow;
uniform vec3 uFoam;

varying vec3 vWorldPos;
varying float vTip;

void main() {
  // Tynt vann ved kammen som lyset skinner gjennom, og hvitt, opprevet skum ut mot tuppen.
  float ragged = valueNoise(vec2(vWorldPos.x * 2.3, uTime * 3.0));
  vec3 color = mix(uWater, uGlow, step(0.22, vTip));
  color = mix(color, uFoam, step(0.5 + (ragged - 0.5) * 0.35, vTip));
  writeOutput(applyFog(color, vWorldPos), vec3(0.0, 0.0, 1.0), ${OUTLINE_NONE.toFixed(1)});
}
`;

/**
 * Leppa: vannet som kastes fram fra kammen akkurat der bølgen brekker. Havflaten er en høydeflate og
 * kan ikke henge over seg selv, så leppa er et eget lite bånd som bygges på nytt hvert bilde fra
 * bølgemodellen (foam = hvor langt leppa har kommet i kastet; ved 1 har den landet og er blitt skum).
 */
export class LipMesh {
  readonly mesh: THREE.Mesh;

  private readonly waves: WaveModel;
  private readonly positions: Float32Array;
  private readonly positionAttribute: THREE.BufferAttribute;
  private readonly indices: Uint16Array;
  private readonly indexAttribute: THREE.BufferAttribute;

  constructor(waves: WaveModel) {
    this.waves = waves;
    this.positions = new Float32Array(MAX_COLUMNS * ACROSS * 3);
    this.positionAttribute = new THREE.BufferAttribute(this.positions, 3);
    this.positionAttribute.setUsage(THREE.DynamicDrawUsage);
    const tips = new Float32Array(MAX_COLUMNS * ACROSS);
    for (let c = 0; c < MAX_COLUMNS; c++) {
      for (let a = 0; a < ACROSS; a++) tips[c * ACROSS + a] = a / (ACROSS - 1);
    }
    this.indices = new Uint16Array((MAX_COLUMNS - 1) * (ACROSS - 1) * 6);
    this.indexAttribute = new THREE.BufferAttribute(this.indices, 1);
    this.indexAttribute.setUsage(THREE.DynamicDrawUsage);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.positionAttribute);
    geometry.setAttribute('aTip', new THREE.BufferAttribute(tips, 1));
    geometry.setIndex(this.indexAttribute);
    geometry.setDrawRange(0, 0);

    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      side: THREE.DoubleSide,
      uniforms: {
        ...sharedUniforms,
        uWater: { value: new THREE.Color(COLORS.waterTurquoise) },
        uGlow: { value: new THREE.Color(COLORS.waterAqua) },
        uFoam: { value: new THREE.Color(COLORS.foam) },
      },
      vertexShader,
      fragmentShader,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  /** Bygger leppene på nytt for bølgene nær focusX. Kalles etter at bølgemodellen er oppdatert. */
  update(focusX: number): void {
    const w = CONFIG.waves;
    const spacing = w.crestSampleSpacing;
    const pos = this.positions;
    const idx = this.indices;
    let columns = 0;
    let indexCount = 0;

    for (const wave of this.waves.waves) {
      const count = wave.crestZ.length;
      const first = Math.max(0, Math.floor((focusX - w.lipDrawRange - w.crestXMin) / spacing));
      const last = Math.min(count - 2, Math.ceil((focusX + w.lipDrawRange - w.crestXMin) / spacing));
      let previous = -1;

      for (let i = first; i <= last; i++) {
        // Leppa finnes bare mens den er i lufta: fra bølgen begynner å brekke til skummet har landet.
        const p0 = wave.breaking[i] && wave.foam[i] < 1 ? wave.foam[i] : 0;
        const p1 = wave.breaking[i + 1] && wave.foam[i + 1] < 1 ? wave.foam[i + 1] : 0;
        if (p0 <= 0 && p1 <= 0) {
          previous = -1;
          continue;
        }
        for (let s = 0; s <= SUBDIVISIONS; s++) {
          if (s === 0 && previous >= 0) continue;
          if (columns >= MAX_COLUMNS) break;
          const t = s / SUBDIVISIONS;
          const progress = p0 + (p1 - p0) * t;
          const x = w.crestXMin + (i + t) * spacing;
          const crestZ = wave.crestZ[i] + (wave.crestZ[i + 1] - wave.crestZ[i]) * t;
          const H = (wave.height[i] + (wave.height[i + 1] - wave.height[i]) * t) * w.heightExaggeration;
          const slope = wave.slope[i] + (wave.slope[i + 1] - wave.slope[i]) * t;
          const norm = Math.sqrt(1 + slope * slope);
          const crestY = this.waves.height(x, crestZ);
          const reach = progress * (w.lipReach + w.lipReachPerHeight * H);
          const drop = progress * progress * H * 0.95;

          for (let a = 0; a < ACROSS; a++) {
            const u = a / (ACROSS - 1);
            // Kastebane: rett fram fra kammen, så stadig brattere ned.
            const forward = u * reach;
            const k = (columns * ACROSS + a) * 3;
            pos[k] = x + (slope / norm) * forward;
            pos[k + 1] = crestY + 0.04 + 0.12 * H * Math.sin(Math.PI * Math.min(1, u * 2)) * (1 - progress) - u * u * drop;
            pos[k + 2] = crestZ - forward / norm;
          }

          if (previous >= 0) {
            for (let a = 0; a < ACROSS - 1; a++) {
              const p = previous * ACROSS + a;
              const q = columns * ACROSS + a;
              idx[indexCount++] = p;
              idx[indexCount++] = q;
              idx[indexCount++] = p + 1;
              idx[indexCount++] = p + 1;
              idx[indexCount++] = q;
              idx[indexCount++] = q + 1;
            }
          }
          previous = columns;
          columns++;
        }
      }
    }

    this.positionAttribute.needsUpdate = true;
    this.indexAttribute.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, indexCount);
  }
}
