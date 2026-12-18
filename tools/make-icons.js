// Рисует значки приложения (PNG) без сторонних библиотек: node tools/make-icons.js
// Рисунок - кружок БЖУ с главного экрана: три кольца на три четверти круга на светлом фоне.
// Кольца лежат внутри круга 40% от размера - так значок не обрежется ни в круг, ни в квадрат (maskable).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../app/icons/', import.meta.url));
const BG = [0xF4, 0xF1, 0xEA];
// Белок, жиры, углеводы - цвета светлой темы. share - какая часть трёх четвертей заполнена.
const RINGS = [
  { color: [0x1F, 0x6F, 0x5C], share: 1 },
  { color: [0xA8, 0x6E, 0x1A], share: 0.78 },
  { color: [0x4A, 0x77, 0xA8], share: 0.56 }
];
const TRACK = [0xE5, 0xDF, 0xD4];
const SWEEP = 0.75;

// Расстояние от точки до дуги с круглыми концами. Угол 0 - сверху, по часовой стрелке.
function arcDistance(x, y, r, from, to) {
  const ang = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;
  if (ang >= from && ang <= to) return Math.abs(Math.hypot(x, y) - r);
  const end = a => [r * Math.sin(a * 2 * Math.PI), -r * Math.cos(a * 2 * Math.PI)];
  const [x1, y1] = end(from), [x2, y2] = end(to);
  return Math.min(Math.hypot(x - x1, y - y1), Math.hypot(x - x2, y - y2));
}

function draw(size) {
  const px = new Uint8Array(size * size * 3);
  const unit = size / 100;          // рисуем в сетке 100 × 100
  const stroke = 8.4, gap = 2.6, outer = 36;
  const layers = [];
  RINGS.forEach((ring, i) => {
    const r = outer - stroke / 2 - i * (stroke + gap);
    // Пустая четверть - слева сверху, как на главном экране: кольцо идёт от «12 часов» по часовой.
    layers.push({ r, from: 0, to: SWEEP, color: TRACK });
    layers.push({ r, from: 0, to: SWEEP * ring.share, color: ring.color });
  });
  const SS = 4; // сглаживание: 4 × 4 точки на пиксель
  for (let py = 0; py < size; py++) {
    for (let pxl = 0; pxl < size; pxl++) {
      let acc = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((pxl + (sx + 0.5) / SS) / unit) - 50;
          const y = ((py + (sy + 0.5) / SS) / unit) - 50;
          let c = BG;
          for (const l of layers) if (arcDistance(x, y, l.r, l.from, l.to) <= stroke / 2) c = l.color;
          acc = acc.map((v, k) => v + c[k]);
        }
      }
      const o = (py * size + pxl) * 3;
      for (let k = 0; k < 3; k++) px[o + k] = Math.round(acc[k] / (SS * SS));
    }
  }
  return px;
}

// PNG: RGB, 8 бит, без прозрачности (iPhone прозрачность в значке закрашивает чёрным).
const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = buf => {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    Buffer.from(rgb.buffer, y * size * 3, size * 3).copy(raw, y * (size * 3 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

mkdirSync(OUT, { recursive: true });
for (const [name, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180], ['favicon-32.png', 32]]) {
  writeFileSync(OUT + name, png(size, draw(size)));
  console.log(name);
}
