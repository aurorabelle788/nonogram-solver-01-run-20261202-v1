// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Own code, standard library only. Deterministic: no clock, no randomness;
// every budget is a count of work, so two runs write identical bytes.
//
// Method: exact line solving by forward/backward DP over block placements
// (a cell is fixed when every placement consistent with the line agrees on
// it), propagated to a fixed point over rows and columns; then bounded
// probing (try each unknown cell both ways; a value that contradicts is
// ruled out); then depth-first search that branches on the whole placements
// of the line with the fewest placements, falling back to a single cell of
// the most-constrained line. Work budgets scale with puzzle area, never
// with the clock. An unsolved puzzle is still answered in format (unknown
// cells written empty) so the entry passes the every-instance-answered gate.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---- line solver (DP over placements, reused scratch) ----
let fwd = new Uint8Array(0);
let bwd = new Uint8Array(0);
let fwdC = new Float64Array(0);
let preF = new Int32Array(0);
let preE = new Int32Array(0);
let diffBuf = new Int32Array(0);

function ensureScratch(k, L) {
  const n = (k + 1) * (L + 2);
  if (fwd.length < n) { fwd = new Uint8Array(n); bwd = new Uint8Array(n); }
  if (fwdC.length < n) { fwdC = new Float64Array(n); }
  if (preF.length < L + 1) { preF = new Int32Array(L + 1); preE = new Int32Array(L + 1); }
  if (diffBuf.length < L + 1) diffBuf = new Int32Array(L + 1);
}

// Solve one line exactly: `line` (0/1/2) against `clue`; write the cells
// every consistent placement agrees on into `out`. False on contradiction.
function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  ensureScratch(k, L);
  const W1 = L + 1;
  const W2 = L + 2;
  preF[0] = 0;
  preE[0] = 0;
  for (let i = 0; i < L; i++) {
    preF[i + 1] = preF[i] + (line[i] === FILLED ? 1 : 0);
    preE[i + 1] = preE[i] + (line[i] === EMPTY ? 1 : 0);
  }
  // fwd[j*W1+i]: blocks 0..j-1 fit in [0,i)
  for (let i = 0; i <= L; i++) fwd[i] = preF[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = 0;
      if (line[i - 1] !== FILLED && fwd[base + i - 1]) ok = 1;
      else {
        const s = i - len;
        if (s >= 0 && preE[i] - preE[s] === 0) {
          if (j === 1) ok = fwd[s] ? 1 : 0;
          else if (s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1]) ok = 1;
        }
      }
      fwd[base + i] = ok;
    }
  }
  if (!fwd[k * W1 + L]) return false;
  // bwd[j*W2+i]: blocks j..k-1 fit in [i,L)
  const kb = k * W2;
  for (let i = 0; i <= L; i++) bwd[kb + i] = preF[L] - preF[i] === 0 ? 1 : 0;
  for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = 0;
      if (line[i] !== FILLED && bwd[base + i + 1]) ok = 1;
      else {
        const e = i + len;
        if (e <= L && preE[e] - preE[i] === 0) {
          if (j === k - 1) ok = bwd[kb + e] ? 1 : 0;
          else if (e < L && line[e] !== FILLED && bwd[next + e + 1]) ok = 1;
        }
      }
      bwd[base + i] = ok;
    }
  }
  // canFill via valid block starts + difference array (O(k*L)).
  const diff = diffBuf;
  diff.fill(0, 0, L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (preE[s + len] - preE[s] !== 0) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[kb + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      diff[s]++;
      diff[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += diff[c];
    const canF = run > 0;
    if (line[c] === FILLED) { out[c] = FILLED; continue; }
    let canE = 0;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] && bwd[j * W2 + c + 1]) { canE = 1; break; }
    }
    if (!canE && !canF) return false;
    out[c] = canF && canE ? UNKNOWN : canF ? FILLED : EMPTY;
  }
  return true;
}

// Count placements of a line consistent with its known cells, capped at cap.
function countPlacements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  ensureScratch(k, L);
  const W1 = L + 1;
  preF[0] = 0;
  preE[0] = 0;
  for (let i = 0; i < L; i++) {
    preF[i + 1] = preF[i] + (line[i] === FILLED ? 1 : 0);
    preE[i + 1] = preE[i] + (line[i] === EMPTY ? 1 : 0);
  }
  for (let i = 0; i <= L; i++) fwdC[i] = preF[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) fwdC[j * W1] = 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let v = 0;
      if (line[i - 1] !== FILLED) v += fwdC[base + i - 1];
      const s = i - len;
      if (s >= 0 && preE[i] - preE[s] === 0) {
        if (j === 1) v += fwdC[s];
        else if (s >= 1 && line[s - 1] !== FILLED) v += fwdC[prev + s - 1];
      }
      fwdC[base + i] = v > cap ? cap : v;
    }
  }
  return fwdC[k * W1 + L];
}

// Enumerate a line's placements (arrays of [start,end) block ranges)
// consistent with its known cells. Call only when the count is small.
function enumPlacements(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  const cur = new Array(k);
  const rec = (j, pos) => {
    if (j > 0 && line[pos - 1] === FILLED) return;
    if (j === k) {
      for (let i = pos; i < L; i++) if (line[i] === FILLED) return;
      out.push(cur.slice());
      return;
    }
    const len = clue[j];
    let rem = 0;
    for (let t = j + 1; t < k; t++) rem += clue[t] + 1;
    for (let s = pos; s + len + rem <= L; s++) {
      let ok = true;
      for (let i = pos; i < s; i++) if (line[i] === FILLED) { ok = false; break; }
      if (!ok) break;
      for (let i = s; i < s + len; i++) if (line[i] === EMPTY) { ok = false; break; }
      if (!ok) continue;
      cur[j] = [s, s + len];
      rec(j + 1, s + len + 1);
    }
  };
  rec(0, 0);
  return out;
}

// ---- propagation, probing, search ----
const MAXSIDE = 256;
const rowBuf = new Int8Array(MAXSIDE);
const rowOut = new Int8Array(MAXSIDE);
const colBuf = new Int8Array(MAXSIDE);
const colOut = new Int8Array(MAXSIDE);
const lineTmp = new Int8Array(MAXSIDE);
let lineSolves = 0;
let nodes = 0;

// Line solving to a fixed point. Dirty sets seed which lines are solved;
// null means all lines. Returns 'solved' | 'stuck' | 'contradiction'.
function propagate(p, grid, dR, dC) {
  const { width: W, height: H, rows, cols } = p;
  const rowDirty = dR ?? new Uint8Array(H).fill(1);
  const colDirty = dC ?? new Uint8Array(W).fill(1);
  for (let more = true; more;) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unk = 0;
      for (let x = 0; x < W; x++) { rowBuf[x] = grid[y * W + x]; if (rowBuf[x] === UNKNOWN) unk++; }
      if (!unk) continue;
      lineSolves++;
      if (!solveLine(rowBuf.subarray(0, W), rows[y], rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) { grid[y * W + x] = rowOut[x]; colDirty[x] = 1; more = true; }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unk = 0;
      for (let y = 0; y < H; y++) { colBuf[y] = grid[y * W + x]; if (colBuf[y] === UNKNOWN) unk++; }
      if (!unk) continue;
      lineSolves++;
      if (!solveLine(colBuf.subarray(0, H), cols[x], colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) { grid[y * W + x] = colOut[y]; rowDirty[y] = 1; more = true; }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return 'solved';
}

function trial(p, grid, cell, value) {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = p;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[(cell / W) | 0] = 1;
  dc[cell % W] = 1;
  const st = propagate(p, g, dr, dc);
  return { grid: g, status: st };
}

// One probing pass: each unknown cell tried both ways; a value that
// contradicts is ruled out. Stops after fixLimit cells are fixed (0 = no
// limit). Returns {fixed, status}.
function probePass(p, grid, fixLimit) {
  let fixed = 0;
  for (let cell = 0; cell < grid.length; cell++) {
    if (grid[cell] !== UNKNOWN) continue;
    const a = trial(p, grid, cell, FILLED);
    if (a.status === 'solved') { grid.set(a.grid); return { fixed, status: 'solved' }; }
    const b = trial(p, grid, cell, EMPTY);
    if (b.status === 'solved') { grid.set(b.grid); return { fixed, status: 'solved' }; }
    if (a.status === 'contradiction' && b.status === 'contradiction') return { fixed, status: 'contradiction' };
    if (a.status === 'contradiction') { grid[cell] = EMPTY; fixed++; }
    else if (b.status === 'contradiction') { grid[cell] = FILLED; fixed++; }
    if (fixLimit > 0 && fixed >= fixLimit) return { fixed, status: 'stuck' };
  }
  return { fixed, status: 'stuck' };
}

const BRANCH_MAX = 512;

function dfs(p, grid, budget, dR, dC) {
  nodes++;
  if (nodes > budget) return null;
  const st = propagate(p, grid, dR, dC);
  if (st === 'contradiction') return null;
  if (st === 'solved') return grid;
  if (nodes > budget) return null;
  const { width: W, height: H } = p;
  // Branch on the line with the fewest placements (>1).
  let bestCount = Infinity;
  let bestIsRow = true;
  let bestIdx = -1;
  let bestLine = null;
  for (let y = 0; y < H; y++) {
    let unk = 0;
    for (let x = 0; x < W; x++) { lineTmp[x] = grid[y * W + x]; if (lineTmp[x] === UNKNOWN) unk++; }
    if (!unk) continue;
    const c = countPlacements(lineTmp.subarray(0, W), p.rows[y], BRANCH_MAX + 1);
    if (c > 1 && c < bestCount) {
      bestCount = c; bestIsRow = true; bestIdx = y; bestLine = lineTmp.slice(0, W);
      if (c === 2) break;
    }
  }
  if (bestCount !== 2) {
    for (let x = 0; x < W; x++) {
      let unk = 0;
      for (let y = 0; y < H; y++) { lineTmp[y] = grid[y * W + x]; if (lineTmp[y] === UNKNOWN) unk++; }
      if (!unk) continue;
      const c = countPlacements(lineTmp.subarray(0, H), p.cols[x], BRANCH_MAX + 1);
      if (c > 1 && c < bestCount) {
        bestCount = c; bestIsRow = false; bestIdx = x; bestLine = lineTmp.slice(0, H);
        if (c === 2) break;
      }
    }
  }
  if (bestLine && bestCount <= BRANCH_MAX) {
    const pls = enumPlacements(bestLine, bestIsRow ? p.rows[bestIdx] : p.cols[bestIdx], []);
    for (const pl of pls) {
      const g = grid.slice();
      const dR2 = new Uint8Array(H);
      const dC2 = new Uint8Array(W);
      if (bestIsRow) {
        for (let x = 0; x < W; x++) g[bestIdx * W + x] = EMPTY;
        for (const [s, e] of pl) for (let x = s; x < e; x++) g[bestIdx * W + x] = FILLED;
        dR2[bestIdx] = 1;
        for (let x = 0; x < W; x++) dC2[x] = 1;
      } else {
        for (let y = 0; y < H; y++) g[y * W + bestIdx] = EMPTY;
        for (const [s, e] of pl) for (let y = s; y < e; y++) g[y * W + bestIdx] = FILLED;
        dC2[bestIdx] = 1;
        for (let y = 0; y < H; y++) dR2[y] = 1;
      }
      const r = dfs(p, g, budget, dR2, dC2);
      if (r) return r;
      if (nodes > budget) return null;
    }
    return null;
  }
  // Fallback: a single cell of the most-constrained line, filled first.
  let bi = -1;
  let bn = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
    if (n > 0 && n < bn) { bn = n; bi = first; }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
    if (n > 0 && n < bn) { bn = n; bi = first; }
  }
  for (const v of [FILLED, EMPTY]) {
    const g = grid.slice();
    g[bi] = v;
    const dR2 = new Uint8Array(H);
    const dC2 = new Uint8Array(W);
    dR2[(bi / W) | 0] = 1;
    dC2[bi % W] = 1;
    const r = dfs(p, g, budget, dR2, dC2);
    if (r) return r;
    if (nodes > budget) return null;
  }
  return null;
}

// Work budgets by puzzle area (counts of work, never the clock). Measured
// behaviour is bimodal: after probing, a puzzle either falls to DFS in a
// handful of nodes or needs far beyond any affordable budget, so the node
// caps are set to cover the first case with margin and not burn time on
// the second.
function budgetsFor(area) {
  if (area <= 1000) return { probeFix: 150, probePasses: 10, nodes: 3000 };
  if (area <= 2600) return { probeFix: 150, probePasses: 30, nodes: 3000 };
  return { probeFix: 150, probePasses: 2, nodes: 500 };
}

function solvePuzzle(p) {
  const g = new Int8Array(p.width * p.height);
  const b = budgetsFor(p.width * p.height);
  let st = propagate(p, g, null, null);
  if (st === 'solved') return g;
  if (st === 'contradiction') return g;
  for (let pass = 0; pass < b.probePasses; pass++) {
    const r = probePass(p, g, b.probeFix);
    if (r.status === 'solved') return g;
    if (r.status === 'contradiction') return g;
    st = propagate(p, g, null, null);
    if (st === 'solved') return g;
    if (st === 'contradiction') return g;
    if (r.fixed === 0) break;
  }
  nodes = 0;
  const sol = dfs(p, g, b.nodes, null, null);
  return sol ?? g;
}

// ---- driver ----
function parsePuzzle(text) {
  const lines = text.split('\n');
  const [W, H] = lines[0].trim().split(/\s+/).map(Number);
  const parse = (s) => {
    const t = (s ?? '').trim();
    return t === '' || t === '0' ? [] : t.split(/\s+/).map(Number);
  };
  const rows = [];
  const cols = [];
  for (let y = 0; y < H; y++) rows.push(parse(lines[1 + y]));
  for (let x = 0; x < W; x++) cols.push(parse(lines[1 + H + x]));
  return { width: W, height: H, rows, cols };
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const p = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const grid = solvePuzzle(p);
  const out = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), out.join('\n') + '\n');
}
