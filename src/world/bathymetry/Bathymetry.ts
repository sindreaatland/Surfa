import { CONFIG } from '../../config';
import type { BarDef, SpotDef } from './spots';

const smoothstep = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Høyden en banke legger til i punktet (x, z). */
function barHeight(bar: BarDef, x: number, z: number): number {
  const dx = x - bar.x;
  const slope = dx >= 0 ? bar.slopeTowardPosX : bar.slopeTowardNegX;
  // Myk knekk ved toppunktet så ryggen ikke får en skarp vinkel.
  const zc = bar.z + slope * (Math.sqrt(dx * dx + 400) - 20);
  const along = dx / bar.length;
  const cross = (z - zc) / (z < zc ? (bar.shoreWidth ?? bar.width) : bar.width);
  return bar.height * Math.exp(-along * along - cross * cross);
}

/**
 * Dybdekartet for én spot. Den analytiske formen kommer fra SpotDef; ved oppstart bakes den til
 * et rutenett så oppslag er raske (bølgemodell, fysikk) og kan lastes opp som tekstur (vannfarge).
 */
export class Bathymetry {
  readonly spot: SpotDef;
  readonly step: number;
  readonly xMin: number;
  readonly zMin: number;
  readonly xMax: number;
  readonly zMax: number;
  readonly cols: number;
  readonly rows: number;
  /** Bunnhøyde (meter over middelvannstand) i rutenettet, rad for rad langs z. */
  readonly grid: Float32Array;

  constructor(spot: SpotDef) {
    this.spot = spot;
    const b = CONFIG.bathymetry;
    this.step = b.bakeStep;
    this.xMin = b.bakeXMin;
    this.zMin = b.bakeZMin;
    this.cols = Math.round((b.bakeXMax - b.bakeXMin) / b.bakeStep) + 1;
    this.rows = Math.round((b.bakeZMax - b.bakeZMin) / b.bakeStep) + 1;
    this.xMax = this.xMin + (this.cols - 1) * this.step;
    this.zMax = this.zMin + (this.rows - 1) * this.step;
    this.grid = new Float32Array(this.cols * this.rows);
    for (let j = 0; j < this.rows; j++) {
      const z = this.zMin + j * this.step;
      for (let i = 0; i < this.cols; i++) {
        this.grid[j * this.cols + i] = this.analyticHeight(this.xMin + i * this.step, z);
      }
    }
  }

  /** Den eksakte formen på bunnen/stranden. Brukes til baking og til terrengmeshen. */
  analyticHeight(x: number, z: number): number {
    const s = this.spot;
    if (z <= 0) {
      const inland = -z;
      // Strandflate, så sanddyner, så åser lenger inn.
      let h = s.beachSlope * Math.min(inland, s.beachWidth) + 0.02 * Math.max(0, inland - s.beachWidth);
      const duneRise = smoothstep(s.beachWidth - 4, s.beachWidth + 18, inland);
      const duneShape = 0.72 + 0.28 * Math.sin(x * 0.045 + 1.3) * Math.sin(x * 0.017 + 0.4);
      h += s.duneHeight * duneRise * duneShape;
      const hillRise = smoothstep(s.beachWidth + 70, s.beachWidth + 420, inland);
      const hillShape =
        0.6 + 0.25 * Math.sin(x * 0.006 + 2.1) + 0.15 * Math.sin(x * 0.0137 + inland * 0.004 + 0.7);
      h += s.hillHeight * hillRise * hillShape;
      return h;
    }
    const depth = Math.min(
      s.maxDepth,
      s.profileScale * (Math.pow(z + s.profileOffset, 2 / 3) - Math.pow(s.profileOffset, 2 / 3)),
    );
    let h = -depth;
    // Bankene tones inn fra vannkanten så z = 0 alltid er strandlinja.
    const fade = smoothstep(0, 25, z);
    for (const bar of s.bars) h += fade * barHeight(bar, x, z);
    return Math.min(h, -0.02 * Math.min(z, 1));
  }

  /** Bunnhøyde i (x, z) fra det bakte rutenettet (bilineær interpolasjon). */
  height(x: number, z: number): number {
    const fx = Math.min(this.cols - 1.001, Math.max(0, (x - this.xMin) / this.step));
    const fz = Math.min(this.rows - 1.001, Math.max(0, (z - this.zMin) / this.step));
    const i = fx | 0;
    const j = fz | 0;
    const tx = fx - i;
    const tz = fz - j;
    const k = j * this.cols + i;
    const g = this.grid;
    const a = g[k] + (g[k + 1] - g[k]) * tx;
    const b = g[k + this.cols] + (g[k + this.cols + 1] - g[k + this.cols]) * tx;
    return a + (b - a) * tz;
  }

  /** Vanndybde ved middelvannstand (0 på land). */
  depth(x: number, z: number): number {
    return Math.max(0, -this.height(x, z));
  }
}
