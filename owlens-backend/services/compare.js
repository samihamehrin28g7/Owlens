// Sentence-level comparison of two texts using a longest common subsequence.
// Returns the sentences in order, each marked same, removed (only in A) or added (only in B).

function splitSentences(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function diffSentences(a, b) {
  const n = a.length;
  const m = b.length;
  // dp[i][j] = length of the longest common subsequence of a[i..] and b[j..]
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const ops = [];
  const stats = { same: 0, removed: 0, added: 0 };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ type: 'same', text: a[i] }); stats.same++; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ type: 'removed', text: a[i] }); stats.removed++; i++; }
    else { ops.push({ type: 'added', text: b[j] }); stats.added++; j++; }
  }
  while (i < n) { ops.push({ type: 'removed', text: a[i] }); stats.removed++; i++; }
  while (j < m) { ops.push({ type: 'added', text: b[j] }); stats.added++; j++; }
  return { ops, stats };
}

// Word-level diff of two similar sentences: each word is 'same', 'del' (earlier only) or 'ins' (later only).
function wordDiff(a, b) {
  const x = a.split(' ');
  const y = b.split(' ');
  const n = x.length;
  const m = y.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  const push = (t, text) => {
    const last = out[out.length - 1];
    if (last && last.t === t) last.text += ' ' + text;
    else out.push({ t, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { push('same', x[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { push('del', x[i]); i++; }
    else { push('ins', y[j]); j++; }
  }
  while (i < n) { push('del', x[i]); i++; }
  while (j < m) { push('ins', y[j]); j++; }
  return out;
}

// Share of words the two sentences have in common (0 to 1).
function similarity(a, b) {
  const A = new Set(a.toLowerCase().split(/\s+/).filter(Boolean));
  const B = new Set(b.toLowerCase().split(/\s+/).filter(Boolean));
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return common / Math.max(A.size, B.size, 1);
}

// Groups the raw ops into readable blocks: unchanged runs, and each change with its
// earlier wording (removed) and later wording (added) together.
function groupChanges(ops) {
  const segments = [];
  for (const o of ops) {
    const last = segments[segments.length - 1];
    if (o.type === 'same') {
      if (last && last.type === 'same') last.texts.push(o.text);
      else segments.push({ type: 'same', texts: [o.text] });
    } else {
      if (!last || last.type !== 'change') segments.push({ type: 'change', removed: [], added: [] });
      const change = segments[segments.length - 1];
      (o.type === 'removed' ? change.removed : change.added).push(o.text);
    }
  }
  // A change where each earlier sentence was reworded into a later one is shown inline, word by word.
  for (const seg of segments) {
    if (seg.type !== 'change') continue;
    seg.rewrites = [];
    if (seg.removed.length && seg.removed.length === seg.added.length &&
        seg.removed.every((r, k) => similarity(r, seg.added[k]) >= 0.5)) {
      seg.rewrites = seg.removed.map((r, k) => wordDiff(r, seg.added[k]));
    }
  }
  return segments;
}

module.exports = { splitSentences, diffSentences, groupChanges, wordDiff, similarity };
