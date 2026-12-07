// The picture a shared link shows (share/og.jpg): the title shot at 1200 x 630, without
// the "Click to begin" line. Run it again when the title or the hunter's look changes,
// look at the result, and commit it.
//
//   npm run share                    build, serve dist/ and write share/og.jpg
//   node tools/share.mjs [baseUrl]   use a server that is already running
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4179, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
// ?title=hold freezes the title: no veil, no drift, the same picture every time.
await page.goto(`${base}?title=hold`, { waitUntil: 'load', timeout: 60000 });
await page.addStyleTag({ content: '.title-prompt { display: none !important; }' });
await page.waitForFunction(() => document.body.classList.contains('title') && document.fonts.check('700 40px Cinzel'), null, { timeout: 60000 });
await page.waitForTimeout(6000); // a few software-rendered frames
await page.screenshot({ path: 'share/og.jpg', type: 'jpeg', quality: 88 });
await browser.close();
await server?.close();
for (const e of errors) console.log(`page error: ${e}`);
console.log(errors.length ? 'share/og.jpg written, with page errors above' : 'share/og.jpg written: look at it before you commit it');
process.exit(errors.length ? 1 : 0);
