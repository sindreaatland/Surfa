import { CONFIG } from '../../config';

/** Én dønning som skal sendes inn mot land. */
export interface WaveSpawn {
  /** Dypvannshøyde, kam til dal. */
  height: number;
  period: number;
  directionDeg: number;
  /** Hvilket sett bølgen hører til, og plassen i settet. Småbølgene mellom settene har isSetWave = false. */
  setId: number;
  indexInSet: number;
  setSize: number;
  isSetWave: boolean;
}

/** Liten, deterministisk tilfeldighetsgenerator (mulberry32) så havet er likt fra gang til gang. */
export function createRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Bestemmer når dønningene kommer: i SETT på 3–6 bølger med rolige perioder mellom.
 * I de rolige periodene kommer det fortsatt småbølger, slik havet gjør i virkeligheten.
 * Én bølge sendes ut per periode, så bølgetoget er sammenhengende.
 */
export class SetScheduler {
  private readonly random: () => number;
  private queue: WaveSpawn[] = [];
  private timeToNext = 0;
  private setCounter = 0;

  constructor(seed = 1234) {
    this.random = createRandom(seed);
  }

  private range(min: number, max: number): number {
    return min + (max - min) * this.random();
  }

  /** Planlegger én syklus: en rolig periode etterfulgt av et sett. */
  private planCycle(): void {
    const s = CONFIG.swell;
    const period = this.range(s.periodMin, s.periodMax);
    const direction = s.directionDeg + this.range(-s.directionJitterDeg, s.directionJitterDeg);
    const setHeight = this.range(s.setHeightMin, s.setHeightMax);
    const setId = ++this.setCounter;

    const lullWaves = Math.max(1, Math.round(this.range(s.lullMin, s.lullMax) / period));
    for (let i = 0; i < lullWaves; i++) {
      this.queue.push({
        height: setHeight * this.range(s.lullHeightMin, s.lullHeightMax),
        period,
        directionDeg: direction,
        setId,
        indexInSet: i,
        setSize: lullWaves,
        isSetWave: false,
      });
    }

    const setSize = Math.round(this.range(s.setSizeMin, s.setSizeMax));
    for (let i = 0; i < setSize; i++) {
      // De midterste bølgene i settet er størst.
      const envelope = 0.62 + 0.38 * Math.sin((Math.PI * (i + 0.5)) / setSize);
      const jitter = 1 + this.range(-s.heightJitter, s.heightJitter);
      this.queue.push({
        height: setHeight * envelope * jitter,
        period,
        directionDeg: direction,
        setId,
        indexInSet: i,
        setSize,
        isSetWave: true,
      });
    }
  }

  /** Går dt sekunder fram og returnerer bølgene som skal sendes ut nå. */
  update(dt: number, out: WaveSpawn[]): void {
    this.timeToNext -= dt;
    while (this.timeToNext <= 0) {
      if (this.queue.length === 0) this.planCycle();
      const wave = this.queue.shift()!;
      out.push(wave);
      this.timeToNext += wave.period;
    }
  }
}
