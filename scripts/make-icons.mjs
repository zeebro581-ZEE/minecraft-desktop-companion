// Generates the tray icons (a little bee) as PNGs and a Windows .ico, without any image library.
// macOS gets a black template icon; Windows and Linux get a colour icon, because a template
// icon there is a black-on-black smudge in the notification area.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

const byte = (v) => Math.round(255 * Math.min(1, Math.max(0, v)));

/** `pixelAt(x, y)` returns [r, g, b, a] with every channel in 0..1, in unit-square coordinates. */
function encodePNG(size, pixelAt) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const i = y * (size * 4 + 1) + 1 + x * 4;
      const [r, g, b, a] = pixelAt((x + 0.5) / size, (y + 0.5) / size);
      raw[i] = byte(r);
      raw[i + 1] = byte(g);
      raw[i + 2] = byte(b);
      raw[i + 3] = byte(a);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A Windows .ico wrapping one PNG per size; Windows picks whichever the tray needs. */
function encodeICO(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const directory = Buffer.alloc(16 * entries.length);
  let offset = header.length + directory.length;
  entries.forEach(({ size, png }, i) => {
    const at = i * 16;
    directory[at] = size >= 256 ? 0 : size;
    directory[at + 1] = size >= 256 ? 0 : size;
    directory[at + 2] = 0;
    directory[at + 3] = 0;
    directory.writeUInt16LE(1, at + 4);
    directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(png.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, directory, ...entries.map((e) => e.png)]);
}

// Signed distance helpers in unit square coordinates; soft edge for anti-aliasing.
const edge = (d, px) => Math.min(1, Math.max(0, 0.5 - d / px));
const roundBox = (x, y, cx, cy, hw, hh, r) => {
  const dx = Math.abs(x - cx) - hw + r;
  const dy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
};

/** Coverage of each part of a blocky bee at a point, shared by both icon styles. */
function beeParts(x, y, px) {
  return {
    body: edge(roundBox(x, y, 0.5, 0.62, 0.3, 0.24, 0.05), px),
    stripe1: edge(roundBox(x, y, 0.62, 0.62, 0.035, 0.24, 0.0), px),
    stripe2: edge(roundBox(x, y, 0.74, 0.62, 0.035, 0.24, 0.0), px),
    eye: edge(roundBox(x, y, 0.33, 0.58, 0.045, 0.06, 0.0), px),
    antL: edge(roundBox(x, y, 0.3, 0.3, 0.025, 0.09, 0.02), px),
    antR: edge(roundBox(x, y, 0.42, 0.3, 0.025, 0.09, 0.02), px),
    wing: edge(roundBox(x, y, 0.62, 0.3, 0.22, 0.045, 0.04), px),
  };
}

/** macOS template icon: shape only, in black, with the stripes and eye punched out. */
function beeTemplate(x, y, px) {
  const p = beeParts(x, y, px);
  const alpha = Math.max(p.body, p.antL, p.antR, p.wing) - Math.max(p.stripe1, p.stripe2, p.eye, 0);
  return [0, 0, 0, alpha];
}

const YELLOW = [0.98, 0.75, 0.11];
const DARK = [0.14, 0.11, 0.06];
const WING = [0.85, 0.93, 0.99];

/** Windows / Linux icon: a yellow-and-black bee that reads on light and dark taskbars. */
function beeColor(x, y, px) {
  const p = beeParts(x, y, px);
  const outline = Math.max(
    edge(roundBox(x, y, 0.5, 0.62, 0.3, 0.24, 0.05) - 0.035, px),
    edge(roundBox(x, y, 0.62, 0.3, 0.22, 0.045, 0.04) - 0.025, px),
    p.antL,
    p.antR,
  );
  const alpha = Math.max(outline, p.body, p.wing);
  if (alpha <= 0) return [0, 0, 0, 0];

  // Painter's order: outline, wing, body, then the stripes and eye on top.
  let colour = DARK;
  const over = (next, coverage) => {
    if (coverage <= 0) return;
    colour = colour.map((c, i) => c * (1 - coverage) + next[i] * coverage);
  };
  over(WING, p.wing * (1 - p.body));
  over(YELLOW, p.body);
  over(DARK, Math.max(p.stripe1, p.stripe2, p.eye) * p.body);
  return [...colour, alpha];
}

fs.mkdirSync(out, { recursive: true });

for (const [name, size] of [['trayTemplate.png', 22], ['trayTemplate@2x.png', 44]]) {
  fs.writeFileSync(path.join(out, name), encodePNG(size, (x, y) => beeTemplate(x, y, 1 / size)));
}

const icoSizes = [16, 20, 24, 32, 48, 64];
fs.writeFileSync(
  path.join(out, 'tray.ico'),
  encodeICO(icoSizes.map((size) => ({ size, png: encodePNG(size, (x, y) => beeColor(x, y, 1 / size)) }))),
);
// A PNG too, for Linux trays and as a fallback if the .ico is missing.
fs.writeFileSync(path.join(out, 'tray.png'), encodePNG(32, (x, y) => beeColor(x, y, 1 / 32)));

console.log('wrote tray icons to', out);
