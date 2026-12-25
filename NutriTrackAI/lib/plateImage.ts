import { decode, encode } from 'jpeg-js';
import { Buffer } from 'buffer';
import { fromByteArray, toByteArray } from 'base64-js';

// jpeg-js uses the Node Buffer constructor when returning encoded bytes.
if (typeof globalThis.Buffer === 'undefined') globalThis.Buffer = Buffer;

type Frame = { width: number; height: number; data: Uint8Array };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const light = (p: Uint8Array, i: number) => (77 * p[i] + 150 * p[i + 1] + 29 * p[i + 2]) >> 8;

// Look for food texture near the centre. Limit the trim to protect rim dishes.
export function preparePlate(base64: string) {
  const {
    width: w,
    height: h,
    data: p,
  } = decode(toByteArray(base64), {
    useTArray: true,
    maxResolutionInMP: 2,
    maxMemoryUsageInMB: 64,
  });
  if (Math.min(w, h) < 80) throw new Error('Image too small');
  const n = 32,
    density = new Float32Array(n * n);
  let total = 0,
    cx = 0,
    cy = 0,
    luma = 0,
    samples = 0;
  for (let y = 4; y < h - 4; y += 4)
    for (let x = 4; x < w - 4; x += 4) {
      const i = (y * w + x) * 4,
        v = light(p, i);
      const u = x / w,
        t = y / h;
      const prior = Math.max(0, 1 - 3.7 * ((u - 0.5) ** 2 + (t - 0.5) ** 2));
      const texture = Math.abs(v - light(p, i - 12)) + Math.abs(v - light(p, i - 12 * w));
      const mass = prior * Math.min(50, texture);
      density[Math.floor(t * n) * n + Math.floor(u * n)] += mass;
      cx += mass * x;
      cy += mass * y;
      total += mass;
      luma += v * prior;
      samples += prior;
    }
  cx = total ? cx / total : w / 2;
  cy = total ? cy / total : h / 2;
  const side = Math.min(w, h);
  const width = Math.round(Math.min(w * 0.98, Math.max(side * 1.12, w * 0.8)));
  const height = Math.round(Math.min(h * 0.98, Math.max(side * 1.12, h * 0.8)));
  const left = clamp(Math.round(cx - width / 2), 0, w - width);
  const top = clamp(Math.round(cy - height / 2), 0, h - height);
  const gamma = clamp(1 + (luma / samples - 135) / 230, 0.77, 1.26);
  const lut = Uint8Array.from({ length: 256 }, (_, v) => Math.round(255 * (v / 255) ** gamma));
  const plate: Frame = { width, height, data: new Uint8Array(width * height * 4) };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = ((top + y) * w + left + x) * 4,
        j = (y * width + x) * 4;
      // Bounded sharpening reveals texture without adding colour to clipped whites.
      const v = light(p, i);
      const detail = x && y ? clamp((2 * v - light(p, i - 4) - light(p, i - 4 * w)) * 0.22, -10, 10) : 0;
      for (let c = 0; c < 3; c++) plate.data[j + c] = clamp(lut[p[i + c]] + detail, 0, 255);
      plate.data[j + 3] = 255;
    }
  const tile = 336,
    gap = 10,
    size = 2 * tile + gap;
  const board: Frame = { width: size, height: size, data: new Uint8Array(size * size * 4).fill(255) };
  const regions = [];
  for (let q = 0; q < 4; q++) {
    const col = q % 2,
      row = q >> 1;
    const anchorX = width * (0.25 + col * 0.5),
      anchorY = height * (0.25 + row * 0.5);
    let sx = 0,
      sy = 0,
      sum = 0;
    for (let k = 0; k < density.length; k++) {
      const x = (((k % n) + 0.5) * w) / n - left,
        y = (((k >> 5) + 0.5) * h) / n - top;
      if (Math.abs(x - anchorX) > width / 4 || Math.abs(y - anchorY) > height / 4) continue;
      sum += density[k];
      sx += density[k] * x;
      sy += density[k] * y;
    }
    const span = Math.round(0.62 * Math.min(width, height));
    const x0 = clamp(Math.round((sum ? (anchorX + sx / sum) / 2 : anchorX) - span / 2), 0, width - span);
    const y0 = clamp(
      Math.round((sum ? (anchorY + sy / sum) / 2 : anchorY) - span / 2),
      0,
      height - span,
    );
    regions.push({ x: left + x0, y: top + y0, span });
    for (let y = 0; y < tile; y++)
      for (let x = 0; x < tile; x++) {
        const i =
          ((y0 + Math.floor((y * span) / tile)) * width + x0 + Math.floor((x * span) / tile)) * 4;
        const j = ((row * (tile + gap) + y) * size + col * (tile + gap) + x) * 4;
        for (let c = 0; c < 3; c++) board.data[j + c] = plate.data[i + c];
      }
  }
  return { plate, board, regions };
}
export function jpeg(frame: Frame) {
  return fromByteArray(encode(frame, 84).data);
}
