/**
 * Surfespotter beskrevet som data. En ny spot lages ved å legge til en ny SpotDef her –
 * dybdekartet (Bathymetry) bygger resten.
 *
 * Koordinater: x langs stranden, z ut fra land (z = 0 ved vannkanten). Høyder i meter over
 * middelvannstand (negativt = under vann).
 */

/**
 * En banke (sandbanke eller rev) som løfter bunnen, eller en renne hvis height er negativ.
 * Banken er formet som en rygg med toppunkt i (x, z) og to armer som kan skrå innover eller utover.
 * Armer som skrår inn mot land (negativ helning) gir en A-formet banke: bølgen treffer toppunktet først
 * og brekker så gradvis bortover langs armene (peeling). Rette armer gir closeout.
 */
export interface BarDef {
  /** Toppunktets plassering langs stranden. */
  x: number;
  /** Toppunktets avstand fra vannkanten. */
  z: number;
  /** Hvor mye banken løfter bunnen (negativ = renne). */
  height: number;
  /** Bredde på tvers av stranden (inn–ut). */
  width: number;
  /** Bredde på landsiden av ryggen. Stor verdi gir en grunn hylle innenfor, så bølgen fortsetter å brekke. */
  shoreWidth?: number;
  /** Utstrekning langs stranden. */
  length: number;
  /** Hvor mye armen mot +x skrår utover per meter langs stranden (0 = rett, negativ = innover). */
  slopeTowardPosX: number;
  /** Tilsvarende for armen mot −x. */
  slopeTowardNegX: number;
}

export interface SpotDef {
  name: string;
  /** Helningen på stranden over vannkanten (stigning per meter innover land). */
  beachSlope: number;
  /** Avstand fra vannkanten til sanddynene begynner. */
  beachWidth: number;
  /** Høyden på sanddynene. */
  duneHeight: number;
  /** Høyden på åsene bak stranden. */
  hillHeight: number;
  /**
   * Bunnprofilen utover: dybde = profileScale · ((z + profileOffset)^(2/3) − profileOffset^(2/3)).
   * Det gir en slak, konkav sandbunn (Dean-profil).
   */
  profileScale: number;
  profileOffset: number;
  maxDepth: number;
  bars: BarDef[];
}

/** Hjemmestranden: en sandstrand med en A-formet sandbanke og en renne ved siden av. */
export const HOME_BEACH: SpotDef = {
  name: 'Hjemmestranden',
  beachSlope: 1 / 13,
  beachWidth: 34,
  duneHeight: 3.2,
  hillHeight: 55,
  profileScale: 0.165,
  profileOffset: 10,
  maxDepth: 18,
  bars: [
    // Hovedbanken: toppunktet ligger ytterst og armene skrår inn mot land, så bølgen peeler begge veier.
    {
      x: 20,
      z: 125,
      height: 2.1,
      width: 22,
      shoreWidth: 70,
      length: 150,
      slopeTowardPosX: -0.65,
      slopeTowardNegX: -0.8,
    },
    // Renne der det er lettere å padle ut.
    { x: -170, z: 95, height: -0.7, width: 40, length: 45, slopeTowardPosX: 0, slopeTowardNegX: 0 },
    // En mindre banke lenger bort langs stranden.
    { x: 250, z: 80, height: 0.6, width: 20, length: 70, slopeTowardPosX: 0.15, slopeTowardNegX: 0.1 },
  ],
};
