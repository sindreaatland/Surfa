# Surfa

Et surfespill i nettleseren: 3D rendret som pixel art, med bølger som følger dybdekartet.

**Spill:** https://sindreaatland.github.io/Surfa/

Så langt: gå på stranden, vad ut og padle rundt blant bølger som brekker bortover banken.

## Kontroller

- **PC:** venstre/høyre (eller A/D) snur surferen, opp (W) går/padler framover, mellomrom dukker under
  bølgen (duck dive), Z for zoom.
- **Mobil:** spak nede til venstre (sideveis snur, opp går framover), zoomknapp oppe til høyre. Knappen nede til høyre dukker under bølgen.

## Kjøre lokalt

```bash
npm install
npm run dev
```

`npm run build` bygger til `dist/`. Hver push til `main` publiseres til GitHub Pages av
`.github/workflows/deploy.yml` (krever at Pages-kilden i repoet er satt til «GitHub Actions»).

Arkitektur og fase-plan står i [CLAUDE.md](CLAUDE.md).
