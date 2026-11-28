// solve.js — a fast drop-in for makefun-diff 1.0.0.
//
// Same answers as makefun-diff 1.0.0 on every input, faster: the reference
// keeps a full path history as a linked list of heap objects for every
// diagonal at every edit distance, and compares lines as strings. This
// version interns every distinct line to a small integer once, then runs
// the identical Myers greedy search (same diagonals, same deletion-first
// tie-break, no edge pruning, same first path to reach both ends) over a
// flat Int32Array trace of "old lines consumed" per (d, k), and rebuilds
// the edit script by walking that trace backwards with the same choice
// rule. The patch is then built by the same hunk rule as the reference.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** Run kinds: kept, deleted, inserted. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + '\n');
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/**
 * The edit-script runs of the middle slices A[aOff .. aOff+n) into
 * B[bOff .. bOff+m), as [kind, count] pairs in order, by the reference's
 * rule: common prefix/suffix are already trimmed by the caller, and the
 * search below is Myers's greedy search from the first lines, keeping on
 * each diagonal the path reaching furthest into the old text, the deletion
 * when a deletion and an insertion reach the same point, never moving past
 * either text's end, pruning no edge diagonal, and following every run of
 * equal lines as far as it goes; the first path to reach both ends wins.
 */
function myersRuns(A, aOff, n, B, bOff, m) {
  // Work on views so the snake loop indexes without adding the offsets.
  const a2 = A.subarray(aOff, aOff + n);
  const b2 = B.subarray(bOff, bOff + m);
  // Trace: level d occupies V[d*d .. d*d + 2d]; entry k+d holds the old
  // lines consumed on diagonal k after d edits (or -1 when no path
  // reaches it). Grows geometrically; (D+1)^2 entries at most.
  let cap = 64;
  let V = new Int32Array(cap * cap);

  // d = 0: the snake from (0, 0).
  let x = 0;
  const lim0 = n < m ? n : m;
  while (x < lim0 && a2[x] === b2[x]) x++;
  V[0] = x;

  let D = 0;
  let kEnd = 0;
  if (x < n || x < m) {
    let done = false;
    outer: for (let d = 1; d <= n + m; d++) {
      if (d >= cap) {
        const ncap = cap * 2;
        const NV = new Int32Array(ncap * ncap);
        NV.set(V);
        V = NV;
        cap = ncap;
      }
      const base = d * d;
      const pbase = (d - 1) * (d - 1);
      // One step of the search on diagonal k, from its two predecessor
      // paths (rm: the deletion from k - 1, ad: the insertion from k + 1,
      // -1 when no path reaches that diagonal). The deletion is taken
      // when it reaches at least as far into the old text as the
      // insertion; then the snake follows every equal line as far as it
      // goes. Sets D/kEnd and stops the search when a path reaches both
      // ends. The reached value is left in `reached`.
      let reached = -1;
      // k = -d: only the insertion from diagonal -(d-1) can reach it.
      {
        const k = -d;
        const ad = V[pbase];
        let xx = -1;
        if (ad !== -1 && ad - k - 1 < m) {
          xx = ad;
          const yy = xx - k;
          const span = n - xx < m - yy ? n - xx : m - yy;
          let s = 0;
          while (s < span && a2[xx + s] === b2[yy + s]) s++;
          xx += s;
          if (xx >= n && xx - k >= m) reached = xx;
        }
        V[base] = xx;
        if (reached !== -1) {
          D = d;
          kEnd = k;
          done = true;
          break outer;
        }
      }
      // Middle diagonals: both predecessors exist.
      for (let k = -d + 2; k <= d - 2; k += 2) {
        const rm = V[pbase + k + d - 2];
        const ad = V[pbase + k + d];
        const canRemove = rm !== -1 && rm < n;
        const canAdd = ad !== -1 && ad - k - 1 < m;
        let xx = -1;
        if (canRemove || canAdd) {
          xx = canRemove && (!canAdd || rm >= ad - 1) ? rm + 1 : ad;
          const yy = xx - k;
          const span = n - xx < m - yy ? n - xx : m - yy;
          let s = 0;
          while (s < span && a2[xx + s] === b2[yy + s]) s++;
          xx += s;
          if (xx >= n && xx - k >= m) reached = xx;
        }
        V[base + k + d] = xx;
        if (reached !== -1) {
          D = d;
          kEnd = k;
          done = true;
          break outer;
        }
      }
      // k = d: only the deletion from diagonal d-1 can reach it.
      {
        const k = d;
        const rm = V[pbase + 2 * d - 2];
        let xx = -1;
        if (rm !== -1 && rm < n) {
          xx = rm + 1;
          const yy = xx - k;
          const span = n - xx < m - yy ? n - xx : m - yy;
          let s = 0;
          while (s < span && a2[xx + s] === b2[yy + s]) s++;
          xx += s;
          if (xx >= n && xx - k >= m) reached = xx;
        }
        V[base + 2 * d] = xx;
        if (reached !== -1) {
          D = d;
          kEnd = k;
          done = true;
          break outer;
        }
      }
    }
    if (!done) throw new Error('makefun-diff: the search ended without reaching both ends');
  }

  // Walk the trace backwards from (D, kEnd), re-making each step's
  // choice with the same rule, collecting [kind, count] pairs in
  // reverse order; the snake at each step is the gap between the
  // step's endpoint and the point its edit move landed on.
  const rev = [];
  if (D === 0) {
    if (x > 0) rev.push([KEEP, x]);
  } else {
    let d = D;
    let k = kEnd;
    while (d > 0) {
      const pbase = (d - 1) * (d - 1);
      const rm = k >= -d + 2 ? V[pbase + k + d - 2] : -1;
      const ad = k <= d - 2 ? V[pbase + k + d] : -1;
      const canRemove = rm !== -1 && rm < n;
      const canAdd = ad !== -1 && ad - k - 1 < m;
      const byDel = canRemove ? rm : -2;
      const byIns = canAdd ? ad - 1 : -2;
      const curX = V[d * d + k + d];
      let xs;
      let editKind;
      if (byDel >= byIns) {
        xs = rm + 1;
        editKind = DELETE;
        k = k - 1;
      } else {
        xs = ad;
        editKind = INSERT;
        k = k + 1;
      }
      const snake = curX - xs;
      if (snake > 0) rev.push([KEEP, snake]);
      rev.push([editKind, 1]);
      d--;
    }
    const x0 = V[0];
    if (x0 > 0) rev.push([KEEP, x0]);
  }

  // Reverse into forward order, merging runs of one kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const pair = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === pair[0]) last[1] += pair[1];
    else runs.push([pair[0], pair[1]]);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** The patch of the two texts' line arrays under the given runs. */
function buildPatch(a, b, runs, n, m) {
  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const pair of runs) {
    const kind = pair[0];
    const count = pair[1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [FORMAT + ' old=' + n + ' new=' + m + ' hunks=' + hunks.length + ' deleted=' + deleted + ' inserted=' + inserted + '\n'];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push('@ ' + (oldStart + 1) + ' ' + (oldEnd - oldStart) + ' ' + (newStart + 1) + ' ' + (newEnd - newStart) + '\n');
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // Intern every distinct line to a small integer, shared by both texts,
  // so the search compares integers instead of strings.
  const ids = new Map();
  const A = new Int32Array(n);
  const B = new Int32Array(m);
  let next = 0;
  for (let i = 0; i < n; i++) {
    const s = a[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = next++;
      ids.set(s, id);
    }
    A[i] = id;
  }
  for (let i = 0; i < m; i++) {
    const s = b[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = next++;
      ids.set(s, id);
    }
    B[i] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  const mid = myersRuns(A, prefix, n - prefix - suffix, B, prefix, m - prefix - suffix);
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  for (const pair of mid) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === pair[0]) last[1] += pair[1];
    else runs.push([pair[0], pair[1]]);
  }
  if (suffix > 0) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === KEEP) last[1] += suffix;
    else runs.push([KEEP, suffix]);
  }

  return buildPatch(a, b, runs, n, m);
}
