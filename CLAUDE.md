# Surfa

3D surfespill i pixel-art-stil for nettleseren (PC og mobil). Vite + TypeScript + Three.js, ingen motor.
Kommentarer og UI-tekst er på norsk, commit-meldinger på engelsk.

## Visjon

Spilleren styrer en surfer: går på stranden, padler ut, dukker under bølger (duck dive), posisjonerer
seg i lineupen, tar en bølge (snu, padle, pop-up til riktig tid) og rir den langs bølgeflaten.
Bølgene følger ekte dynamikk uten væskesimulering: dønninger i SETT, shoaling over dybdekartet,
bryting der H > ca. 0,78 × dybde, peeling langs skrå banker og closeout langs rette.
Stilen er 3D rendret som fin pixel art (t3ssel8r-inspirert).

## Kommandoer

- `npm run dev` – utviklingsserver (`.claude/launch.json` har oppsettet `surfa-dev` på port 5173)
- `npm run build` – typesjekk + bygg til `dist/`
- `npm run typecheck`
- I dev ligger spillet på `window.surfa` (f.eks. `surfa.step(1/60)`, `surfa.surfer.position`). `?fps` viser
  bildefrekvens, `?touch` tvinger fram berøringskontrollene.

## Koordinater

- x langs stranden, z ut fra land (z = 0 ved vannkanten, +z utover havet), y opp. Meter og sekunder.
- Middelvannstand er y = 0. Dybdekartet gir bunnhøyde (negativ under vann).
- `heading` 0 = mot +z, økende mot +x. Kameraet står skrått bak surferen (2,2 m opp, 22 m unna; Z zoomer inn til 1,6 m / 13 m) og ser i en
  fast retning skrått fra siden (`camera.yawDeg`), med surferen i venstre del av bildet (`camera.sideOffset`);
  det siger mykt etter surferen (`camera.followRate`).
- Styringen er sett fra surferen: venstre/høyre snur ham rundt sin egen akse, opp går/padler framover.
- Sett fra surferen med ansiktet mot land er +x til høyre, så en bølge som peeler mot +x er en «høyre».

## Arkitektur

```
src/
  config.ts            ALLE konstanter (fysikk, bølger, dønning/sett, kamera, rendering)
  Game.ts, main.ts     spilløkka: input → verden → surfer → kamera → tegn → HUD
  render/
    PixelRenderer.ts   lavoppløselig mål (farge + normal/maske + dybde) → omriss, Bayer-dithering, palett
    CameraRig.ts       perspektivkamera skrått bak surferen, fast retning, myk følging, snappet til pikselrutenettet
    shading.ts         felles uniformer og GLSL (toon-lys, tåke, støy, MRT-utdata), createToonMaterial
    palette.ts         paletten (32 farger) og navngitte grunnfarger
  world/
    World.ts           samler dybdekart, bølgemodell, terreng, hav og himmel
    Sky.ts             himmelgradient, skyer og pikselsol
    Terrain.ts         strand, sanddyner, åser (våt/tørr sand i shaderen)
    bathymetry/        spots.ts (spotter som data) + Bathymetry.ts (analytisk form bakt til rutenett)
    ocean/
      WaveModel.ts     ÉN kilde til sannhet for vannflaten: height(), sample(), sampleSwellGrid()
      SetScheduler.ts  når dønningene kommer (sett på 3–6, rolige perioder med småbølger)
      dispersion.ts    lineær bølgeteori (bølgetall, fase- og gruppefart)
      OceanMesh.ts     havflaten, oppdatert fra WaveModel hvert bilde, + vannshaderen
      LipMesh.ts       leppa som kastes fram fra kammen der bølgen brekker (eget bånd, bygges hvert bilde)
  player/
    Surfer.ts          posisjon, fart, tilstandsmaskin, steer() (skjermrelativ styring)
    SurferModel.ts     boksfiguren og animasjonen
    states/            SurferState + Walking, Sitting, Paddling, DuckDiving, Wipeout og RidingState (PopUp + Riding)
  input/               Input.ts samler KeyboardSource og TouchSource til InputState
  ui/                  Hud.ts (lavoppløselig lerret) og pixelFont.ts (5×7-font med ÆØÅ)
```

### Bølgemodellen

- Hver dønning er en `SwellWave`: en kamlinje `crestZ(x)` med egen fart, høyde, bølgelengde og energi i
  hvert punkt langs kammen. `update(dt)` flytter kammen langs sin normal med lokal bølgefart, så den
  bøyer seg rundt banker (refraksjon) og vokser på grunt vann (shoaling).
- Modellen er tidsstyrt: `update(dt)` først, deretter gir `sample(x, z)` høyde, normal og strøm «nå».
- Høyden leses bare når kammen stikker over kameraet og horisonten. Derfor står kameraet lavt, og vannflaten
  løftes `waves.heightExaggeration` × bølgehøyden H (stilisering). H styrer fortsatt shoaling og bryting;
  mesh, leppe og surferfysikk bruker alle den løftede flaten.
- Formen på tvers av kammen er `crestProfile(s, peak, skew)`: smal, høy kam og bratt forside når bølgen
  blir høy for dybden (`waves.crestPeak*`, `waves.skew*`).
- Bryting skjer per punkt langs kammen i `stepWave()`: starter ved H > `waves.breakRatio` × dybde (lettere
  ved siden av et punkt som alt brekker, `breakSpread`), høyden faller mot `stableRatio` × dybde og bølgen
  reformerer under `reformRatio` × dybde. Derfor peeler bølgen langs skrå banker og closer ut langs rette.
- Skum er data i modellen (`foam` foran kammen, `foamTrail` bak) og sendes til havmeshen som `aFoam`.
  `sample()` gir også `foam` og legger skumveggens fart (`waves.boreFlow` × bølgefart) inn i strømmen,
  så padleren blir skjøvet innover av brutt vann.
- Leppa (`LipMesh`) tegnes der `breaking` er satt og `foam` < 1: `foam` er hvor langt kastet har kommet.
- Hovedbanken i `spots.ts` er A-formet: toppunktet ytterst, armene skrår inn mot land (negativ helning),
  med en grunn hylle innenfor (`shoreWidth`) så bølgen fortsetter å brekke.
- Havmeshen og surferfysikken bruker samme formler (`crestProfile`). Ikke dupliser bølgematte i shadere.

### Rendering

- Bildet rendres i ca. 640×360 (`render.targetPixels`) og skaleres opp av nettleseren med et helt antall
  skjermpiksler per piksel (`image-rendering: pixelated`).
- Alle materialer er egne ShaderMaterial (GLSL3) som skriver farge + normal/omrissmaske via `writeOutput`.
  Maske: 0 = ingen omriss (himmel), 0,5 = dybdekanter (terreng og vann), 1 = dybde- og normalkanter (figurer).
- Farger er rene sRGB-verdier hele veien (`ColorManagement` er av); paletten i `palette.ts` er fasit.
- Vannshaderen lyssetter helningen i trinn (`ocean.reliefGain`) så forsiden blir en mørk vegg, tegner en
  lys linje på toppene (`ocean.crestLineWidth`) og tegner skummet fra `aFoam` med støy og skygge i trinn.
- Mot pixel crawl: `CameraRig` snapper kameraet til pikselrutenettet og `PixelRenderer` forskyver det
  ferdige lerretet med resten (under én piksel).

### Surferen

- Han starter ute i lineupen (`surfer.start`), sittende på brettet (`sitting`). Opp → `paddling`; uten styring
  en stund setter han seg opp igjen. `walking` ↔ `paddling` etter dybde (`enterPaddleDepth`/`exitPaddleDepth`).
  Nye tilstander legges i `player/states/`, i `SurferStateId` og i `states`-tabellen i `Surfer.ts`.
- Padling: padletak gir kraft i pulser, motstand regnes mot vannets strøm, og helningen på vannflaten drar
  brettet nedover (`paddle.slopeGravity`), så han får fart på forsiden av en bølge.
- Ta bølgen: `sample()` gir bølgeflaten under ham (`face*`: høyde, fart, retning, fase, skum). PaddlingState
  setter `surfer.canPopUp` når han ligger på forsiden, peker med bølgen og har nok fart (`surfer.catch`).
  Handlingsknappen gir da pop-up (ellers duck dive); for sent, med leppa over seg, gir wipeout.
- Riding (`ridePhysics` i RidingState.ts): tyngdekraft langs flaten, rail-grep sidelengs og lite motstand.
  Bølgeflaten vandrer, så brettet finner selv en likevekt på forsiden. Venstre/høyre svinger, ned bremser.
  Turen slutter når farten dør (→ padling), på grunt vann (→ går) eller når skummet treffer på tvers (→ wipeout).
- Duck dive (handlingsknappen mens han padler): dykket varer `duckDive.duration` og er dypest midt i. Farten
  inn bestemmer dybden, og dybden bestemmer hvor mye skumveggen får tak (`shelterDepth`), så timingen teller.
- Wipeout: `Surfer.checkWipeout()` velter ham når skumveggen er høy nok og treffer hardt (`surfer.wipeout`).
- Ferdighetsnivå `surfer.skill` (0–1, `?skill=` i adressen) styrer dykkdybde, pause mellom dykk, hvor høy
  skumvegg han tåler og hvor lenge han tumler. Verdier som avhenger av det er par `[nybegynner, proff]` (`bySkill`).

## Fase-plan

- **Fase 1 (ferdig):** oppsett, pixel-pipeline, strand/hav, rolige dønninger med sett-struktur, gå og padle,
  tastatur + touch, HUD.
- **Fase 2 (ferdig):** sett, shoaling, breakpoint, peeling vs. closeout, leppe, skum og skumvegg som skyver.
- **Fase 3 (ferdig):** duck dive, skumvegger som skyver deg, wipeouts og ferdighetsnivå.
- **Fase 4 (ferdig):** ta bølgen, pop-up-timing og riding med svinging på bølgeflaten.
- **Fase 5:** finpuss: barrel/rør, spray, lyd, flere spotter, menyer.

## Kjent / ikke gjort

- Ridingen har ingen triks, pumping eller poeng, og figuren har ikke egne animasjoner for svinger.
- Kameraet har vært rett ovenfra og rett fra siden; valget nå er skrått bak surferen med fast retning.
  Toon-lyset kommer fra en annen retning enn den synlige sola (`light.*`) så figuren ikke blir en silhuett.
- Refraksjon påvirker ikke bølgehøyden (ingen fokusering av energi), bare retningen på kammen.
