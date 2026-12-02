import { defineConfig } from 'vite';

// Relativ base gjør at bygget virker både lokalt og under /Surfa/ på GitHub Pages.
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
});
