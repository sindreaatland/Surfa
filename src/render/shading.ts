import * as THREE from 'three';
import { CONFIG } from '../config';
import { COLORS } from './palette';

/**
 * Felles lys, tåke og utdata for alle materialer i scenen.
 *
 * Hvert materiale skriver to ting (MRT):
 *   0: farge
 *   1: normal i kamerarommet + en maske som styrer omriss i etterbehandlingen
 *      (0 = ingen omriss, 0,5 = bare dybdekanter, 1 = dybde- og normalkanter)
 */

// Fargene i dette prosjektet er rene sRGB-verdier hele veien (paletten er fasit), uten lineær konvertering.
THREE.ColorManagement.enabled = false;

const deg = Math.PI / 180;

function direction(azimuthDeg: number, elevationDeg: number): THREE.Vector3 {
  const az = azimuthDeg * deg;
  const el = elevationDeg * deg;
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
}

/** Uniformer som deles (samme objekt) av alle materialer, så de oppdateres ett sted. */
export const sharedUniforms = {
  /** Retningen toon-lyset kommer fra. */
  uSunDir: { value: direction(CONFIG.light.lightAzimuthDeg, CONFIG.light.lightElevationDeg) },
  /** Retningen til den synlige sola på himmelen. */
  uSunVisualDir: { value: direction(CONFIG.light.sunAzimuthDeg, CONFIG.light.sunElevationDeg) },
  uSkyHaze: { value: new THREE.Color(COLORS.haze) },
  uSkyLow: { value: new THREE.Color(COLORS.skyLow) },
  uSkyMid: { value: new THREE.Color(COLORS.skyMid) },
  uSkyHigh: { value: new THREE.Color(COLORS.skyHigh) },
  uSkyZenith: { value: new THREE.Color(COLORS.skyZenith) },
  uBands: { value: CONFIG.light.bands.map((b) => new THREE.Vector3(b[0], b[1], b[2])) },
  uBandEdges: { value: new THREE.Vector3(...CONFIG.light.bandEdges) },
  uFogColor: { value: new THREE.Color(COLORS.haze) },
  uFogDensity: { value: CONFIG.fog.density },
  uTime: { value: 0 },
  /** Punktet kameraet ser på, og retningen fra scenen mot kameraet (lik for alle piksler). */
  uViewCenter: { value: new THREE.Vector3() },
  uViewDir: { value: new THREE.Vector3(0, 1, 0) },
  /** Surferens posisjon, brukt til en enkel skygge på sand og vann. */
  uShadowPos: { value: new THREE.Vector3() },
  uShadowRadius: { value: 0.6 },
};

export const OUTLINE_NONE = 0;
export const OUTLINE_DEPTH = 0.5;
export const OUTLINE_FULL = 1;

/** GLSL som limes inn i fragmentshaderne. */
export const shadingChunk = /* glsl */ `
precision highp float;

layout(location = 0) out highp vec4 outColor;
layout(location = 1) out highp vec4 outNormal;

uniform vec3 uSunDir;
uniform vec3 uSunVisualDir;
uniform vec3 uSkyHaze;
uniform vec3 uSkyLow;
uniform vec3 uSkyMid;
uniform vec3 uSkyHigh;
uniform vec3 uSkyZenith;
uniform vec3 uBands[4];
uniform vec3 uBandEdges;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform vec3 uShadowPos;
uniform vec3 uViewCenter;
uniform vec3 uViewDir;
uniform float uShadowRadius;

// Toon-lys: n·l deles i fire trinn i stedet for en jevn overgang.
vec3 toonLight(vec3 n) {
  float ndl = dot(normalize(n), uSunDir);
  vec3 light = uBands[0];
  light = mix(light, uBands[1], step(uBandEdges.x, ndl));
  light = mix(light, uBands[2], step(uBandEdges.y, ndl));
  light = mix(light, uBands[3], step(uBandEdges.z, ndl));
  return light;
}

// Himmelfargen i en gitt høyde over horisonten (e = sinus til høydevinkelen).
// Brukes både av himmelen og av speilingen i vannet.
vec3 skyGradient(float e) {
  vec3 c = uSkyHaze;
  c = mix(c, uSkyLow, smoothstep(0.0, 0.09, e));
  c = mix(c, uSkyMid, smoothstep(0.07, 0.24, e));
  c = mix(c, uSkyHigh, smoothstep(0.2, 0.48, e));
  c = mix(c, uSkyZenith, smoothstep(0.42, 0.85, e));
  return c;
}

float fogFactor(float dist) {
  float f = uFogDensity * dist;
  return 1.0 - exp(-f * f);
}

// Kameraet er ortografisk, så «avstand» måles langs bakken fra midten av bildet (uViewCenter).
vec3 applyFog(vec3 color, vec3 worldPos) {
  return mix(color, uFogColor, fogFactor(distance(worldPos.xz, uViewCenter.xz)));
}

// Rund skygge under surferen, forskjøvet bort fra sola.
float blobShadow(vec3 worldPos) {
  vec2 offset = -uSunDir.xz / max(uSunDir.y, 0.2) * max(uShadowPos.y - worldPos.y, 0.0);
  float d = distance(worldPos.xz, uShadowPos.xz + offset);
  return 1.0 - 0.3 * step(d, uShadowRadius);
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void writeOutput(vec3 color, vec3 viewNormal, float outlineMask) {
  outColor = vec4(color, 1.0);
  outNormal = vec4(normalize(viewNormal) * 0.5 + 0.5, outlineMask);
}
`;

const toonVertex = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewNormal;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = mat3(modelMatrix) * normal;
  vViewNormal = normalMatrix * normal;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const toonFragment = /* glsl */ `
${shadingChunk}
uniform vec3 uColor;
uniform float uOutline;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewNormal;

void main() {
  vec3 color = uColor * toonLight(vWorldNormal);
  writeOutput(applyFog(color, vWorldPos), vViewNormal, uOutline);
}
`;

/** Ensfarget toon-materiale til figurer og småting. */
export function createToonMaterial(color: string, outline = OUTLINE_FULL): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      ...sharedUniforms,
      uColor: { value: new THREE.Color(color) },
      uOutline: { value: outline },
    },
    vertexShader: toonVertex,
    fragmentShader: toonFragment,
  });
}
