// Renders the Dual logo (solid circle + outlined circle on transparency)
// into build/dual.ico (16-256 px) and build/icon.png (512 px). No dependencies.
import fs from 'node:fs';
import zlib from 'node:zlib';

// Logo geometry in a 32x32 box (same as public/icon.svg).
const A = { x: 10.5, y: 16 };
const B = { x: 21.5, y: 16 };
const RADIUS = 8.5;
const RING = 1.75;
const HALO = 1;
const INK = [23, 23, 23];
const PAPER = [255, 255, 255];

// At small sizes the ring and white edge are kept at least ~1.5 px / 1 px wide so they stay crisp.
function sample(x, y, RING, HALO) {
  const db = Math.hypot(x - B.x, y - B.y);
  if (db <= RADIUS) return db >= RADIUS - RING ? INK : PAPER;
  const da = Math.hypot(x - A.x, y - A.y);
  if (da <= RADIUS) return INK;
  // Keep the white edge outside the combined silhouette.
  return Math.min(da, db) <= RADIUS + HALO ? PAPER : null;
}

function render(size) {
  const ring = Math.max(RING, (1.5 * 32) / size), halo = Math.max(HALO, 32 / size);
  const ss = 8; // 8x8 supersampling for smooth edges
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sj = 0; sj < ss; sj++) for (let si = 0; si < ss; si++) {
      const c = sample(((i + (si + 0.5) / ss) / size) * 32, ((j + (sj + 0.5) / ss) / size) * 32, ring, halo);
      if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
    }
    const o = (j * size + i) * 4, n = ss * ss;
    if (a) { px[o] = r / a; px[o + 1] = g / a; px[o + 2] = b / a; }
    px[o + 3] = Math.round((a / n) * 255);
  }
  return px;
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function png(size) {
  const px = render(size);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6; // RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Every size Windows asks for at 100-200% scaling, so it never has to stretch one.
const sizes = [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 128, 256];
const images = sizes.map(png);
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const e = 6 + i * 16;
  head[e] = s >= 256 ? 0 : s; head[e + 1] = s >= 256 ? 0 : s;
  head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(images[i].length, e + 8); head.writeUInt32LE(offset, e + 12);
  offset += images[i].length;
});
fs.mkdirSync('build', { recursive: true });
fs.writeFileSync('build/dual.ico', Buffer.concat([head, ...images]));
fs.writeFileSync('build/icon.png', png(512));
// Sharp PNG favicons for the app window (the taskbar icon of the Edge app window comes from these).
const FAV = [16, 24, 32, 48, 64, 96, 128, 192, 256];
fs.mkdirSync('public/icons', { recursive: true });
for (const s of FAV) fs.writeFileSync(`public/icons/icon-${s}.png`, png(s));
console.log('wrote build/dual.ico', sizes.join(','), '+ build/icon.png 512 + public/icons', FAV.join(','));
