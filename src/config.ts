/**
 * Alle konstanter for fysikk, bølger, rendering og kamera samlet på ett sted.
 * Mål i meter, sekunder og radianer der ikke annet er sagt (…Deg = grader).
 *
 * Koordinater: x langs stranden, z ut fra land (z = 0 ved vannkanten, +z utover havet), y opp.
 * Middelvannstand er y = 0.
 */
export const CONFIG = {
  render: {
    /** Omtrent antall lavoppløselige piksler (480×270). Bredde/høyde følger skjermformatet. */
    targetPixels: 480 * 270,
    near: 1,
    far: 600,
    /** Styrken på Bayer-ditheringen før palettkvantisering (0–1 i fargerom). */
    ditherStrength: 0.055,
    outline: {
      /** Hvor mye mørkere omrisset er enn pikselens egen farge. */
      darken: 0.5,
      /** Hvor mye lysere innvendige kanter (normalkanter) blir. */
      highlight: 1.22,
      /** Dybdeforskjell (meter) som regnes som en kant. */
      depthThreshold: 0.22,
      normalThreshold: 0.45,
    },
  },

  light: {
    /** Sola slik den vises på himmelen (og glitrer i vannet). 0° asimut = rett ut mot havet (+z), positiv mot +x. */
    sunAzimuthDeg: 20,
    sunElevationDeg: 9,
    /**
     * Retningen toon-lyset kommer fra. Det står høyere og mer fra siden enn den synlige sola,
     * så figuren ikke blir en mørk silhuett når kameraet ser ut mot havet.
     */
    lightAzimuthDeg: 105,
    lightElevationDeg: 42,
    /** Lysnivåene i toon-lyset, fra skygge til fullt sollys. */
    bands: [
      [0.6, 0.63, 0.8],
      [0.82, 0.83, 0.9],
      [1.0, 0.97, 0.9],
      [1.14, 1.08, 0.94],
    ] as [number, number, number][],
    /** Grenser (n·l) mellom lysnivåene. */
    bandEdges: [-0.05, 0.3, 0.72] as [number, number, number],
  },

  fog: {
    /** Eksponentiell-kvadrert tåke: 1 - exp(-(density * avstand)^2). */
    density: 0.0026,
  },

  world: {
    /** Surferen holdes innenfor dette området langs stranden. */
    playXMin: -350,
    playXMax: 350,
    playZMin: -60,
    playZMax: 450,
  },

  bathymetry: {
    /** Oppløsning og utstrekning på det forhåndsberegnede dybderutenettet. */
    bakeStep: 2,
    bakeXMin: -1000,
    bakeXMax: 1000,
    bakeZMin: -400,
    bakeZMax: 1100,
  },

  ocean: {
    /** Antall ruter fra sentrum og ut til kanten av havmeshen (meshen er (2n+1)² punkter). */
    halfCells: 60,
    /** Rutestørrelse innerst, nær surferen. */
    innerSpacing: 1.1,
    /** Avstand fra sentrum til ytterkanten av meshen. */
    extent: 1600,
    /** Hvor raskt rutene vokser utover (høyere = mer detalj nær sentrum). */
    stretchPower: 3.2,
    /** Småkrusning tones ut mellom disse avstandene fra meshsenteret. */
    rippleFadeStart: 25,
    rippleFadeEnd: 110,
    /** Hvor mye helningen på vannflaten overdrives i lyssettingen, så slake dønninger synes. */
    slopeGain: 7,
    /** Hvor kraftig lys/mørk-kontrasten mellom for- og bakside av bølgene er. */
    reliefGain: 22,
    /** Hvor slak flaten må være (helning) for å regnes som toppen av en dønning. */
    crestLineWidth: 0.008,
  },

  waves: {
    gravity: 9.81,
    /** Bølgekammene lagres som punkter langs x med denne avstanden. */
    crestSampleSpacing: 5,
    crestXMin: -900,
    crestXMax: 900,
    /** Der nye dønninger oppstår, langt ute i tåka. */
    spawnZ: 1000,
    /**
     * Fase 1: bølgene brekker ikke. Høyden dempes i stedet mykt mot denne andelen av dybden.
     * Fase 2 erstatter dette med ekte bryting ved H > breakRatio × dybde.
     */
    maxHeightToDepth: 0.55,
    breakRatio: 0.78,
    /** Hvor spiss kammen blir (andre harmoniske) når bølgen er høy i forhold til dybden. */
    crestSharpness: 0.55,
    crestSharpnessMax: 0.28,
    /** Litt utjevning av kamlinja per sekund, holder refraksjonen stabil. */
    crestSmoothing: 0.4,
    /** Minste dybde som brukes i bølgefart og strøm. */
    minDepth: 0.15,
    /** Sekunder som simuleres ved oppstart så havet er fullt av dønninger fra første bilde. */
    prewarmSeconds: 150,
  },

  /** Dønningen (swell). Sett-strukturen er klar for Fase 2. */
  swell: {
    periodMin: 9.5,
    periodMax: 11.5,
    /** Retningen dønningen kommer fra, i forhold til rett inn mot land. */
    directionDeg: 6,
    directionJitterDeg: 3,
    setSizeMin: 3,
    setSizeMax: 6,
    /** Dypvannshøyde (kam til dal) på den største bølgen i et sett. */
    setHeightMin: 0.55,
    setHeightMax: 0.95,
    /** Tilfeldig variasjon mellom bølgene i et sett. */
    heightJitter: 0.15,
    /** Rolig periode mellom settene. */
    lullMin: 25,
    lullMax: 55,
    /** Småbølgene i de rolige periodene, som andel av setthøyden. */
    lullHeightMin: 0.18,
    lullHeightMax: 0.34,
  },

  /** Småkrusning oppå dønningen. */
  ripples: [
    { wavelength: 7.0, amplitude: 0.02, directionDeg: 12 },
    { wavelength: 4.3, amplitude: 0.012, directionDeg: -28 },
    { wavelength: 2.6, amplitude: 0.006, directionDeg: 47 },
  ],

  surfer: {
    walkSpeed: 2.6,
    walkAccel: 10,
    walkTurnRate: 7,
    /** Hvor mye vading bremser (1 = ingen brems) ved full vadedybde. */
    wadeSlowdown: 0.45,
    /** Dybde der han legger seg på brettet, og der han reiser seg igjen. */
    enterPaddleDepth: 0.8,
    exitPaddleDepth: 0.45,

    paddle: {
      /** Tid for en hel syklus med begge armer. */
      strokeCycle: 1.25,
      /** Toppkraft (akselerasjon, m/s²) i et padletak. */
      strokeAccel: 2.6,
      /** Vannmotstand langs brettet: lineær og kvadratisk. */
      dragLinear: 0.35,
      dragQuadratic: 0.42,
      /** Motstand sidelengs (finner og rail holder brettet på kurs). */
      lateralDrag: 4.5,
      turnRate: 1.7,
      /** Hvor mye av helningen på vannflaten som drar brettet nedover (tyngdekraft langs flaten). */
      slopeGravity: 0.35,
      /** Hvor mye av strømmen i bølgene (fram under kammen, tilbake i dalen) som tar tak i brettet. */
      flowInfluence: 0.6,
      /** Hvor raskt brettet retter seg etter bølgenormalen. */
      tiltResponse: 9,
      /** Hvor dypt brettet ligger i vannet. */
      draft: 0.03,
    },

    board: { length: 2.25, width: 0.56, thickness: 0.075 },
  },

  camera: {
    /** Fast kameravinkel: helning nedover, og dreining (0 = opp på skjermen er rett ut mot havet). */
    pitchDeg: 36,
    yawDeg: 0,
    /** Hvor mange meter av verden bildet dekker i høyden, for de to zoom-nivåene. */
    viewHeights: [20, 38] as number[],
    /** Avstand fra surferen til kameraet (uten betydning for utsnittet, bare for dybdebufferet). */
    distance: 200,
    targetHeight: 0.6,
    followRate: 6,
    zoomRate: 4,
  },
};

export type Config = typeof CONFIG;
