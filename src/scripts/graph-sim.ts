/**
 * The force layout behind the Graph page: nodes push each other apart, edges pull like springs, a
 * weak gravity holds the whole near the middle. Units are css px at zoom 1. Pure, so it can be tested.
 */
export interface SimNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Radius, css px. */
  r: number;
  /** Held under the pointer: its position is set from outside. */
  held?: boolean;
  /** Its own phase for the drift, so nodes don't sway in step. */
  phase: number;
  /** Charge: well-joined nodes push harder, so hubs keep their own clusters apart. */
  m: number;
}

export interface Sim {
  nodes: SimNode[];
  /** Flat pairs of node indices. */
  edges: Uint16Array;
  /** Heat: 1 when laid out afresh, cools toward `floor`. */
  alpha: number;
  floor: number;
}

const REPEL = 2600;
const SPRING = 0.04;
const GRAVITY = 0.012;
const DAMPING = 0.82;
const COOL = 0.985;

/** Rest length of an edge: room for both nodes and a gap. */
const restLength = (a: SimNode, b: SimNode) => 42 + (a.r + b.r) * 2.2;

/** Seed positions on a small spiral, so the first frames bloom outward from the middle. */
export function createSim(radii: number[], edges: [number, number][], rand = Math.random, floor = 0.035): Sim {
  const degree = radii.map(() => 0);
  for (const [a, b] of edges) {
    degree[a]!++;
    degree[b]!++;
  }
  const nodes = radii.map((r, i) => {
    const a = i * 2.39996; // golden angle
    const d = 6 * Math.sqrt(i + 1);
    return {
      x: Math.cos(a) * d,
      y: Math.sin(a) * d,
      vx: 0,
      vy: 0,
      r,
      phase: rand() * Math.PI * 2,
      m: 1 + degree[i]! * 0.2,
    };
  });
  return { nodes, edges: Uint16Array.from(edges.flat()), alpha: 1, floor };
}

/**
 * Advance one tick. `t` is the time in ms, for the drift; `drift` its strength (0 holds still once
 * cooled, as under reduced motion).
 */
export function step(sim: Sim, t = 0, drift = 0): void {
  const { nodes, edges } = sim;
  const n = nodes.length;
  const a = sim.alpha;

  for (let i = 0; i < n; i++) {
    const p = nodes[i]!;
    for (let j = i + 1; j < n; j++) {
      const q = nodes[j]!;
      let dx = q.x - p.x;
      let dy = q.y - p.y;
      let d2 = dx * dx + dy * dy;
      if (d2 < 0.01) {
        dx = (i - j) * 0.1;
        dy = 0.1;
        d2 = dx * dx + dy * dy;
      }
      const d = Math.sqrt(d2);
      let f = (REPEL * a * p.m * q.m) / d2;
      // Never overlap: a hard push once closer than both radii and a margin.
      const min = p.r + q.r + 6;
      if (d < min) f += (min - d) * 0.5;
      const fx = (dx / d) * f;
      const fy = (dy / d) * f;
      p.vx -= fx;
      p.vy -= fy;
      q.vx += fx;
      q.vy += fy;
    }
  }

  for (let e = 0; e < edges.length; e += 2) {
    const p = nodes[edges[e]!]!;
    const q = nodes[edges[e + 1]!]!;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
    const f = (d - restLength(p, q)) * SPRING * a;
    const fx = (dx / d) * f;
    const fy = (dy / d) * f;
    p.vx += fx;
    p.vy += fy;
    q.vx -= fx;
    q.vy -= fy;
  }

  for (const p of nodes) {
    p.vx -= p.x * GRAVITY * a;
    p.vy -= p.y * GRAVITY * a;
    if (drift) {
      p.vx += Math.sin(t * 0.00045 + p.phase) * 0.018 * drift;
      p.vy += Math.cos(t * 0.00037 + p.phase * 1.7) * 0.018 * drift;
    }
    if (p.held) {
      p.vx = p.vy = 0;
      continue;
    }
    p.vx *= DAMPING;
    p.vy *= DAMPING;
    p.x += p.vx;
    p.y += p.vy;
  }

  sim.alpha = Math.max(sim.floor, a * COOL);
}

/** Bounding box of the nodes, radii included. */
export function bounds(nodes: SimNode[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of nodes) {
    x0 = Math.min(x0, p.x - p.r);
    y0 = Math.min(y0, p.y - p.r);
    x1 = Math.max(x1, p.x + p.r);
    y1 = Math.max(y1, p.y + p.r);
  }
  return nodes.length ? { x0, y0, x1, y1 } : { x0: -1, y0: -1, x1: 1, y1: 1 };
}
