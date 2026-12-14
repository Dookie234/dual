// Renders the Dual logo (solid circle + outlined circle on a white rounded square)
// into build/dual.ico (16-256 px) and build/icon.png (512 px). No dependencies.
import fs from 'node:fs';
import zlib from 'node:zlib';

// Logo geometry in a 32x32 box (same as public/icon.svg).
const RECT_R = 7;
const A = { x: 11, y: 16, r: 7.5 };          // solid circle
const B = { x: 20.5, y: 16, r: 6.75, w: 1.5 }; // outlined circle (stroke centered on r)
const INK = [23, 23, 23];
const PAPER = [255, 255, 255];

function inRoundRect(x, y) {
  const cx = Math.min(Math.max(x, RECT_R), 32 - RECT_R);
  const cy = Math.min(Math.max(y, RECT_R), 32 - RECT_R);
  return (x - cx) ** 2 + (y - cy) ** 2 <= RECT_R ** 2;
}
function sample(x, y) {
  if (!inRoundRect(x, y)) return null;
  const db = Math.hypot(x - B.x, y - B.y);
  if (db <= B.r + B.w / 2) return db >= B.r - B.w / 2 ? INK : PAPER; // circle B is on top
  if (Math.hypot(x - A.x, y - A.y) <= A.r) return INK;
  return PAPER;
}

function render(size) {
  const ss = 8; // 8x8 supersampling for smooth edges
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sj = 0; sj < ss; sj++) for (let si = 0; si < ss; si++) {
      const c = sample(((i + (si + 0.5) / ss) / size) * 32, ((j + (sj + 0.5) / ss) / size) * 32);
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

const sizes = [16, 24, 32, 48, 64, 256];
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
console.log('wrote build/dual.ico', sizes.join(','), '+ build/icon.png 512');
