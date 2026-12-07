import { defineConfig } from 'vite';
import { readdirSync, readFileSync } from 'node:fs';

// share/ holds what a link preview and a phone's home screen fetch by a fixed address:
// the preview picture and the icon. The same address has to work in the built site and
// when the raw source is served (see the import map in index.html), so the folder is
// copied into the build as it is, with no hashed names.
const share = {
  name: 'copy-share',
  generateBundle() {
    for (const f of readdirSync('share')) this.emitFile({ type: 'asset', fileName: `share/${f}`, source: readFileSync(`share/${f}`) });
  },
};

export default defineConfig({
  base: './',
  plugins: [share],
});
