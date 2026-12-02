import { CONFIG } from '../../config';
import type { Bathymetry } from '../bathymetry/Bathymetry';
import { deepGroupSpeed, groupSpeed, waveNumber } from './dispersion';
import { SetScheduler, type WaveSpawn } from './SetScheduler';

const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI / 2;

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
}

export function createWaveSample(): WaveSample {
  return { height: 0, nx: 0, ny: 1, nz: 0, flowX: 0, flowY: 0, flowZ: 0 };
}

/**
 * Formen på én bølge på tvers av kammen, som funksjon av s = avstand fra kammen i bølgelengder.
 * s = 0 er kammen, s = ±0,5 er dalene. Vinduet cos² gjør at nabobølger med én bølgelengdes avstand
 * summerer seg til et sammenhengende bølgetog. beta gir spissere kam og flatere dal (Stokes).
 */
function crestProfile(s: number, beta: number): number {
  const win = Math.cos(HALF_PI * s);
  const c1 = Math.cos(TWO_PI * s);
  return win * win * (c1 + beta * (2 * c1 * c1 - 1));
}

/** Den deriverte av crestProfile med hensyn på s. */
function crestProfileSlope(s: number, beta: number): number {
  const win = Math.cos(HALF_PI * s);
  const c1 = Math.cos(TWO_PI * s);
  const shape = c1 + beta * (2 * c1 * c1 - 1);
  const dShape = -TWO_PI * Math.sin(TWO_PI * s) - 2 * TWO_PI * beta * Math.sin(2 * TWO_PI * s);
  return -HALF_PI * Math.sin(Math.PI * s) * shape + win * win * dShape;
}

/**
 * Én dønning: en kamlinje z = crestZ(x) som vandrer inn mot land. Hvert punkt langs kammen har sin
 * egen fart, høyde og bølgelengde ut fra dybden der det er. Derfor bøyer kammen seg rundt banker
 * (refraksjon) og vokser på grunt vann (shoaling). I Fase 2 er det disse punktene som brekker.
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
  /** Andelen av bølgehøyden som er igjen etter demping (Fase 2: etter bryting). */
  readonly energy: Float32Array;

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
 * som følger lineær bølgeteori over dybdekartet, pluss analytisk småkrusning.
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

      // Fase 1: ingen bryting – høyden dempes mot en andel av dybden, og det som dempes er borte for godt.
      // Fase 2: her skal brytekriteriet H > breakRatio · dybde inn, per punkt langs kammen.
      const potential = H0 * shoal;
      const cap = w.maxHeightToDepth * Math.max(0, rawDepth);
      if (potential * wave.energy[i] > cap) wave.energy[i] = cap / potential;
      const height = potential * wave.energy[i];

      wave.slope[i] = slope;
      wave.depth[i] = depth;
      wave.speed[i] = speed;
      wave.length[i] = speed * period;
      wave.height[i] = height;
      wave.sharp[i] = Math.min(w.crestSharpnessMax, (w.crestSharpness * height) / depth);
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
      h += 0.5 * H * crestProfile(s, beta);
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

    for (const wave of this.waves) {
      if (z > wave.zMax + wave.maxLength || z < wave.zMin - wave.maxLength) continue;
      const crest = wave.crestZ[i] + (wave.crestZ[i + 1] - wave.crestZ[i]) * t;
      const length = wave.length[i] + (wave.length[i + 1] - wave.length[i]) * t;
      const s = (z - crest) / length;
      if (s <= -1 || s >= 1) continue;
      const H = wave.height[i] + (wave.height[i + 1] - wave.height[i]) * t;
      if (H < 1e-4) continue;
      const beta = wave.sharp[i] + (wave.sharp[i + 1] - wave.sharp[i]) * t;
      const slope = wave.slope[i] + (wave.slope[i + 1] - wave.slope[i]) * t;
      const speed = wave.speed[i] + (wave.speed[i + 1] - wave.speed[i]) * t;
      const depth = Math.max(0.5, wave.depth[i] + (wave.depth[i + 1] - wave.depth[i]) * t);
      const norm = Math.sqrt(1 + slope * slope);

      const eta = 0.5 * H * crestProfile(s, beta);
      const dEta = (0.5 * H * crestProfileSlope(s, beta)) / length;
      h += eta;
      gx += -dEta * slope;
      gz += dEta;

      // Strøm: vannet under en kam går med bølgen, under en dal går det mot (gruntvannsteori).
      const u = (speed * eta) / depth;
      fx += (u * slope) / norm;
      fz += -u / norm;
      fy += dEta * speed * norm;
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
    return out;
  }

  /**
   * Dønningenes høyde i et helt rutenett (xs × zs) på én gang – den raske veien havmeshen bruker.
   * Samme formler som height(), men kamlinja interpoleres bare én gang per kolonne.
   * Småkrusningen legges på etterpå med addRipplesToGrid().
   */
  sampleSwellGrid(xs: Float32Array, zs: Float32Array, out: Float32Array): void {
    const cols = xs.length;
    const rows = zs.length;
    out.fill(0);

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
        if (H < 1e-4) continue;
        const crest = wave.crestZ[k] + (wave.crestZ[k + 1] - wave.crestZ[k]) * t;
        const invLength = 1 / (wave.length[k] + (wave.length[k + 1] - wave.length[k]) * t);
        const beta = wave.sharp[k] + (wave.sharp[k + 1] - wave.sharp[k]) * t;
        const amplitude = 0.5 * H;
        for (let j = j0; j <= j1; j++) {
          const s = (zs[j] - crest) * invLength;
          if (s > -1 && s < 1) out[j * cols + i] += amplitude * crestProfile(s, beta);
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
