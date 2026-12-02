import * as THREE from 'three';
import { CONFIG } from '../../config';
import { COLORS } from '../../render/palette';
import { shadingChunk, sharedUniforms } from '../../render/shading';
import type { Bathymetry } from '../bathymetry/Bathymetry';
import type { WaveModel } from './WaveModel';

const vertexShader = /* glsl */ `
// x: høyde, y og z: normalens x- og z-komponent, w: dønningens helning langs z (uten småkrusning)
attribute vec4 aWave;
uniform vec2 uCenter;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vSwellSlope;

void main() {
  vSwellSlope = aWave.w;
  vec3 worldPos = vec3(position.x + uCenter.x, aWave.x, position.z + uCenter.y);
  vWorldPos = worldPos;
  vNormal = vec3(aWave.y, sqrt(max(0.0, 1.0 - aWave.y * aWave.y - aWave.z * aWave.z)), aWave.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const fragmentShader = /* glsl */ `
${shadingChunk}
uniform sampler2D tSeabed;
uniform vec4 uSeabedRect; // xMin, zMin, 1 / bredde, 1 / lengde
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uTeal;
uniform vec3 uTurquoise;
uniform vec3 uShallow;
uniform vec3 uAqua;
uniform vec3 uSand;
uniform vec3 uFoam;
uniform float uSlopeGain;
uniform float uReliefGain;
uniform float uCrestWidth;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vSwellSlope;

void main() {
  vec3 n = normalize(vNormal);
  // Dønninger er slake (noen få grader). Helningen overdrives i lyssettingen så de tegner seg tydelig.
  vec3 steep = normalize(vec3(n.x * uSlopeGain, n.y, n.z * uSlopeGain));
  vec3 view = uViewDir;

  vec2 seabedUv = (vWorldPos.xz - uSeabedRect.xy) * uSeabedRect.zw;
  float depth = vWorldPos.y - texture(tSeabed, seabedUv).r;

  // Vannets egen farge etter dybde: sand som skinner gjennom innerst, turkis, så dypblått.
  vec3 body = mix(uSand, uAqua, smoothstep(0.0, 0.14, depth));
  body = mix(body, uShallow, smoothstep(0.1, 0.45, depth));
  body = mix(body, uTurquoise, smoothstep(0.4, 1.0, depth));
  body = mix(body, uTeal, smoothstep(0.95, 1.9, depth));
  body = mix(body, uMid, smoothstep(1.8, 3.4, depth));
  body = mix(body, uDeep, smoothstep(3.2, 6.5, depth));
  // Relieff sett ovenfra: siden av bølgen som vender inn mot land (ned på skjermen) er mørk,
  // baksiden lys, i tydelige trinn. Toppene er lysere og dalene mørkere.
  // Bare dønningen teller her, ellers drukner de lange linjene i småkrusning.
  float face = clamp(vSwellSlope * uReliefGain, -1.0, 1.0);
  face = floor(face * 2.0 + 0.5) / 2.0;
  body *= 1.0 - 0.26 * face + clamp(vWorldPos.y * 0.45, -0.14, 0.18);
  body *= mix(1.0, blobShadow(vWorldPos), 0.5);

  // Litt speiling av himmelen på flatene som vender bort.
  float cosView = max(dot(steep, view), 0.0);
  float fresnel = pow(1.0 - cosView, 4.0);
  vec3 color = mix(body, skyGradient(0.3), fresnel * 0.5);

  // En lys stripe langs toppen av hver dønning (der helningen snur).
  float crest = step(abs(vSwellSlope), uCrestWidth) * smoothstep(0.08, 0.16, vWorldPos.y);
  color = mix(color, uAqua, crest * 0.8);

  // Solglitter: spredte hvite piksler i retning sola, som blinker.
  float sparkle = hash21(floor(gl_FragCoord.xy) + floor(uTime * 5.0) * 17.0);
  vec3 facet = normalize(mix(n, steep, 0.45) + vec3(sparkle - 0.5, 0.0, fract(sparkle * 7.0) - 0.5) * 0.1);
  float glint = dot(reflect(-view, facet), uSunVisualDir);
  color = mix(color, vec3(1.0), step(0.994, glint) * step(0.55, fract(sparkle * 13.0)));

  // Skum langs strandkanten: en kant helt innerst og tynne linjer som driver innover.
  float wobble = valueNoise(vec2(vWorldPos.x * 0.35, uTime * 0.25));
  float edge = 0.03 + 0.025 * sin(uTime * 0.9 + vWorldPos.x * 0.21) + 0.04 * wobble;
  float line = step(abs(depth - 0.16 - 0.05 * sin(uTime * 0.6 + vWorldPos.x * 0.13) - 0.06 * wobble), 0.012);
  float foam = max(step(depth, edge), line * step(0.35, valueNoise(vec2(vWorldPos.x * 0.6, uTime * 0.15))));
  color = mix(color, uFoam, foam);

  writeOutput(applyFog(color, vWorldPos), mat3(viewMatrix) * n, 0.0);
}
`;

/**
 * Havflaten: ett stort rutenett som følger surferen. Rutene er små nær sentrum og vokser utover
 * mot horisonten. Hvert bilde hentes høydene fra bølgemodellen (sampleGrid) på CPU.
 */
export class OceanMesh {
  readonly mesh: THREE.Mesh;

  private readonly waves: WaveModel;
  private readonly side: number;
  /** Rutenettets forskyvninger fra sentrum (samme langs x og z). */
  private readonly offsets: Float32Array;
  private readonly xs: Float32Array;
  private readonly zs: Float32Array;
  private readonly heights: Float32Array;
  private readonly rippleWeight: Float32Array;
  private readonly waveAttribute: THREE.BufferAttribute;
  private readonly center: THREE.Vector2;

  constructor(waves: WaveModel, bathymetry: Bathymetry) {
    this.waves = waves;
    const o = CONFIG.ocean;
    const half = o.halfCells;
    const side = half * 2 + 1;
    this.side = side;

    // f(t) = extent · (a·t + (1 − a)·t^p): jevne ruter innerst, raskt voksende utover.
    const linear = (o.innerSpacing * half) / o.extent;
    this.offsets = new Float32Array(side);
    for (let i = 0; i < side; i++) {
      const t = (i - half) / half;
      const stretched = o.extent * (linear * Math.abs(t) + (1 - linear) * Math.pow(Math.abs(t), o.stretchPower));
      this.offsets[i] = Math.sign(t) * stretched;
    }
    this.xs = new Float32Array(side);
    this.zs = new Float32Array(side);
    this.heights = new Float32Array(side * side);

    this.rippleWeight = new Float32Array(side * side);
    const positions = new Float32Array(side * side * 3);
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const k = j * side + i;
        positions[k * 3] = this.offsets[i];
        positions[k * 3 + 2] = this.offsets[j];
        const distance = Math.hypot(this.offsets[i], this.offsets[j]);
        const fade = (distance - o.rippleFadeStart) / (o.rippleFadeEnd - o.rippleFadeStart);
        this.rippleWeight[k] = 1 - Math.min(1, Math.max(0, fade));
      }
    }
    const indices = new Uint16Array((side - 1) * (side - 1) * 6);
    let n = 0;
    for (let j = 0; j < side - 1; j++) {
      for (let i = 0; i < side - 1; i++) {
        const a = j * side + i;
        const b = a + 1;
        const c = a + side;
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
    this.waveAttribute = new THREE.BufferAttribute(new Float32Array(side * side * 4), 4);
    this.waveAttribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aWave', this.waveAttribute);
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));

    // Dybdekartet som tekstur, så vannfargen følger bunnen piksel for piksel.
    const seabedData = new Uint16Array(bathymetry.grid.length);
    for (let i = 0; i < seabedData.length; i++) seabedData[i] = THREE.DataUtils.toHalfFloat(bathymetry.grid[i]);
    const seabed = new THREE.DataTexture(
      seabedData,
      bathymetry.cols,
      bathymetry.rows,
      THREE.RedFormat,
      THREE.HalfFloatType,
    );
    seabed.minFilter = THREE.LinearFilter;
    seabed.magFilter = THREE.LinearFilter;
    seabed.unpackAlignment = 1;
    seabed.needsUpdate = true;

    this.center = new THREE.Vector2();
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        ...sharedUniforms,
        uCenter: { value: this.center },
        tSeabed: { value: seabed },
        uSeabedRect: {
          value: new THREE.Vector4(
            bathymetry.xMin - bathymetry.step / 2,
            bathymetry.zMin - bathymetry.step / 2,
            1 / (bathymetry.cols * bathymetry.step),
            1 / (bathymetry.rows * bathymetry.step),
          ),
        },
        uDeep: { value: new THREE.Color(COLORS.waterDeep) },
        uMid: { value: new THREE.Color(COLORS.waterMid) },
        uTeal: { value: new THREE.Color(COLORS.waterTeal) },
        uTurquoise: { value: new THREE.Color(COLORS.waterTurquoise) },
        uShallow: { value: new THREE.Color(COLORS.waterShallow) },
        uAqua: { value: new THREE.Color(COLORS.waterAqua) },
        uSand: { value: new THREE.Color(COLORS.sandDeep) },
        uFoam: { value: new THREE.Color(COLORS.foam) },
        uSlopeGain: { value: CONFIG.ocean.slopeGain },
        uReliefGain: { value: CONFIG.ocean.reliefGain },
        uCrestWidth: { value: CONFIG.ocean.crestLineWidth },
      },
      vertexShader,
      fragmentShader,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  /** Flytter rutenettet til (focusX, focusZ) og henter nye høyder og normaler fra bølgemodellen. */
  update(focusX: number, focusZ: number): void {
    const side = this.side;
    const snap = CONFIG.ocean.innerSpacing;
    // Sentrum snappes til rutestørrelsen så punktene nær surferen ikke «svømmer» når han flytter seg.
    const cx = Math.round(focusX / snap) * snap;
    const cz = Math.round(focusZ / snap) * snap;
    this.center.set(cx, cz);
    for (let i = 0; i < side; i++) {
      this.xs[i] = cx + this.offsets[i];
      this.zs[i] = cz + this.offsets[i];
    }

    const h = this.heights;
    const out = this.waveAttribute.array as Float32Array;
    const last = side - 1;

    // Først dønningen alene: helningen langs z brukes til relieffet i lyssettingen.
    this.waves.sampleSwellGrid(this.xs, this.zs, h);
    for (let j = 0; j < side; j++) {
      const j0 = j > 0 ? j - 1 : 0;
      const j1 = j < last ? j + 1 : last;
      const invDz = 1 / (this.zs[j1] - this.zs[j0]);
      for (let i = 0; i < side; i++) {
        out[(j * side + i) * 4 + 3] = (h[j1 * side + i] - h[j0 * side + i]) * invDz;
      }
    }

    // Så småkrusningen oppå, og normaler for hele flaten.
    this.waves.addRipplesToGrid(this.xs, this.zs, h, this.rippleWeight);
    for (let j = 0; j < side; j++) {
      const j0 = j > 0 ? j - 1 : 0;
      const j1 = j < last ? j + 1 : last;
      const invDz = 1 / (this.zs[j1] - this.zs[j0]);
      for (let i = 0; i < side; i++) {
        const i0 = i > 0 ? i - 1 : 0;
        const i1 = i < last ? i + 1 : last;
        const k = j * side + i;
        const gx = (h[j * side + i1] - h[j * side + i0]) / (this.xs[i1] - this.xs[i0]);
        const gz = (h[j1 * side + i] - h[j0 * side + i]) * invDz;
        const inv = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
        out[k * 4] = h[k];
        out[k * 4 + 1] = -gx * inv;
        out[k * 4 + 2] = -gz * inv;
      }
    }
    this.waveAttribute.needsUpdate = true;
  }
}
