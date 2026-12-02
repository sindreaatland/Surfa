# Surfa

Et surfespill i nettleseren: 3D rendret som pixel art, med bølger som følger dybdekartet.

**Spill:** https://sindreaatland.github.io/Surfa/

Fase 1: gå på stranden, vad ut og padle rundt blant dønningene.

## Kontroller

- **PC:** piltaster eller WASD for å gå/padle dit du peker, Z for zoom.
- **Mobil:** spak nede til venstre, zoomknapp oppe til høyre. Knappen nede til høyre brukes i senere faser.

## Kjøre lokalt

```bash
npm install
npm run dev
```

`npm run build` bygger til `dist/`. Hver push til `main` publiseres til GitHub Pages av
`.github/workflows/deploy.yml` (krever at Pages-kilden i repoet er satt til «GitHub Actions»).

Arkitektur og fase-plan står i [CLAUDE.md](CLAUDE.md).
