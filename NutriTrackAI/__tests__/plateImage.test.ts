import { describe, it, expect } from 'vitest';
import { jpeg, preparePlate } from '../lib/plateImage';

function frame(width: number, height: number, level: number) {
  const data = new Uint8Array(width * height * 4).fill(level);
  return jpeg({ width, height, data });
}

describe('meal photo preparation', () => {
  it('normalizes exposure without losing the aspect of square dishes', () => {
    const dark = preparePlate(frame(180, 180, 52)).plate;
    const light = preparePlate(frame(180, 180, 211)).plate;
    expect(dark.data[0]).toBeGreaterThan(52);
    expect(light.data[0]).toBeLessThan(211);
    expect(dark.width).toEqual(dark.height);
    expect(jpeg(dark)).toMatch(/^\/9j\//);
  });
  it('creates bounded overlapping views in both orientations', () => {
    for (const [w, h] of [
      [240, 160],
      [160, 240],
    ]) {
      const { regions, board } = preparePlate(frame(w, h, 120));
      expect(regions).toHaveLength(4);
      for (const { x, y, span } of regions) {
        expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
        expect(x + span).toBeLessThanOrEqual(w);
        expect(y + span).toBeLessThanOrEqual(h);
      }
      expect(regions[0].x + regions[0].span).toBeGreaterThan(regions[1].x);
      expect(regions[0].y + regions[0].span).toBeGreaterThan(regions[2].y);
      expect(board.data[340 * 4]).toBe(255);
    }
  });
  it('rejects corrupt data for full-image fallback', () => {
    expect(() => preparePlate('YWJj')).toThrow();
  });
});
