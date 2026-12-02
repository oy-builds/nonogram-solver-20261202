// Nonogram solver: exact line solving (forward/backward placement DP) iterated to a
// fixpoint, then single-cell probing (both values tried; contradictions and common
// deductions forced), then deterministic depth-first search with propagation. All
// budgets are work counts, never the clock, so two runs write the same bytes.
// Reads <MAKEFUN_INPUT_DIR>/<id>/puzzle.txt, writes <MAKEFUN_OUTPUT_DIR>/<id>/solution.txt.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IN_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// Solve one line: states[i] is UNKNOWN/FILLED/EMPTY, clue is the block lengths.
// Returns null when no placement fits, else { forced, cover, placements } where
// forced[i] is 1/0 when cell i must be filled/empty in every placement (else -1),
// cover[i] counts the valid block placements covering cell i, and placements is the
// total number of valid block placements (a value-ordering heuristic input).
function lineForced(states, clue) {
  const n = states.length;
  const m = clue.length;
  const W = m + 1;
  const P = new Uint8Array((n + 1) * W);
  const S = new Uint8Array((n + 1) * W);
  const blocked = new Int32Array(n + 1); // prefix count of cells that cannot be filled
  for (let i = 0; i < n; i++) blocked[i + 1] = blocked[i] + (states[i] === EMPTY ? 1 : 0);
  const fillable = (a, b) => blocked[b] - blocked[a] === 0;
  const canEmpty = (i) => states[i] !== FILLED;

  P[0] = 1;
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      let ok = 0;
      if (canEmpty(i - 1) && P[(i - 1) * W + j]) ok = 1;
      if (!ok && j > 0) {
        const s = i - clue[j - 1];
        if (s >= 0 && fillable(s, i) && (s === 0 ? j - 1 === 0 : canEmpty(s - 1) && P[(s - 1) * W + (j - 1)])) ok = 1;
      }
      P[i * W + j] = ok;
    }
  }
  S[n * W + m] = 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m; j >= 0; j--) {
      let ok = 0;
      if (canEmpty(i) && S[(i + 1) * W + j]) ok = 1;
      if (!ok && j < m) {
        const e = i + clue[j];
        if (e <= n && fillable(i, e) && (e === n ? j + 1 === m : canEmpty(e) && S[(e + 1) * W + (j + 1)])) ok = 1;
      }
      S[i * W + j] = ok;
    }
  }
  if (!P[n * W + m]) return null;

  const canE = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!canEmpty(i)) continue;
    for (let j = 0; j <= m; j++) {
      if (P[i * W + j] && S[(i + 1) * W + j]) { canE[i] = 1; break; }
    }
  }
  const diff = new Int32Array(n + 1);
  let placements = 0;
  for (let j = 0; j < m; j++) {
    const L = clue[j];
    for (let s = 0; s + L <= n; s++) {
      if (!(s === 0 ? j === 0 : canEmpty(s - 1) && P[(s - 1) * W + j])) continue;
      if (!fillable(s, s + L)) continue;
      const e = s + L;
      if (!(e === n ? j + 1 === m : canEmpty(e) && S[(e + 1) * W + (j + 1)])) continue;
      diff[s]++; diff[e]--; placements++;
    }
  }
  const forced = new Int8Array(n).fill(-1);
  const cover = new Int32Array(n);
  let run = 0;
  for (let i = 0; i < n; i++) {
    run += diff[i];
    cover[i] = run;
    if (states[i] !== UNKNOWN) continue;
    const canF = run > 0;
    if (!canF && !canE[i]) return null;
    if (!canF) forced[i] = 0;
    else if (!canE[i]) forced[i] = 1;
  }
  return { forced, cover, placements };
}

// Propagate line solutions over the grid from the given dirty rows/columns.
// Mutates grid; returns false on contradiction.
function propagate(grid, ctx, rows, cols) {
  const { W, H, rowClues, colClues } = ctx;
  const rowQ = rows.slice();
  const colQ = cols.slice();
  const inR = new Uint8Array(H);
  const inC = new Uint8Array(W);
  for (const y of rowQ) inR[y] = 1;
  for (const x of colQ) inC[x] = 1;
  const states = new Uint8Array(Math.max(W, H));
  while (rowQ.length || colQ.length) {
    while (rowQ.length) {
      const y = rowQ.pop();
      inR[y] = 0;
      for (let x = 0; x < W; x++) states[x] = grid[y * W + x];
      const res = lineForced(states.subarray(0, W), rowClues[y]);
      if (!res) return false;
      for (let x = 0; x < W; x++) {
        const f = res.forced[x];
        if (f >= 0 && grid[y * W + x] === UNKNOWN) {
          grid[y * W + x] = f === 1 ? FILLED : EMPTY;
          if (!inC[x]) { colQ.push(x); inC[x] = 1; }
        }
      }
    }
    while (colQ.length) {
      const x = colQ.pop();
      inC[x] = 0;
      for (let y = 0; y < H; y++) states[y] = grid[y * W + x];
      const res = lineForced(states.subarray(0, H), colClues[x]);
      if (!res) return false;
      for (let y = 0; y < H; y++) {
        const f = res.forced[y];
        if (f >= 0 && grid[y * W + x] === UNKNOWN) {
          grid[y * W + x] = f === 1 ? FILLED : EMPTY;
          if (!inR[y]) { rowQ.push(y); inR[y] = 1; }
        }
      }
    }
  }
  return true;
}

// Probing: tentatively set each unknown cell both ways and propagate. A value that
// contradicts forces the other; cells set identically by both branches are forced
// too. A worklist re-probes only cells near deductions, and a deterministic probe
// budget caps the total work. Mutates grid (kept at a fixpoint); false on contradiction.
function probeDeduce(grid, ctx) {
  const { W, H } = ctx;
  const inQ = new Uint8Array(grid.length);
  const queue = [];
  const push = (i) => { if (!inQ[i] && grid[i] === UNKNOWN) { inQ[i] = 1; queue.push(i); } };
  for (let i = 0; i < grid.length; i++) push(i);
  const wake = (changed) => {
    const rows = new Set();
    const cols = new Set();
    for (const c of changed) { rows.add((c / W) | 0); cols.add(c % W); }
    for (const y of rows) for (let x = 0; x < W; x++) push(y * W + x);
    for (const x of cols) for (let y = 0; y < H; y++) push(y * W + x);
  };
  while (queue.length) {
    const cell = queue.pop();
    inQ[cell] = 0;
    if (grid[cell] !== UNKNOWN) continue;
    if (ctx.probes >= ctx.probeBudget) return true;
    ctx.probes++;
    const y = (cell / W) | 0;
    const x = cell % W;
    const gF = grid.slice(); gF[cell] = FILLED;
    const okF = propagate(gF, ctx, [y], [x]);
    const gE = grid.slice(); gE[cell] = EMPTY;
    const okE = propagate(gE, ctx, [y], [x]);
    if (!okF && !okE) return false;
    if (!okF || !okE) {
      const keep = okF ? gF : gE;
      const changed = [];
      for (let i = 0; i < grid.length; i++) if (grid[i] !== keep[i]) changed.push(i);
      grid.set(keep);
      wake(changed);
      continue;
    }
    const merged = [];
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === UNKNOWN && gF[i] !== UNKNOWN && gF[i] === gE[i]) merged.push(i);
    }
    if (merged.length) {
      const before = grid.slice();
      const rows = [];
      const cols = [];
      const seenR = new Set();
      const seenC = new Set();
      for (const i of merged) {
        grid[i] = gF[i];
        const ry = (i / W) | 0;
        const cx = i % W;
        if (!seenR.has(ry)) { seenR.add(ry); rows.push(ry); }
        if (!seenC.has(cx)) { seenC.add(cx); cols.push(cx); }
      }
      if (!propagate(grid, ctx, rows, cols)) return false;
      const changed = [];
      for (let i = 0; i < grid.length; i++) if (grid[i] !== before[i]) changed.push(i);
      wake(changed);
    }
  }
  return true;
}

// Depth-first search over a fully propagated grid. Returns a completed grid or null.
function search(grid, ctx) {
  ctx.nodes++;
  if (ctx.nodes > ctx.budget) return null;
  const { W, H } = ctx;
  const rowU = new Int32Array(H);
  const colU = new Int32Array(W);
  let best = -1;
  let bestScore = Infinity;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) { rowU[y]++; colU[x]++; }
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] !== UNKNOWN) continue;
      const s = rowU[y] + colU[x];
      if (s < bestScore) { bestScore = s; best = y * W + x; }
    }
  }
  if (best < 0) return grid;
  const bx = best % W;
  const by = (best / W) | 0;
  // Order the two values by how many of the row's valid placements cover the cell.
  const states = new Uint8Array(W);
  for (let x = 0; x < W; x++) states[x] = grid[by * W + x];
  const res = lineForced(states, ctx.rowClues[by]);
  const tryFilledFirst = res && res.placements > 0 ? res.cover[bx] * 2 >= res.placements : true;
  const order = tryFilledFirst ? [FILLED, EMPTY] : [EMPTY, FILLED];
  for (const v of order) {
    const next = grid.slice();
    next[best] = v;
    if (propagate(next, ctx, [by], [bx])) {
      const solved = search(next, ctx);
      if (solved) return solved;
    }
  }
  return null;
}

function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

function solvePuzzle(p) {
  const cells = p.width * p.height;
  const ctx = {
    W: p.width, H: p.height, rowClues: p.rows, colClues: p.cols,
    nodes: 0, budget: cells > 2500 ? 1000 : 4000,
    probes: 0, probeBudget: cells > 2500 ? 2500 : 6000,
  };
  const grid = new Uint8Array(cells);
  const allRows = Array.from({ length: p.height }, (_, i) => i);
  const allCols = Array.from({ length: p.width }, (_, i) => i);
  let out = grid;
  if (propagate(grid, ctx, allRows, allCols) && probeDeduce(grid, ctx)) {
    const solved = search(grid, ctx);
    if (solved) out = solved;
  }
  const lines = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += out[y * p.width + x] === FILLED ? '#' : '.';
    lines.push(row);
  }
  return lines.join('\n') + '\n';
}

for (const id of readdirSync(IN_DIR).sort()) {
  const text = readFileSync(join(IN_DIR, id, 'puzzle.txt'), 'utf8');
  const answer = solvePuzzle(parsePuzzle(text));
  mkdirSync(join(OUT_DIR, id), { recursive: true });
  writeFileSync(join(OUT_DIR, id, 'solution.txt'), answer);
}
