import * as THREE from 'three';
import { CONFIG } from '../config';
import { PALETTE, hexToRgb, rgbToOklab } from './palette';
import './shading';

/** Ekstra piksler rundt bildet, så det ferdige bildet kan forskyves under én piksel uten hull i kanten. */
const BORDER = 1;

const postVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const postFragment = /* glsl */ `
precision highp float;

layout(location = 0) out highp vec4 outColor;

uniform sampler2D tColor;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uNear;
uniform float uFar;
uniform float uPixelAngle;
uniform vec3 uPaletteRgb[${PALETTE.length}];
uniform vec3 uPaletteLab[${PALETTE.length}];
uniform float uDither;
uniform float uDarken;
uniform float uHighlight;
uniform float uDepthThreshold;
uniform float uNormalThreshold;

varying vec2 vUv;

const float bayer[16] = float[16](
  0.0, 8.0, 2.0, 10.0,
  12.0, 4.0, 14.0, 6.0,
  3.0, 11.0, 1.0, 9.0,
  15.0, 7.0, 13.0, 5.0
);

float linearDepth(vec2 uv) {
  float ndc = texture(tDepth, uv).r * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - ndc * (uFar - uNear));
}

vec3 toOklab(vec3 c) {
  vec3 lin = pow(max(c, 0.0), vec3(2.2));
  vec3 lms = vec3(
    dot(lin, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
    dot(lin, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
    dot(lin, vec3(0.0883024619, 0.2817188376, 0.6299787005))
  );
  lms = pow(lms, vec3(1.0 / 3.0));
  return vec3(
    dot(lms, vec3(0.2104542553, 0.7936177850, -0.0040720468)),
    dot(lms, vec3(1.9779984951, -2.4285922050, 0.4505937099)),
    dot(lms, vec3(0.0259040371, 0.7827717662, -0.8086757660))
  );
}

void main() {
  vec3 color = texture(tColor, vUv).rgb;
  vec4 normalSample = texture(tNormal, vUv);
  float mask = normalSample.a;

  // Omriss. Dybdekant: naboen ligger mye lenger bak -> mørk kant på den nærmeste flaten.
  // Normalkant: samme flate, men normalen knekker -> lys kant (bare på flater med full maske).
  if (mask > 0.25) {
    float depth = linearDepth(vUv);
    vec3 normal = normalSample.xyz * 2.0 - 1.0;
    // Flater som ses på skrå har stor dybdeforskjell fra piksel til piksel uten at det er en kant.
    float nz = clamp(abs(normal.z), 0.04, 1.0);
    float grazing = sqrt(1.0 - nz * nz) / nz;
    float threshold = depth * (uDepthThreshold + 2.5 * uPixelAngle * grazing);

    float depthEdge = 0.0;
    float normalEdge = 0.0;
    vec2 offsets[4] = vec2[4](vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0));
    for (int i = 0; i < 4; i++) {
      vec2 uv = vUv + offsets[i] * uTexel;
      float diff = linearDepth(uv) - depth;
      depthEdge = max(depthEdge, step(threshold, diff));
      if (mask > 0.75) {
        vec4 other = texture(tNormal, uv);
        vec3 otherNormal = other.xyz * 2.0 - 1.0;
        float sameSurface = step(abs(diff), threshold) * step(0.75, other.a);
        float bend = 1.0 - dot(normal, otherNormal);
        // Bare den ene siden av knekken lyses opp, ellers blir kanten to piksler bred.
        float side = step(0.0, dot(normal - otherNormal, vec3(1.0, 1.0, 1.0)));
        normalEdge = max(normalEdge, sameSurface * side * step(uNormalThreshold, bend));
      }
    }
    if (depthEdge > 0.5) {
      color *= vec3(uDarken * 0.9, uDarken * 0.92, uDarken * 1.15);
    } else if (normalEdge > 0.5) {
      color *= uHighlight;
    }
  }

  // Ordnet dithering (Bayer 4x4) og kvantisering til nærmeste palettfarge i OKLab.
  ivec2 p = ivec2(gl_FragCoord.xy) & 3;
  float threshold = (bayer[p.y * 4 + p.x] + 0.5) / 16.0 - 0.5;
  vec3 lab = toOklab(clamp(color + threshold * uDither, 0.0, 1.0));

  float best = 1e9;
  vec3 result = color;
  for (int i = 0; i < ${PALETTE.length}; i++) {
    vec3 d = lab - uPaletteLab[i];
    float dist = dot(d, d);
    if (dist < best) {
      best = dist;
      result = uPaletteRgb[i];
    }
  }
  outColor = vec4(result, 1.0);
}
`;

/**
 * Pixel-art-pipelinen:
 *   1. Scenen rendres til et lavoppløselig mål (farge + normal/maske + dybde).
 *   2. Ett etterbehandlingspass legger på omriss, dithering og palett, rett til et lavoppløselig lerret.
 *   3. Nettleseren skalerer lerretet opp med nærmeste nabo og et helt antall skjermpiksler per piksel.
 *
 * For å unngå «pixel crawl» snapper kameraet til pikselrutenettet (se CameraRig). Resten – brøkdelen av
 * en piksel – tas igjen ved å forskyve det ferdige lerretet, så bevegelsen fortsatt er myk.
 */
export class PixelRenderer {
  readonly canvas: HTMLCanvasElement;
  /** Størrelsen på det synlige lavoppløselige bildet. */
  width = 320;
  height = 180;
  /** Antall fysiske skjermpiksler per lavoppløselig piksel. */
  scale = 4;
  /** Forskyvning (CSS-piksler) som sentrerer bildet når det er litt større enn skjermen. */
  offsetX = 0;
  offsetY = 0;
  /** Kalles etter at størrelsen er endret. */
  onResize: (() => void) | null = null;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly container: HTMLElement;
  private target: THREE.WebGLRenderTarget;
  private readonly postScene = new THREE.Scene();
  private readonly postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly postMaterial: THREE.ShaderMaterial;
  private dpr = 1;

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setPixelRatio(1);
    this.renderer.autoClear = true;
    this.canvas = this.renderer.domElement;
    container.appendChild(this.canvas);

    this.target = this.createTarget(4, 4);

    const o = CONFIG.render.outline;
    const rgb = PALETTE.map(hexToRgb);
    this.postMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: null },
        tNormal: { value: null },
        tDepth: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uNear: { value: CONFIG.render.near },
        uFar: { value: CONFIG.render.far },
        uPixelAngle: { value: 0.004 },
        uPaletteRgb: { value: rgb.map((c) => new THREE.Vector3(...c)) },
        uPaletteLab: { value: rgb.map((c) => new THREE.Vector3(...rgbToOklab(...c))) },
        uDither: { value: CONFIG.render.ditherStrength },
        uDarken: { value: o.darken },
        uHighlight: { value: o.highlight },
        uDepthThreshold: { value: o.depthThreshold },
        uNormalThreshold: { value: o.normalThreshold },
      },
      vertexShader: postVertex,
      fragmentShader: postFragment,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMaterial);
    quad.frustumCulled = false;
    this.postScene.add(quad);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private createTarget(width: number, height: number): THREE.WebGLRenderTarget {
    const target = new THREE.WebGLRenderTarget(width, height, {
      count: 2,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      depthTexture: new THREE.DepthTexture(width, height),
    });
    return target;
  }

  /** Brennvidden i lavoppløselige piksler: én piksel midt i bildet dekker 1/focalPixels radianer. */
  get focalPixels(): number {
    return this.height / 2 / Math.tan((CONFIG.render.fovYDeg * Math.PI) / 360);
  }

  /** Setter kameraets projeksjon så det synlige bildet får riktig synsfelt (kanten kommer i tillegg). */
  applyProjection(camera: THREE.PerspectiveCamera): void {
    const bufferW = this.width + 2 * BORDER;
    const bufferH = this.height + 2 * BORDER;
    const halfFov = (CONFIG.render.fovYDeg * Math.PI) / 360;
    camera.fov = (2 * Math.atan((Math.tan(halfFov) * bufferH) / this.height) * 180) / Math.PI;
    camera.aspect = bufferW / bufferH;
    camera.near = CONFIG.render.near;
    camera.far = CONFIG.render.far;
    camera.updateProjectionMatrix();
  }

  /** Velger en heltallig oppskalering og en lavoppløselig størrelse som fyller skjermen. */
  resize(): void {
    this.dpr = window.devicePixelRatio || 1;
    const physicalW = Math.max(1, Math.round(this.container.clientWidth * this.dpr));
    const physicalH = Math.max(1, Math.round(this.container.clientHeight * this.dpr));
    this.scale = Math.max(1, Math.round(Math.sqrt((physicalW * physicalH) / CONFIG.render.targetPixels)));
    this.width = Math.ceil(physicalW / this.scale);
    this.height = Math.ceil(physicalH / this.scale);

    const bufferW = this.width + 2 * BORDER;
    const bufferH = this.height + 2 * BORDER;
    this.renderer.setSize(bufferW, bufferH, false);
    this.target.dispose();
    this.target.depthTexture?.dispose();
    this.target = this.createTarget(bufferW, bufferH);

    const u = this.postMaterial.uniforms;
    u.tColor.value = this.target.textures[0];
    u.tNormal.value = this.target.textures[1];
    u.tDepth.value = this.target.depthTexture;
    u.uTexel.value.set(1 / bufferW, 1 / bufferH);
    u.uPixelAngle.value = 1 / this.focalPixels;

    const cssScale = this.scale / this.dpr;
    this.canvas.style.width = `${bufferW * cssScale}px`;
    this.canvas.style.height = `${bufferH * cssScale}px`;
    // Bildet er opptil én lavoppløselig piksel større enn skjermen; sentrer det.
    this.offsetX = -Math.floor((this.width * this.scale - physicalW) / 2) / this.dpr;
    this.offsetY = -Math.floor((this.height * this.scale - physicalH) / 2) / this.dpr;
    this.applyShift(0, 0);
    this.onResize?.();
  }

  private applyShift(shiftX: number, shiftY: number): void {
    // Forskyvningen rundes til hele skjermpiksler, ellers blir pikslene ujevnt store.
    const sx = Math.round(Math.max(-1, Math.min(1, shiftX)) * this.scale);
    const sy = Math.round(Math.max(-1, Math.min(1, shiftY)) * this.scale);
    const x = this.offsetX + (sx - BORDER * this.scale) / this.dpr;
    const y = this.offsetY + (-sy - BORDER * this.scale) / this.dpr;
    this.canvas.style.transform = `translate(${x}px, ${y}px)`;
  }

  /**
   * Rendrer ett bilde. shiftX/shiftY er brøkdelen av en lavoppløselig piksel (x mot høyre, y opp) som
   * det ferdige bildet skal forskyves med – se CameraRig.
   */
  render(scene: THREE.Scene, camera: THREE.Camera, shiftX: number, shiftY: number): void {
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
    this.applyShift(shiftX, shiftY);
  }
}
