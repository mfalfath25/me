import { describe, expect, it } from 'vitest';

import { bounds, createSim, step } from './graph-sim';

const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('graph-sim', () => {
  // 0–1–2 in a chain, 3 and 4 joined to each other only.
  const make = () =>
    createSim(
      [6, 6, 6, 6, 6],
      [
        [0, 1],
        [1, 2],
        [3, 4],
      ],
      seeded(3),
      0,
    );

  it('settles: joined nodes sit nearer than unjoined ones, and none overlap', () => {
    const sim = make();
    for (let i = 0; i < 600; i++) step(sim);
    const [a, b, c] = sim.nodes;
    expect(dist(a!, b!)).toBeLessThan(dist(a!, c!));
    for (let i = 0; i < 5; i++)
      for (let j = i + 1; j < 5; j++) expect(dist(sim.nodes[i]!, sim.nodes[j]!)).toBeGreaterThan(12);
  });

  it('cools to its floor and stays finite', () => {
    const sim = make();
    for (let i = 0; i < 600; i++) step(sim, i * 33, 1);
    expect(sim.alpha).toBeLessThan(0.001);
    const b = bounds(sim.nodes);
    expect(Number.isFinite(b.x0 + b.x1 + b.y0 + b.y1)).toBe(true);
  });

  it('leaves a held node where it was put', () => {
    const sim = make();
    sim.nodes[0]!.held = true;
    sim.nodes[0]!.x = 100;
    sim.nodes[0]!.y = -50;
    for (let i = 0; i < 50; i++) step(sim);
    expect(sim.nodes[0]).toMatchObject({ x: 100, y: -50 });
  });
});
