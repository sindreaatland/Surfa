import { CONFIG } from '../../config';
import type { Bathymetry } from '../bathymetry/Bathymetry';
import { deepGroupSpeed, groupSpeed, waveNumber } from './dispersion';
import { SetScheduler, type WaveSpawn } from './SetScheduler';

const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI / 2;
/** Vannflaten tegnes og kjennes høyere enn bølgehøyden H som styrer shoaling og bryting. */
const SCALE = CONFIG.waves.heightExaggeration;

/** Dybdetabellen hver bølge slår opp fart og shoaling i. */
const TABLE_STEP = 0.05;
const TABLE_MAX_DEPTH = 24;
const TABLE_SIZE = Math.round(TABLE_MAX_DEPTH / TABLE_STEP) + 1;

/** Det bølgemodellen vet om vannet i ett punkt. */
export interface WaveSample {
  /** Vannflatens høyde over middelvannstand. */
  height: number;
  /** Flatenormalen (enhetsvektor). */
  nx: number;
  ny: number;
  nz: number;
  /** Strømhastigheten i vannet (m/s). */
  flowX: number;
  flowY: number;
  flowZ: number;
  /** Skum fra brytende bølger her (0–1). */
  foam: number;
  /** Høyden på bølgen skummet kommer fra (0 uten skum). */
  boreHeight: number;
  /**
   * Bølgen som har forsiden sin her (den høyeste hvis flere): høyde (0 = ingen), fart, retningen den
   * går i, hvor på bølgen punktet er (facePhase: 0 = kammen, negativ = foran kammen, i bølgelengder)
   * og hvor mye skum den har akkurat her langs kammen.
   */
  faceHeight: number;
  faceSpeed: number;
  faceDirX: number;
  faceDirZ: number;
  facePhase: number;
  faceFoam: number;
}

export function createWaveSample(): WaveSample {
  return {
    height: 0,
    nx: 0,
    ny: 1,
    nz: 0,
    flowX: 0,
    flowY: 0,
    flowZ: 0,
    foam: 0,
    boreHeight: 0,
    faceHeight: 0,
    faceSpeed: 0,
    faceDirX: 0,
    faceDirZ: -1,
    facePhase: 0,
    faceFoam: 0,
  };
}

/**
 * Formen på én bølge på tvers av kammen, som funksjon av s = avstand fra kammen i bølgelengder.
 * s = 0 er kammen, s = ±0,5 er dalene. Vinduet cos² gjør at nabobølger med én bølgelengdes avstand
 * summerer seg til et sammenhengende bølgetog.
 *
 * peak = 1 gir en ren sinus (dønning på dypt vann). Høyere peak gir en smal, høy kam og lange, flate
 * daler, slik bølger blir på grunt vann. skew forskyver fasen så forsiden (mot land, s < 0) blir bratt
 * og baksiden slak. Resultatet ganges med H/2.
 */
function crestProfile(s: number, peak: number, skew: number): number {
  const win = Math.cos(HALF_PI * s);
  const theta = TWO_PI * s - skew * (1 - Math.cos(TWO_PI * s));
  const base = 0.5 + 0.5 * Math.cos(theta);
  // Middelverdien trekkes fra så vannmengden er den samme uansett hvor spiss kammen er.
  const mean = 1 / Math.sqrt(Math.PI * (peak + 0.25));
  return win * win * 2 * (Math.pow(base, peak) - mean);
}

/** Den deriverte av crestProfile med hensyn på s. */
function crestProfileSlope(s: number, peak: number, skew: number): number {
  const win = Math.cos(HALF_PI * s);
  const theta = TWO_PI * s - skew * (1 - Math.cos(TWO_PI * s));
  const base = 0.5 + 0.5 * Math.cos(theta);
  const mean = 1 / Math.sqrt(Math.PI * (peak + 0.25));
  const shape = 2 * (Math.pow(base, peak) - mean);
  const dTheta = TWO_PI * (1 - skew * Math.sin(TWO_PI * s));
  const dShape = -peak * Math.pow(base, peak - 1) * Math.sin(theta) * dTheta;
  return -HALF_PI * Math.sin(Math.PI * s) * shape + win * win * dShape;
}

/**
 * Én dønning: en kamlinje z = crestZ(x) som vandrer inn mot land. Hvert punkt langs kammen har sin
 * egen fart, høyde og bølgelengde ut fra dybden der det er. Derfor bøyer kammen seg rundt banker
 * (refraksjon) og vokser på grunt vann (shoaling). Hvert punkt brekker for seg når bølgen blir for høy
 * for dybden, så bølgen brekker gradvis bortover langs en skrå banke (peeling).
 */
export class SwellWave {
  readonly spawn: WaveSpawn;
  readonly omega: number;
  age = 0;

  /** Per punkt langs kammen (x = crestXMin + i · crestSampleSpacing). */
  readonly crestZ: Float32Array;
  readonly height: Float32Array;
  readonly length: Float32Array;
  readonly speed: Float32Array;
  readonly depth: Float32Array;
  /** Helningen dz/dx på kamlinja. */
  readonly slope: Float32Array;
  readonly sharp: Float32Array;
  /** Hvor mye forsiden er brattere enn baksiden (0 = symmetrisk). */
  readonly skew: Float32Array;
  /** Andelen av bølgehøyden som er igjen etter bryting. */
  readonly energy: Float32Array;
  /** 1 der bølgen brekker akkurat nå. */
  readonly breaking: Uint8Array;
  /** Skum på forsiden: 0 → 1 mens leppa velter ned over fronten. */
  readonly foam: Float32Array;
  /** Lengden (meter) på skumteppet som ligger igjen bak kammen. */
  readonly foamTrail: Float32Array;

  /** Fart og shoaling-faktor som funksjon av dybde for denne bølgens periode. */
  readonly speedTable: Float32Array;
  readonly shoalTable: Float32Array;

  zMin = 0;
  zMax = 0;
  maxLength = 0;
  maxHeight = 0;

  constructor(spawn: WaveSpawn, sampleCount: number) {
    this.spawn = spawn;
    this.omega = TWO_PI / spawn.period;
    this.crestZ = new Float32Array(sampleCount);
    this.height = new Float32Array(sampleCount);
    this.length = new Float32Array(sampleCount);
    this.speed = new Float32Array(sampleCount);
    this.depth = new Float32Array(sampleCount);
    this.slope = new Float32Array(sampleCount);
    this.sharp = new Float32Array(sampleCount);
    this.skew = new Float32Array(sampleCount);
    this.breaking = new Uint8Array(sampleCount);
    this.foam = new Float32Array(sampleCount);
    this.foamTrail = new Float32Array(sampleCount);
    this.energy = new Float32Array(sampleCount).fill(1);

    const g = CONFIG.waves.gravity;
    const cg0 = deepGroupSpeed(spawn.period, g);
    this.speedTable = new Float32Array(TABLE_SIZE);
    this.shoalTable = new Float32Array(TABLE_SIZE);
    for (let i = 0; i < TABLE_SIZE; i++) {
      const d = Math.max(CONFIG.waves.minDepth, i * TABLE_STEP);
      const k = waveNumber(this.omega, d, g);
      this.speedTable[i] = this.omega / k;
      this.shoalTable[i] = Math.sqrt(cg0 / groupSpeed(this.omega, k, d));
    }
  }
}

interface Ripple {
  kx: number;
  kz: number;
  omega: number;
  amplitude: number;
  phase: number;
}

/**
 * Bølgemodellen: ÉN kilde til sannhet for vannflaten. Havmeshen og surferfysikken spør begge her.
 *
 * Modellen er tidsstyrt: update(dt) flytter dønningene innover, og sample()/sampleGrid() gir
 * vannflaten slik den er akkurat nå (this.time). Det er ingen væskesimulering – bare kamlinjer
 * som følger lineær bølgeteori over dybdekartet og brekker punkt for punkt, pluss analytisk småkrusning.
 */
export class WaveModel {
  time = 0;
  readonly waves: SwellWave[] = [];

  private readonly bathymetry: Bathymetry;
  private readonly scheduler: SetScheduler;
  private readonly sampleCount: number;
  private readonly spacing: number;
  private readonly xMin: number;
  private readonly scratch: Float32Array;
  private readonly ripples: Ripple[];
  private readonly spawns: WaveSpawn[] = [];

  // Arbeidsminne for sampleGrid.
  private sinA = new Float32Array(0);
  private cosA = new Float32Array(0);

  constructor(bathymetry: Bathymetry, seed = 1234) {
    const w = CONFIG.waves;
    this.bathymetry = bathymetry;
    this.scheduler = new SetScheduler(seed);
    this.spacing = w.crestSampleSpacing;
    this.xMin = w.crestXMin;
    this.sampleCount = Math.round((w.crestXMax - w.crestXMin) / w.crestSampleSpacing) + 1;
    this.scratch = new Float32Array(this.sampleCount);

    this.ripples = CONFIG.ripples.map((r, i) => {
      const k = TWO_PI / r.wavelength;
      const dir = (r.directionDeg * Math.PI) / 180;
      // Krusningen går inn mot land (−z), dreid med directionDeg.
      return {
        kx: k * Math.sin(dir),
        kz: -k * Math.cos(dir),
        omega: Math.sqrt(w.gravity * k),
        amplitude: r.amplitude,
        phase: i * 2.4,
      };
    });
  }

  /** Simulerer en stund ved oppstart så det allerede er dønninger på vei inn. */
  prewarm(): void {
    const step = 0.25;
    for (let t = 0; t < CONFIG.waves.prewarmSeconds; t += step) this.update(step);
  }

  /** Flytter alle dønninger dt sekunder fram og sender ut nye fra sett-planen. */
  update(dt: number): void {
    this.time += dt;

    this.spawns.length = 0;
    this.scheduler.update(dt, this.spawns);
    for (const spawn of this.spawns) this.spawnWave(spawn);

    for (let i = this.waves.length - 1; i >= 0; i--) {
      const wave = this.waves[i];
      wave.age += dt;
      this.stepWave(wave, dt);
      const spent = wave.age > 20 && wave.maxHeight < 0.01;
      if (spent || wave.zMax < -5) this.waves.splice(i, 1);
    }
  }

  private spawnWave(spawn: WaveSpawn): void {
    const wave = new SwellWave(spawn, this.sampleCount);
    const tan = Math.tan((spawn.directionDeg * Math.PI) / 180);
    for (let i = 0; i < this.sampleCount; i++) {
      wave.crestZ[i] = CONFIG.waves.spawnZ + (this.xMin + i * this.spacing) * tan;
    }
    this.stepWave(wave, 0);
    this.waves.push(wave);
  }

  /**
   * Ett tidssteg for én dønning. Kamlinja flyttes langs sin egen normal med den lokale bølgefarten
   * (dZ/dt = −c · √(1 + (dZ/dx)²)), og høyden følger shoaling-faktoren for dybden.
   */
  private stepWave(wave: SwellWave, dt: number): void {
    const w = CONFIG.waves;
    const n = this.sampleCount;
    const Z = wave.crestZ;
    const next = this.scratch;
    const period = wave.spawn.period;
    const H0 = wave.spawn.height;

    let zMin = Infinity;
    let zMax = -Infinity;
    let maxLength = 0;
    let maxHeight = 0;

    for (let i = 0; i < n; i++) {
      const a = i > 0 ? i - 1 : 0;
      const b = i < n - 1 ? i + 1 : n - 1;
      const slope = Math.max(-1.5, Math.min(1.5, (Z[b] - Z[a]) / ((b - a) * this.spacing)));

      const rawDepth = -this.bathymetry.height(this.xMin + i * this.spacing, Z[i]);
      const depth = Math.max(w.minDepth, rawDepth);
      const ti = Math.min(TABLE_SIZE - 1.001, depth / TABLE_STEP);
      const t0 = ti | 0;
      const tf = ti - t0;
      const speed = wave.speedTable[t0] + (wave.speedTable[t0 + 1] - wave.speedTable[t0]) * tf;
      const shoal = wave.shoalTable[t0] + (wave.shoalTable[t0 + 1] - wave.shoalTable[t0]) * tf;

      const potential = H0 * shoal;
      let height = potential * wave.energy[i];
      const waterDepth = Math.max(0, rawDepth);

      // Bryting: bølgen brekker der den blir for høy for dybden. Et punkt ved siden av et som allerede
      // brekker, brekker litt lettere – slik brer brytingen seg bortover kammen. Den slutter å brekke
      // (reformerer) når høyden har falt langt nok.
      let breaking = wave.breaking[i];
      const spread = wave.breaking[a] || wave.breaking[b] ? w.breakSpread : 1;
      if (!breaking && height > w.breakRatio * spread * waterDepth) breaking = 1;
      else if (breaking && height < w.reformRatio * waterDepth) breaking = 0;
      wave.breaking[i] = breaking;

      if (breaking && height > 0) {
        // En brytende bølge mister energi og faller mot en stabil høyde for dybden.
        const stable = w.stableRatio * waterDepth;
        const decayed = stable + (height - stable) * Math.exp((-w.breakDecay * speed * dt) / depth);
        wave.energy[i] *= decayed / height;
        height = decayed;
      }

      // Skum: velter raskt ned over forsiden når bølgen brekker, og et teppe blir liggende igjen bak.
      const foamRate = breaking ? w.foamRise : -w.foamFade;
      wave.foam[i] = Math.min(1, Math.max(0, wave.foam[i] + foamRate * dt));
      wave.foamTrail[i] = breaking
        ? Math.min(w.foamTrailMax, wave.foamTrail[i] + speed * dt)
        : Math.max(0, wave.foamTrail[i] - w.foamTrailFade * dt);

      wave.slope[i] = slope;
      wave.depth[i] = depth;
      wave.speed[i] = speed;
      wave.length[i] = speed * period;
      wave.height[i] = height;
      const steepness = height / depth;
      wave.sharp[i] = Math.min(w.crestPeakMax, 1 + w.crestPeakGain * steepness * steepness);
      wave.skew[i] = Math.min(w.skewMax, Math.max(0, (steepness - w.skewStart) * w.skewGain));
      next[i] = Z[i] - speed * Math.sqrt(1 + slope * slope) * dt;

      if (height > maxHeight) maxHeight = height;
      if (wave.length[i] > maxLength) maxLength = wave.length[i];
    }

    const smooth = Math.min(0.2, w.crestSmoothing * dt);
    for (let i = 0; i < n; i++) {
      const a = next[i > 0 ? i - 1 : 0];
      const b = next[i < n - 1 ? i + 1 : n - 1];
      const z = next[i] + smooth * (a - 2 * next[i] + b);
      Z[i] = z;
      if (z < zMin) zMin = z;
      if (z > zMax) zMax = z;
    }

    wave.zMin = zMin;
    wave.zMax = zMax;
    wave.maxLength = maxLength;
    wave.maxHeight = maxHeight;
  }

  /** Vannflatens høyde i (x, z) akkurat nå. */
  height(x: number, z: number): number {
    const f = Math.min(this.sampleCount - 1.001, Math.max(0, (x - this.xMin) / this.spacing));
    const i = f | 0;
    const t = f - i;
    let h = 0;
    for (const wave of this.waves) {
      if (z > wave.zMax + wave.maxLength || z < wave.zMin - wave.maxLength) continue;
      const crest = wave.crestZ[i] + (wave.crestZ[i + 1] - wave.crestZ[i]) * t;
      const length = wave.length[i] + (wave.length[i + 1] - wave.length[i]) * t;
      const s = (z - crest) / length;
      if (s <= -1 || s >= 1) continue;
      const H = wave.height[i] + (wave.height[i + 1] - wave.height[i]) * t;
      const beta = wave.sharp[i] + (wave.sharp[i + 1] - wave.sharp[i]) * t;
      const skew = wave.skew[i] + (wave.skew[i + 1] - wave.skew[i]) * t;
      h += 0.5 * SCALE * H * crestProfile(s, beta, skew);
    }
    for (const r of this.ripples) {
      h += r.amplitude * Math.sin(r.kx * x + r.kz * z - r.omega * this.time + r.phase);
    }
    return h;
  }

  /** Høyde, normal og strømhastighet i (x, z) akkurat nå. Skriver til out og returnerer den. */
  sample(x: number, z: number, out: WaveSample): WaveSample {
    const f = Math.min(this.sampleCount - 1.001, Math.max(0, (x - this.xMin) / this.spacing));
    const i = f | 0;
    const t = f - i;

    let h = 0;
    let gx = 0;
    let gz = 0;
    let fx = 0;
    let fy = 0;
    let fz = 0;
    let foamHere = 0;
    let boreHeight = 0;
    out.faceHeight = 0;
    out.faceSpeed = 0;
    out.facePhase = 0;
    out.faceFoam = 0;
    const w = CONFIG.waves;

    for (const wave of this.waves) {
      if (z > wave.zMax + wave.maxLength || z < wave.zMin - wave.maxLength) continue;
      const crest = wave.crestZ[i] + (wave.crestZ[i + 1] - wave.crestZ[i]) * t;
      const length = wave.length[i] + (wave.length[i + 1] - wave.length[i]) * t;
      const s = (z - crest) / length;
      if (s <= -1 || s >= 1) continue;
      const H = wave.height[i] + (wave.height[i + 1] - wave.height[i]) * t;
      if (H < 1e-4) continue;
      const foam = wave.foam[i] + (wave.foam[i + 1] - wave.foam[i]) * t;
      const trail = wave.foamTrail[i] + (wave.foamTrail[i + 1] - wave.foamTrail[i]) * t;
      const beta = wave.sharp[i] + (wave.sharp[i + 1] - wave.sharp[i]) * t;
      const skew = wave.skew[i] + (wave.skew[i + 1] - wave.skew[i]) * t;
      const slope = wave.slope[i] + (wave.slope[i + 1] - wave.slope[i]) * t;
      const speed = wave.speed[i] + (wave.speed[i + 1] - wave.speed[i]) * t;
      const depth = Math.max(0.5, wave.depth[i] + (wave.depth[i + 1] - wave.depth[i]) * t);
      const norm = Math.sqrt(1 + slope * slope);

      const eta = 0.5 * SCALE * H * crestProfile(s, beta, skew);
      const dEta = (0.5 * SCALE * H * crestProfileSlope(s, beta, skew)) / length;
      h += eta;
      gx += -dEta * slope;
      gz += dEta;

      // Strøm: vannet under en kam går med bølgen, under en dal går det mot (gruntvannsteori).
      const u = (speed * eta) / (depth * SCALE);
      fx += (u * slope) / norm;
      fz += -u / norm;
      fy += dEta * speed * norm;

      // Skumveggen: brutt vann som veltes framover med nesten bølgens egen fart og tar brettet med seg.
      // Teppet bak drar også, men svakere jo lenger bak kammen.
      if (s > -0.3 && s < 0.08 && H > out.faceHeight) {
        out.faceHeight = H;
        out.faceSpeed = speed;
        out.faceDirX = slope / norm;
        out.faceDirZ = -1 / norm;
        out.facePhase = s;
        out.faceFoam = foam;
      }

      const dz = z - crest;
      let bore = 0;
      if (dz <= 0 && dz > -foam * (w.foamFrontLength + H * 1.5)) bore = foam;
      else if (dz > 0 && dz < trail) bore = 0.4 * Math.min(1, trail / 4) * (1 - dz / trail);
      if (bore > 0) {
        const push = speed * w.boreFlow * bore;
        fx += (push * slope) / norm;
        fz += -push / norm;
        if (bore > foamHere) {
          foamHere = bore;
          boreHeight = H;
        }
      }
    }

    for (const r of this.ripples) {
      const phase = r.kx * x + r.kz * z - r.omega * this.time + r.phase;
      const cos = r.amplitude * Math.cos(phase);
      h += r.amplitude * Math.sin(phase);
      gx += cos * r.kx;
      gz += cos * r.kz;
    }

    const inv = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
    out.height = h;
    out.nx = -gx * inv;
    out.ny = inv;
    out.nz = -gz * inv;
    out.flowX = fx;
    out.flowY = fy;
    out.flowZ = fz;
    out.foam = foamHere;
    out.boreHeight = boreHeight;
    return out;
  }

  /**
   * Dønningenes høyde i et helt rutenett (xs × zs) på én gang – den raske veien havmeshen bruker.
   * Samme formler som height(), men kamlinja interpoleres bare én gang per kolonne.
   * Småkrusningen legges på etterpå med addRipplesToGrid(). foamOut får skummet (0–1) i hvert punkt.
   */
  sampleSwellGrid(xs: Float32Array, zs: Float32Array, out: Float32Array, foamOut: Float32Array): void {
    const cols = xs.length;
    const rows = zs.length;
    const frontLength = CONFIG.waves.foamFrontLength;
    out.fill(0);
    foamOut.fill(0);

    for (const wave of this.waves) {
      const zLo = wave.zMin - wave.maxLength;
      const zHi = wave.zMax + wave.maxLength;
      let j0 = 0;
      while (j0 < rows && zs[j0] < zLo) j0++;
      let j1 = rows - 1;
      while (j1 >= j0 && zs[j1] > zHi) j1--;
      if (j0 > j1) continue;

      for (let i = 0; i < cols; i++) {
        const f = Math.min(this.sampleCount - 1.001, Math.max(0, (xs[i] - this.xMin) / this.spacing));
        const k = f | 0;
        const t = f - k;
        const H = wave.height[k] + (wave.height[k + 1] - wave.height[k]) * t;
        const crest = wave.crestZ[k] + (wave.crestZ[k + 1] - wave.crestZ[k]) * t;
        const invLength = 1 / (wave.length[k] + (wave.length[k + 1] - wave.length[k]) * t);
        const beta = wave.sharp[k] + (wave.sharp[k + 1] - wave.sharp[k]) * t;
        const skew = wave.skew[k] + (wave.skew[k + 1] - wave.skew[k]) * t;
        const amplitude = 0.5 * SCALE * H;
        if (H >= 1e-4) {
          for (let j = j0; j <= j1; j++) {
            const s = (zs[j] - crest) * invLength;
            if (s > -1 && s < 1) out[j * cols + i] += amplitude * crestProfile(s, beta, skew);
          }
        }

        // Skum: fra kammen og ned over forsiden (vokser med foam), og et teppe bakover som tynnes ut.
        const foam = wave.foam[k] + (wave.foam[k + 1] - wave.foam[k]) * t;
        const trail = wave.foamTrail[k] + (wave.foamTrail[k + 1] - wave.foamTrail[k]) * t;
        if (foam > 0.01 || trail > 0.2) {
          const front = foam * (frontLength + H * 1.5);
          const trailStrength = Math.min(1, trail / 4);
          for (let j = j0; j <= j1; j++) {
            const dz = zs[j] - crest;
            let value = 0;
            if (dz <= 0 && dz > -front) value = foam;
            else if (dz > 0 && dz < trail) {
              // Tett rett bak kammen, så tynnes teppet raskt ut til spredte flak.
              const fade = 1 - dz / trail;
              value = trailStrength * fade * fade * 0.75;
            }
            if (value > foamOut[j * cols + i]) foamOut[j * cols + i] = value;
          }
        }
      }
    }

  }

  /**
   * Legger småkrusningen oppå et rutenett. weight (per punkt, rad for rad) toner den ut der rutene
   * er for grove til å vise den.
   */
  addRipplesToGrid(xs: Float32Array, zs: Float32Array, out: Float32Array, rippleWeight: Float32Array): void {
    const cols = xs.length;
    const rows = zs.length;
    // sin(A + B) = sin A · cos B + cos A · sin B, så sinus regnes bare per rad og kolonne.
    if (this.sinA.length !== cols) {
      this.sinA = new Float32Array(cols);
      this.cosA = new Float32Array(cols);
    }
    for (const r of this.ripples) {
      for (let i = 0; i < cols; i++) {
        const a = r.kx * xs[i] - r.omega * this.time + r.phase;
        this.sinA[i] = Math.sin(a);
        this.cosA[i] = Math.cos(a);
      }
      for (let j = 0; j < rows; j++) {
        const b = r.kz * zs[j];
        const sinB = r.amplitude * Math.sin(b);
        const cosB = r.amplitude * Math.cos(b);
        const row = j * cols;
        for (let i = 0; i < cols; i++) {
          const weight = rippleWeight[row + i];
          if (weight > 0) out[row + i] += weight * (this.sinA[i] * cosB + this.cosA[i] * sinB);
        }
      }
    }
  }
}
