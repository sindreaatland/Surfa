/**
 * Lineær bølgeteori: sammenhengen mellom periode, dybde, bølgefart og gruppefart.
 * Dette er det som gjør at dønninger bremser og vokser på grunt vann (shoaling).
 */

/** Bølgetallet k for vinkelfrekvens omega på dybde depth (Fenton & McKees tilnærming, ~1–2 % feil). */
export function waveNumber(omega: number, depth: number, g: number): number {
  const k0 = (omega * omega) / g;
  return k0 / Math.pow(Math.tanh(Math.pow(k0 * depth, 0.75)), 2 / 3);
}

/** Fasefart c = omega / k. */
export function phaseSpeed(omega: number, k: number): number {
  return omega / k;
}

/** Gruppefart: farten energien flytter seg med. Går mot c på grunt vann og c/2 på dypt vann. */
export function groupSpeed(omega: number, k: number, depth: number): number {
  const kd2 = 2 * k * depth;
  const n = kd2 > 30 ? 0.5 : 0.5 * (1 + kd2 / Math.sinh(kd2));
  return (n * omega) / k;
}

/** Gruppefart på dypt vann for en gitt periode. */
export function deepGroupSpeed(period: number, g: number): number {
  return (g * period) / (4 * Math.PI);
}
