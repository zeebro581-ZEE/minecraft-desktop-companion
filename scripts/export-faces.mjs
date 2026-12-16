/**
 * Writes every bee expression out as a PNG.
 *
 *   npm run faces            7x7 tiles at 32x, plus a contact sheet
 *   npm run faces -- 64      a different scale
 *
 * It runs the app's own PixelFace against the real texture in bee.glb inside an offscreen
 * Electron window, so what lands on disk is exactly what the pet wears — no second drawing
 * routine to drift out of step with the first.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';
import { createServer } from 'vite';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'exports', 'faces');
const scale = Number(process.argv.find((a) => /^\d+$/.test(a))) || 32;

const write = (file, base64) => writeFile(path.join(OUT, file), Buffer.from(base64, 'base64'));

async function run() {
  await mkdir(path.join(OUT, 'pixel'), { recursive: true });

  const server = await createServer({ root: ROOT, logLevel: 'warn', server: { port: 5199 } });
  await server.listen();
  const url = `${server.resolvedUrls.local[0]}scripts/faces.html`;

  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  win.webContents.on('console-message', (_e, _level, message) => console.log('page:', message));
  await win.loadURL(url);

  const { files, sheet, names } = await win.webContents.executeJavaScript(`exportFaces(${scale})`);

  for (const file of files) {
    await write(`${file.name}.png`, file.big);
    await write(path.join('pixel', `${file.name}.png`), file.small);
  }
  await write('all-expressions.png', sheet);

  console.log(`${names.length} expressions written to exports/faces at ${scale}x:`);
  console.log(`  ${names.join(', ')}`);
  console.log(`  pixel/ holds the same faces at their native 7x7, for use as sprites.`);
  console.log(`  all-expressions.png is a contact sheet of all of them.`);

  win.destroy();
  await server.close();
}

app.whenReady().then(() =>
  run()
    .then(() => app.exit(0))
    .catch((error) => {
      console.error(error);
      app.exit(1);
    }),
);
