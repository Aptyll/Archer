import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Single-file build of the core-fun lab (all experiments on, panel open).
// VITE_LAB=1 npx vite build -c vite.lab.config.js
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: { outDir: 'dist-lab' },
});
