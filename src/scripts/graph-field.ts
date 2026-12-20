/**
 * The Graph page: every Post, Work, Photo and Link and the Tags, Series, Albums and sections that
 * join them, laid out by a force simulation (graph-sim.ts) and painted the way the bamboo is.
 * Nodes and edges are splatted as ink into density buffers at one dot per 2 css px: one per
 * family (Writing, Archive, Works, each in its own tones) and `hot` (tags, sparks and whatever
 * the pointer lights). An 8x8 Bayer matrix dithers each into three tones; hot wins, else the
 * densest family. Kinds differ by shape: Posts round, Photos square, Links square rings, Works
 * diamonds. Labels sit on a second, crisp canvas.
 */
import { makeColorReader, type Rgb } from './color';
import { bounds, createSim, step, type SimNode } from './graph-sim';

interface GraphNode {
  id: string;
  kind: 'section' | 'post' | 'work' | 'photo' | 'link' | 'tag' | 'series' | 'album' | 'place';
  title: string;
  href: string;
}

const DOT = 2;
const FRAME_MS = 33;
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54,
  22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29,
  53, 21,
].map((v) => (v + 0.5) / 64);

/** Ordered dither of a density into 0 (paper) .. 3 (strongest tone). */
function level(v: number, t: number): number {
  if (v <= 0.004) return 0;
  const q = Math.min(v, 1) * 3;
  const f = Math.floor(q);
  return Math.min(3, f + (q - f > t ? 1 : 0));
}

/** Nodes that gather others: named at rest, sized by how much they hold. */
const GROUPS = new Set(['tag', 'place', 'series', 'album']);

/** Each node's family: 0 Writing, 1 Archive, 2 Works; Tags belong to none (-1) and glow hot. */
const FAMILIES = ['writing', 'archive', 'works'] as const;
function familyOf(d: GraphNode): number {
  if (d.kind === 'section') return FAMILIES.indexOf(d.id.split(':')[1] as (typeof FAMILIES)[number]);
  if (d.kind === 'post' || d.kind === 'series') return 0;
  if (d.kind === 'work') return 2;
  return d.kind === 'tag' ? -1 : 1;
}

/** Distance metric per shape: 0 round, 1 square, 2 diamond. */
type Shape = 0 | 1 | 2;

const pack = ([r, g, b]: Rgb) =>
  ((255 << 24) | (Math.round(b * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(r * 255)) >>> 0;

export function initGraph(root: HTMLElement) {
  const stage = root.querySelector<HTMLElement>('.graph__stage');
  const dots = root.querySelector<HTMLCanvasElement>('.graph__dots');
  const labels = root.querySelector<HTMLCanvasElement>('.graph__labels');
  const json = root.querySelector('script[type="application/json"]')?.textContent;
  const dctx = dots?.getContext('2d');
  const lctx = labels?.getContext('2d');
  if (!stage || !dots || !labels || !json || !dctx || !lctx) return;

  const { nodes: data, edges: pairs } = JSON.parse(json) as { nodes: GraphNode[]; edges: [string, string][] };
  const n = data.length;
  if (!n) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const html = document.documentElement;

  // ---- graph
  const index = new Map(data.map((d, i) => [d.id, i]));
  const edges = pairs.map(([a, b]) => [index.get(a)!, index.get(b)!] as [number, number]);
  const near = data.map(() => new Set<number>());
  for (const [a, b] of edges) {
    near[a]!.add(b);
    near[b]!.add(a);
  }
  const radii = data.map((d, i) => {
    const deg = near[i]!.size;
    if (d.kind === 'section') return 10;
    if (GROUPS.has(d.kind)) return Math.min(10, 4.5 + Math.sqrt(deg) * 1.3);
    return Math.min(11, 3 + Math.sqrt(deg) * 1.6);
  });
  const fam = data.map(familyOf);
  const edgeFam = edges.map(([a, b]) => Math.max(0, fam[a]! >= 0 ? fam[a]! : fam[b]!));
  const sim = createSim(radii, edges, Math.random, reduced ? 0 : 0.035);
  if (reduced) for (let i = 0; i < 400; i++) step(sim);
  const sn = sim.nodes;

  // ---- view state
  let W = 0;
  let H = 0;
  let gw = 0;
  let gh = 0;
  let dpr = 1;
  let ink = [new Float32Array(0), new Float32Array(0), new Float32Array(0)];
  let hot = new Float32Array(0);
  let img: ImageData | null = null;
  let px = new Uint32Array(0);
  const cam = { x: 0, y: 0, k: 1 };
  let autoFit = true;
  let hover = -1;
  let focus = 0;
  const lit = new Float32Array(n); // node is the hovered one or beside it
  const held = new Float32Array(n); // node is the hovered one
  const sparks: { a: number; b: number; t0: number; dur: number }[] = [];
  let lastSpark = 0;
  let dirty = true;
  const pointers = new Map<number, { x: number; y: number }>();
  let dragging = -1;
  let pan: { x: number; y: number; cx: number; cy: number } | null = null;
  let pinch: { d: number; k: number } | null = null;
  let travel = 0;

  // ---- colours
  const read = makeColorReader();
  let famTone = [[0], [0], [0]];
  let hotTone = [0, 0, 0, 0];
  let paper = '';
  let inkText = '';
  let muted = '';
  let accent = '';
  let font = '';
  function retheme() {
    const s = getComputedStyle(html);
    const v = (name: string) => s.getPropertyValue(name).trim();
    famTone = FAMILIES.map((f) => [
      0,
      ...[1, 2, 3].map((i) => pack(read(v(`--color-graph-${f}-${i}`), [0.5, 0.5, 0.5]))),
    ]);
    hotTone = [0, ...[1, 2, 3].map((i) => pack(read(v(`--color-graph-hot-${i}`), [0.8, 0.3, 0.5])))];
    paper = v('--color-paper');
    inkText = v('--color-ink');
    muted = v('--color-muted');
    accent = v('--color-accent-text');
    font = `12px ${v('--font-body') || 'sans-serif'}`;
    dirty = true;
  }
  retheme();
  new MutationObserver(retheme).observe(html, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);

  function resize() {
    W = stage!.clientWidth;
    H = stage!.clientHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    gw = Math.max(1, Math.ceil(W / DOT));
    gh = Math.max(1, Math.ceil(H / DOT));
    dots!.width = gw;
    dots!.height = gh;
    labels!.width = Math.round(W * dpr);
    labels!.height = Math.round(H * dpr);
    ink = ink.map(() => new Float32Array(gw * gh));
    hot = new Float32Array(gw * gh);
    img = dctx!.createImageData(gw, gh);
    px = new Uint32Array(img.data.buffer);
    dirty = true;
  }
  resize();
  new ResizeObserver(resize).observe(stage);

  // ---- painting helpers (dot space)
  function disk(buf: Float32Array, cx: number, cy: number, r: number, amp: number, ring: boolean, shape: Shape = 0) {
    if (amp <= 0.004) return;
    const halo = r * 1.5 + 3;
    const R = r + halo;
    const w = Math.max(0.9, r * 0.28);
    const x0 = Math.max(0, Math.floor(cx - R));
    const x1 = Math.min(gw - 1, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R));
    const y1 = Math.min(gh - 1, Math.ceil(cy + R));
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        // Square and diamond sized to sit beside a disk of the same r without looking heavier.
        const d = shape === 0 ? Math.sqrt(dx * dx + dy * dy) : shape === 1 ? Math.max(ax, ay) * 1.12 : (ax + ay) * 0.78;
        let v: number;
        if (ring) {
          const e = Math.abs(d - r) - w;
          v = e <= 0 ? 1 : e < halo ? (1 - e / halo) ** 2 * 0.4 : 0;
        } else v = d <= r ? 1 : d < R ? (1 - (d - r) / halo) ** 2 * 0.55 : 0;
        if (v) buf[y * gw + x]! += v * amp;
      }
    }
  }

  function line(buf: Float32Array, x0: number, y0: number, x1: number, y1: number, amp: number) {
    if (amp <= 0.004) return;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.ceil(len);
    for (let s = 0; s <= steps; s++) {
      const u = steps ? s / steps : 0;
      const x = Math.floor(x0 + (x1 - x0) * u);
      const y = Math.floor(y0 + (y1 - y0) * u);
      if (x >= 0 && y >= 0 && x < gw && y < gh) buf[y * gw + x]! += amp;
    }
  }

  const sx = (p: SimNode) => (p.x - cam.x) * cam.k + W / 2;
  const sy = (p: SimNode) => (p.y - cam.y) * cam.k + H / 2;

  // ---- frame
  function draw(now: number) {
    for (const b of ink) b.fill(0);
    hot.fill(0);
    const k = cam.k;
    const dim = 1 - focus * 0.72;

    for (let e = 0; e < edges.length; e++) {
      const [a, b] = edges[e]!;
      const p = sn[a]!;
      const q = sn[b]!;
      const ax = sx(p) / DOT;
      const ay = sy(p) / DOT;
      const bx = sx(q) / DOT;
      const by = sy(q) / DOT;
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const ux = (bx - ax) / len;
      const uy = (by - ay) / len;
      const ra = (p.r * k) / DOT + 1;
      const rb = (q.r * k) / DOT + 1;
      if (len <= ra + rb) continue;
      const on = focus * Math.max(held[a]! * lit[b]!, held[b]! * lit[a]!);
      const x0 = ax + ux * ra;
      const y0 = ay + uy * ra;
      const x1 = bx - ux * rb;
      const y1 = by - uy * rb;
      line(ink[edgeFam[e]!]!, x0, y0, x1, y1, 0.2 * (1 - focus * 0.55) * (1 - on));
      line(hot, x0, y0, x1, y1, on * 0.5);
    }

    for (const s of sparks) {
      const u = (now - s.t0) / s.dur;
      const p = sn[s.a]!;
      const q = sn[s.b]!;
      const e = u * u * (3 - 2 * u);
      const x = (sx(p) + (sx(q) - sx(p)) * e) / DOT;
      const y = (sy(p) + (sy(q) - sy(p)) * e) / DOT;
      disk(hot, x, y, 0.9, Math.sin(Math.PI * u) * 0.85, false);
    }

    for (let i = 0; i < n; i++) {
      const p = sn[i]!;
      const kind = data[i]!.kind;
      const breathe = reduced ? 1 : 1 + Math.sin(now * 0.0016 + p.phase) * 0.05;
      const r = (p.r * k * breathe) / DOT;
      const x = sx(p) / DOT;
      const y = sy(p) / DOT;
      if (x < -40 || y < -40 || x > gw + 40 || y > gh + 40) continue;
      const glow = lit[i]! * focus;
      const quiet = 1 - focus * 0.72 * (1 - lit[i]!);
      const inkAmp = quiet * (1 - glow);
      const f = ink[Math.max(0, fam[i]!)]!;
      if (kind === 'tag') {
        disk(hot, x, y, r, 0.42 * dim + glow * 0.6, true);
      } else if (kind === 'section') {
        // A hub in its family's own shape: Writing round, Archive square, Works diamond.
        const sh = Math.max(0, fam[i]!) as Shape;
        disk(f, x, y, r * 0.7, inkAmp, false, sh);
        disk(f, x, y, r * 1.6, inkAmp * 0.55, true, sh);
        disk(hot, x, y, r * 0.7, glow, false, sh);
      } else if (kind === 'place') {
        // A pin seen from above: a wide ring with room round a small dot.
        disk(f, x, y, r * 1.35, inkAmp * 0.8, true);
        disk(f, x, y, r * 0.42, inkAmp, false);
        disk(hot, x, y, r * 1.35, glow, true);
        disk(hot, x, y, r * 0.42, glow, false);
      } else if (kind === 'series' || kind === 'album') {
        const sh: Shape = kind === 'album' ? 1 : 0;
        disk(f, x, y, r, inkAmp * 0.9, true, sh);
        disk(f, x, y, r * 0.35, inkAmp, false, sh);
        disk(hot, x, y, r, glow, true, sh);
      } else if (kind === 'link') {
        disk(f, x, y, r, inkAmp, true, 1);
        disk(hot, x, y, r, glow, true, 1);
      } else {
        const sh: Shape = kind === 'photo' ? 1 : kind === 'work' ? 2 : 0;
        disk(f, x, y, r, inkAmp, false, sh);
        disk(hot, x, y, r, glow, false, sh);
      }
    }

    for (let y = 0; y < gh; y++) {
      const row = (y & 7) * 8;
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        const t = BAYER[row + (x & 7)]!;
        const h = level(hot[i]!, t);
        if (h) {
          px[i] = hotTone[h]!;
          continue;
        }
        let v = ink[0]![i]!;
        let f = 0;
        if (ink[1]![i]! > v) v = ink[(f = 1)]![i]!;
        if (ink[2]![i]! > v) v = ink[(f = 2)]![i]!;
        px[i] = famTone[f]![level(v, t)]!;
      }
    }
    dctx!.putImageData(img!, 0, 0);

    // Labels: sections always, the rest as you zoom in, and whatever the pointer lights.
    lctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    lctx!.clearRect(0, 0, W, H);
    lctx!.font = font;
    lctx!.textAlign = 'center';
    lctx!.textBaseline = 'top';
    lctx!.lineJoin = 'round';
    lctx!.lineWidth = 4;
    lctx!.strokeStyle = paper;
    const zoomed = Math.min(1, Math.max(0, (k - 1.15) / 0.5)) * 0.8;
    for (let i = 0; i < n; i++) {
      const p = sn[i]!;
      const d = data[i]!;
      const glow = lit[i]! * focus;
      const base = d.kind === 'section' ? 0.95 : GROUPS.has(d.kind) ? Math.max(0.7, zoomed) : zoomed;
      const a = Math.max(base * (1 - focus * 0.8 * (1 - lit[i]!)), glow);
      if (a < 0.03) continue;
      const x = sx(p);
      const y = sy(p) + p.r * k * (d.kind === 'section' ? 1.7 : d.kind === 'place' ? 1.4 : 1) + 6;
      if (x < -100 || x > W + 100 || y < -20 || y > H + 20) continue;
      const text = d.title.length > 30 ? `${d.title.slice(0, 29)}…` : d.title;
      lctx!.globalAlpha = a;
      lctx!.strokeText(text, x, y);
      lctx!.fillStyle = held[i]! > 0.5 ? accent : glow > 0.5 || d.kind === 'section' ? inkText : muted;
      lctx!.fillText(text, x, y);
    }
    lctx!.globalAlpha = 1;
  }

  function tick(now: number) {
    const moving = !reduced || dragging >= 0 || sim.alpha > 0.003;
    if (moving) step(sim, now, reduced ? 0 : 1);

    // Ease the highlight in and out (snap under reduced motion).
    const ease = reduced ? 1 : 0.2;
    const f0 = focus;
    focus += ((hover >= 0 ? 1 : 0) - focus) * ease;
    for (let i = 0; i < n; i++) {
      const on = hover >= 0 && (i === hover || near[hover]!.has(i)) ? 1 : 0;
      if (hover >= 0 || focus < 0.02) lit[i]! += (on - lit[i]!) * ease;
      held[i]! += ((i === hover ? 1 : 0) - held[i]!) * ease;
    }

    if (autoFit) {
      const b = bounds(sn);
      const fit = Math.min(1.8, (W - 48) / (b.x1 - b.x0 + 60), (H - 48) / (b.y1 - b.y0 + 80));
      const ef = reduced ? 1 : 0.08;
      cam.k += (fit - cam.k) * ef;
      cam.x += ((b.x0 + b.x1) / 2 - cam.x) * ef;
      cam.y += ((b.y0 + b.y1) / 2 - cam.y) * ef;
    }

    // Sparks: now and then a signal runs along an edge; from the hovered node, a quick flurry.
    if (!reduced && edges.length) {
      for (let s = sparks.length - 1; s >= 0; s--) if (now - sparks[s]!.t0 > sparks[s]!.dur) sparks.splice(s, 1);
      const gap = hover >= 0 ? 160 : 650;
      if (now - lastSpark > gap && sparks.length < 14) {
        lastSpark = now;
        if (hover >= 0 && near[hover]!.size) {
          const out = [...near[hover]!];
          sparks.push({ a: hover, b: out[Math.floor(Math.random() * out.length)]!, t0: now, dur: 700 });
        } else {
          const [a, b] = edges[Math.floor(Math.random() * edges.length)]!;
          sparks.push(Math.random() < 0.5 ? { a, b, t0: now, dur: 1800 } : { a: b, b: a, t0: now, dur: 1800 });
        }
      }
    }

    if (moving || dirty || Math.abs(focus - f0) > 0.001 || sparks.length || autoFit) {
      draw(now);
      dirty = false;
    }
  }

  // ---- loop, paused off screen and in hidden tabs
  let raf = 0;
  let last = 0;
  let onScreen = true;
  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    if (now - last < FRAME_MS) return;
    last = now;
    tick(now);
  }
  const run = () => {
    cancelAnimationFrame(raf);
    if (onScreen && !document.hidden) raf = requestAnimationFrame(loop);
  };
  new IntersectionObserver(([e]) => {
    onScreen = !!e?.isIntersecting;
    run();
  }).observe(stage);
  document.addEventListener('visibilitychange', run);
  run();
  requestAnimationFrame(() => stage.classList.add('is-live'));
  if (reduced) setTimeout(() => (autoFit = false), 100);

  // ---- pointer: drag a node, pan the sheet, wheel or pinch to zoom, click to open
  const local = (e: PointerEvent | WheelEvent) => {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toWorld = (x: number, y: number) => ({ x: (x - W / 2) / cam.k + cam.x, y: (y - H / 2) / cam.k + cam.y });
  function pick(x: number, y: number): number {
    const w = toWorld(x, y);
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const p = sn[i]!;
      const d = Math.hypot(p.x - w.x, p.y - w.y);
      if (d < p.r * (data[i]!.kind === 'section' ? 1.6 : 1) + 8 / cam.k && d < bestD) {
        best = i;
        bestD = d;
      }
    }
    return best;
  }
  const setHover = (i: number) => {
    if (i === hover) return;
    hover = i;
    stage.classList.toggle('is-pointing', i >= 0);
    dirty = true;
  };

  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a!.x - b!.x, a!.y - b!.y);
  };

  stage.addEventListener('pointerdown', (e) => {
    const p = local(e);
    pointers.set(e.pointerId, p);
    stage.setPointerCapture(e.pointerId);
    autoFit = false;
    travel = 0;
    if (pointers.size === 2) {
      if (dragging >= 0) sn[dragging]!.held = false;
      dragging = -1;
      pan = null;
      pinch = { d: spread(), k: cam.k };
      return;
    }
    const hit = pick(p.x, p.y);
    if (hit >= 0) {
      dragging = hit;
      sn[hit]!.held = true;
      sim.alpha = Math.max(sim.alpha, 0.25);
      setHover(hit);
    } else {
      pan = { x: p.x, y: p.y, cx: cam.x, cy: cam.y };
      stage.classList.add('is-grabbing');
    }
  });

  stage.addEventListener('pointermove', (e) => {
    const p = local(e);
    const prev = pointers.get(e.pointerId);
    if (prev) {
      travel += Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
      pointers.set(e.pointerId, p);
    }
    if (pinch && pointers.size === 2) {
      cam.k = Math.min(4, Math.max(0.3, (pinch.k * spread()) / pinch.d));
      dirty = true;
    } else if (dragging >= 0) {
      const w = toWorld(p.x, p.y);
      const node = sn[dragging]!;
      node.x = w.x;
      node.y = w.y;
      sim.alpha = Math.max(sim.alpha, 0.12);
      dirty = true;
    } else if (pan) {
      cam.x = pan.cx - (p.x - pan.x) / cam.k;
      cam.y = pan.cy - (p.y - pan.y) / cam.k;
      dirty = true;
    } else if (e.pointerType === 'mouse') setHover(pick(p.x, p.y));
  });

  const release = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (dragging >= 0) {
      const i = dragging;
      sn[i]!.held = false;
      dragging = -1;
      if (travel < 6 && e.type === 'pointerup') location.assign(data[i]!.href);
      if (e.pointerType !== 'mouse') setHover(-1);
    }
    pan = null;
    stage.classList.remove('is-grabbing');
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && dragging < 0) setHover(-1);
  });

  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      autoFit = false;
      const p = local(e);
      const w = toWorld(p.x, p.y);
      cam.k = Math.min(4, Math.max(0.3, cam.k * Math.exp(-e.deltaY * 0.0015)));
      cam.x = w.x - (p.x - W / 2) / cam.k;
      cam.y = w.y - (p.y - H / 2) / cam.k;
      dirty = true;
    },
    { passive: false },
  );

  // Keyboard: the list under the stage is the way in; focusing an item lights its node.
  root.querySelectorAll<HTMLElement>('[data-node]').forEach((el) => {
    const i = index.get(el.dataset.node!) ?? -1;
    el.addEventListener('focus', () => setHover(i));
    el.addEventListener('blur', () => setHover(-1));
  });
}
