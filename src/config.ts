/**
 * Alle konstanter for fysikk, bølger, rendering og kamera samlet på ett sted.
 * Mål i meter, sekunder og radianer der ikke annet er sagt (…Deg = grader).
 *
 * Koordinater: x langs stranden, z ut fra land (z = 0 ved vannkanten, +z utover havet), y opp.
 * Middelvannstand er y = 0.
 */
export const CONFIG = {
  render: {
    /** Omtrent antall lavoppløselige piksler (640×360). Bredde/høyde følger skjermformatet. */
    targetPixels: 640 * 360,
    fovYDeg: 40,
    near: 0.5,
    far: 4000,
    /** Styrken på Bayer-ditheringen før palettkvantisering (0–1 i fargerom). */
    ditherStrength: 0.04,
    outline: {
      /** Hvor mye mørkere omrisset er enn pikselens egen farge. */
      darken: 0.5,
      /** Hvor mye lysere innvendige kanter (normalkanter) blir. */
      highlight: 1.22,
      /** Relativ dybdeforskjell som regnes som en kant. */
      depthThreshold: 0.03,
      normalThreshold: 0.45,
    },
  },

  light: {
    /** Sola slik den vises på himmelen (og glitrer i vannet). 0° asimut = rett ut mot havet (+z), positiv mot +x. */
    sunAzimuthDeg: 16,
    sunElevationDeg: 9,
    /**
     * Retningen toon-lyset kommer fra. Det står høyere og mer fra siden enn den synlige sola,
     * så figuren ikke blir en mørk silhuett når kameraet ser ut mot havet.
     */
    lightAzimuthDeg: 160,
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
    halfCells: 90,
    /** Rutestørrelse innerst, nær surferen. */
    innerSpacing: 0.9,
    /** Avstand fra sentrum til ytterkanten av meshen. */
    extent: 1300,
    /** Hvor raskt rutene vokser utover (høyere = mer detalj nær sentrum). */
    stretchPower: 3.4,
    /** Småkrusning tones ut mellom disse avstandene fra meshsenteret. */
    rippleFadeStart: 25,
    rippleFadeEnd: 110,
    /** Hvor mye helningen på vannflaten overdrives i lyssettingen, så slake dønninger synes. */
    slopeGain: 3,
    /** Hvor kraftig lys/mørk-kontrasten mellom for- og bakside av bølgene er. */
    reliefGain: 7,
    /** Hvor slak flaten må være (helning) for å regnes som toppen av en dønning. */
    crestLineWidth: 0.02,
  },

  waves: {
    gravity: 9.81,
    /**
     * Stilisering: vannflaten løftes så mange ganger bølgehøyden. Bølgene «er» ca. 1,5 m for shoaling og
     * bryting, men står som en vegg på det dobbelte, så høyden leses i bildet og kjennes i fysikken.
     */
    heightExaggeration: 2,
    /** Bølgekammene lagres som punkter langs x med denne avstanden. */
    crestSampleSpacing: 5,
    crestXMin: -900,
    crestXMax: 900,
    /** Der nye dønninger oppstår, langt ute i tåka. */
    spawnZ: 1000,
    /** Bølgen brekker der H > breakRatio × dybde. */
    breakRatio: 0.78,
    /** Et punkt ved siden av et som brekker, brekker ved denne andelen av grensen (brytingen brer seg bortover). */
    breakSpread: 0.9,
    /** En brytende bølge faller mot stableRatio × dybde, og slutter å brekke under reformRatio × dybde. */
    stableRatio: 0.5,
    reformRatio: 0.4,
    /** Hvor fort en brytende bølge mister høyde (per dybde tilbakelagt). */
    breakDecay: 0.06,
    /** Hvor raskt skummet velter ned over forsiden (per sekund), og hvor raskt det forsvinner igjen. */
    foamRise: 1.0,
    foamFade: 0.7,
    /** Hvor mye av bølgefarten det brutte vannet i skumveggen har (skyver surferen innover). */
    boreFlow: 0.55,
    /** Leppa som kastes fram der bølgen brekker: rekkevidde = lipReach + lipReachPerHeight × H (meter). */
    lipReach: 0.7,
    lipReachPerHeight: 0.9,
    /** Hvor langt til hver side av surferen leppa tegnes (meter). */
    lipDrawRange: 140,
    /** Hvor langt ned på forsiden skummet rekker (meter, pluss litt per meter bølgehøyde). */
    foamFrontLength: 2.2,
    /** Skumteppet bak kammen: største lengde (meter) og hvor fort det krymper etter brytingen (m/s). */
    foamTrailMax: 22,
    foamTrailFade: 3.5,
    /** Hvor smal og spiss kammen blir når bølgen er høy for dybden: peak = 1 + gain × (H/dybde)². */
    crestPeakGain: 60,
    crestPeakMax: 14,
    /** Forsiden blir brattere enn baksiden når H/dybde passerer skewStart. */
    skewStart: 0.1,
    skewGain: 2.2,
    skewMax: 0.85,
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
    setHeightMin: 1.35,
    setHeightMax: 1.75,
    /** Tilfeldig variasjon mellom bølgene i et sett. */
    heightJitter: 0.15,
    /** Rolig periode mellom settene. */
    lullMin: 20,
    lullMax: 40,
    /** Småbølgene i de rolige periodene, som andel av setthøyden. */
    lullHeightMin: 0.35,
    lullHeightMax: 0.6,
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
    walkTurnRate: 3.2,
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

    /** Der han starter: sittende på brettet ute i lineupen, rett utenfor skulderen på hovedbanken. */
    start: { x: 70, z: 142 },
    sit: {
      /** Sekunder uten styring (og under denne farten) før han setter seg opp fra padling. */
      idleTime: 1.5,
      idleSpeed: 0.7,
      turnRate: 2.4,
      /** Hvor raskt brettet følger vannet når han sitter (stor motstand). */
      drag: 1.4,
    },

    /** Ferdighetsnivå 0–1 (nybegynner → proff). Kan overstyres med ?skill=0.8 i adressen. */
    skill: 0.5,

    duckDive: {
      /** Hvor lenge et dykk varer (sekunder), og pausen før neste. */
      duration: 1.7,
      cooldown: [1.6, 0.5] as number[],
      /** Hvor dypt han kommer: lite uten fart, mest med full padlefart. Verdiene er for skill 0 og 1. */
      depthSlow: [0.35, 0.6] as number[],
      depthFast: [0.7, 1.2] as number[],
      /** Padlefarten som gir fullt dykk. */
      fullSpeed: 1.3,
      /** Dybden der han er helt i ly for skumveggen. */
      shelterDepth: 0.75,
      /** Hvor mye brettet stuper med nesa ned (radianer). */
      pitch: 0.75,
    },

    wipeout: {
      /** Skumveggen velter ham når den er høyere enn dette (skill 0 og 1) ... */
      minHeight: [0.55, 1.0] as number[],
      /** ... dekker forsiden godt, og treffer med minst denne farten i forhold til brettet. */
      minFoam: 0.6,
      minRelativeSpeed: 1.8,
      /** Hvor lenge han tumler rundt (skill 0 og 1), pluss tillegg per meter bølgehøyde. */
      duration: [2.4, 1.2] as number[],
      durationPerHeight: 0.6,
      /** Hvor hardt det brutte vannet drar ham med seg mens han tumler. */
      drag: 3.5,
      /** Tid etterpå der han ikke kan veltes på nytt. */
      immunity: 1.5,
    },

    /** Å ta bølgen: når han kan reise seg (pop-up). */
    catch: {
      /** Bølgen må være minst så høy, og han må ligge på forsiden: foran kammen, men ikke for langt nede. */
      minHeight: 0.6,
      phaseMin: -0.26,
      /** Farten hans i bølgens retning, som andel av bølgefarten (skill 0 og 1). */
      speedRatio: [0.55, 0.4] as number[],
      /** Hvor rett han må peke med bølgen (cosinus til vinkelen). */
      minAlignment: 0.45,
      /** Hvor lenge pop-up tar (skill 0 og 1). */
      popUpTime: [0.75, 0.4] as number[],
      /** Reiser han seg så sent at leppa alt har landet på ham (skum over dette), går han over ende. */
      lateFoam: 0.85,
    },

    ride: {
      /** Hvor mye av tyngdekraften langs bølgeflaten som driver brettet. */
      slopeGravity: 0.85,
      dragLinear: 0.12,
      dragQuadratic: 0.035,
      /** Railene holder brettet på kurs (motstand sidelengs). */
      grip: 7,
      turnRate: 2.3,
      /** Ned på spaken bremser (stall). */
      brake: 1.6,
      /** Hvor mye figuren legger seg over i svingene (radianer). */
      lean: 0.45,
      /** Turen er over når farten har vært under dette så lenge. */
      endSpeed: 1.3,
      endTime: 0.7,
      /** Skum som treffer brettet på tvers velter ham (cosinus til vinkelen mot bølgeretningen). */
      foamAlignment: 0.55,
    },

    board: { length: 2.25, width: 0.56, thickness: 0.075 },
  },

  camera: {
    /**
     * Fast kameraretning: 0 = rett ut mot havet (+z), positiv mot +x. Kameraet står da skrått bak og
     * til høyre for en surfer som ser utover.
     */
    yawDeg: 58,
    /** Kameraets høyde over surferen, og avstanden til ham, for de to zoom-nivåene (det første er standard). */
    heights: [2.2, 1.6] as number[],
    distances: [22, 13] as number[],
    targetHeight: 1.0,
    /** Kameraet tipper aldri mer ned enn dette, så horisonten blir stående i bildet. */
    maxPitchDeg: 15,
    /** Hvor langt til venstre for midten surferen står: 0 = midt i bildet, 1 = helt i venstre kant. */
    sideOffset: 0.3,
    /** Hvor raskt kameraet henter inn surferen. Lavt tall = det siger rolig etter. */
    followRate: 1.3,
    zoomRate: 3,
  },
};

export type Config = typeof CONFIG;
