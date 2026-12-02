/**
 * Fargepaletten hele bildet kvantiseres til i etterbehandlingen (se PixelRenderer).
 * Varm strand, turkis til dypblått hav, og himmel. Endrer man farger her, endres hele looken.
 */
export const PALETTE: string[] = [
  // Mørke toner til omriss og skygger
  '#141a33',
  '#283459',
  '#43302c',
  // Hav: dypblått → turkis → skum
  '#113a66',
  '#185282',
  '#1f6d9b',
  '#2a8bb0',
  '#3caabd',
  '#66c8c4',
  '#a5e3d5',
  '#e6f6ee',
  '#ffffff',
  // Himmel og dis
  '#3f7cc2',
  '#6199d4',
  '#89b8e1',
  '#b7d5ea',
  '#e9e1cf',
  '#8ea0b4',
  // Sol
  '#fbe2ac',
  // Sand
  '#f3dea9',
  '#dfc288',
  '#c29c66',
  '#a67d4f',
  '#80603f',
  // Gress
  '#93ad5e',
  '#628a47',
  '#3f6139',
  // Surfer og brett
  '#eaa67c',
  '#b76c4e',
  '#da473c',
  '#912f38',
  '#f08f45',
];

/** Navngitte farger som materialene bruker som grunnfarger. */
export const COLORS = {
  haze: '#e9e1cf',
  skyLow: '#b7d5ea',
  skyMid: '#89b8e1',
  skyHigh: '#6199d4',
  skyZenith: '#3f7cc2',
  sunCore: '#ffffff',
  sunGlow: '#fbe2ac',

  waterDeep: '#113a66',
  waterMid: '#1f6d9b',
  waterTeal: '#2a8bb0',
  waterTurquoise: '#3caabd',
  waterShallow: '#66c8c4',
  waterAqua: '#a5e3d5',
  foam: '#f4fbf7',

  sandDry: '#f3dea9',
  sandMid: '#dfc288',
  sandWet: '#b0885a',
  sandDeep: '#c9a56e',
  grass: '#8aa659',
  grassDark: '#5d8445',
  hill: '#6f9150',

  skin: '#eaa67c',
  hair: '#43302c',
  shorts: '#da473c',
  board: '#f6efe0',
  boardStripe: '#f08f45',
  wetsuit: '#283459',

  hudLight: '#ffffff',
  hudDark: '#141a33',
} as const;

export function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** sRGB → OKLab, et fargerom der avstand stemmer bedre med hva øyet ser. */
export function rgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
