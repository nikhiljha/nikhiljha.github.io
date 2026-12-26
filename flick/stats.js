// Local offline stats engine (localStorage) for Flick Kana PWA.

const STORAGE_KEY = 'flick_kana_stats_v1';
const BLOCK_SIZE = 20;
const MAX_BLOCKS = 500;
const MAX_REACTION_MS = 8000; // Clamp pauses (e.g., setting phone down)
const MIN_REACTION_MS = 80;

export const DEFAULT_SETTINGS = {
  categories: ['basic', 'dakuten', 'handakuten', 'small'],
  focusWeak: false,
  showHint: 'on-miss', // 'never' | 'on-miss' | 'always'
  showRomaji: false,
};

function todayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createEmptyState() {
  return {
    version: 1,
    totalCorrect: 0,
    totalMisses: 0,
    currentStreak: 0,
    bestStreak: 0,
    bestKpm: 0,
    perKana: {},
    blocks: [], // [{ ts, kpm, avgMs, accuracy }]
    daily: {},  // { 'YYYY-MM-DD': { hits, misses, totalMs } }
    pendingBlock: { hits: 0, misses: 0, totalMs: 0 },
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw);
    const base = createEmptyState();
    return {
      ...base,
      ...parsed,
      perKana: parsed.perKana || {},
      blocks: Array.isArray(parsed.blocks) ? parsed.blocks : [],
      daily: parsed.daily || {},
      pendingBlock: parsed.pendingBlock || { hits: 0, misses: 0, totalMs: 0 },
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
    };
  } catch {
    return createEmptyState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage quota or private mode; keep running in memory
  }
}

export function clampMs(ms) {
  if (!Number.isFinite(ms) || ms < MIN_REACTION_MS) return MIN_REACTION_MS;
  if (ms > MAX_REACTION_MS) return MAX_REACTION_MS;
  return Math.round(ms);
}

export function recordResult(state, char, elapsedMs, hadMiss) {
  const ms = clampMs(elapsedMs);
  const now = Date.now();
  const day = todayKey();

  state.totalCorrect += 1;
  if (hadMiss) {
    state.totalMisses += 1;
    state.currentStreak = 0;
  } else {
    state.currentStreak += 1;
    if (state.currentStreak > state.bestStreak) {
      state.bestStreak = state.currentStreak;
    }
  }

  // Per-kana stats
  const entry = state.perKana[char] || {
    hits: 0,
    misses: 0,
    totalMs: 0,
    ewmaMs: ms,
    bestMs: ms,
    lastSeen: now,
  };
  entry.hits += 1;
  if (hadMiss) entry.misses += 1;
  entry.totalMs += ms;
  entry.ewmaMs = entry.hits === 1 ? ms : Math.round(entry.ewmaMs * 0.7 + ms * 0.3);
  if (ms < entry.bestMs) entry.bestMs = ms;
  entry.lastSeen = now;
  state.perKana[char] = entry;

  // Daily rollup
  const d = state.daily[day] || { hits: 0, misses: 0, totalMs: 0 };
  d.hits += 1;
  if (hadMiss) d.misses += 1;
  d.totalMs += ms;
  state.daily[day] = d;

  // 20-kana progress blocks
  const pb = state.pendingBlock;
  pb.hits += 1;
  if (hadMiss) pb.misses += 1;
  pb.totalMs += ms;

  let completedBlock = null;
  if (pb.hits >= BLOCK_SIZE) {
    const avgMs = Math.round(pb.totalMs / pb.hits);
    const kpm = Math.round((60000 / Math.max(avgMs, 1)) * 10) / 10;
    const accuracy = Math.round(((pb.hits - pb.misses) / pb.hits) * 100);
    completedBlock = { ts: now, kpm, avgMs, accuracy };
    state.blocks.push(completedBlock);
    if (state.blocks.length > MAX_BLOCKS) {
      state.blocks = state.blocks.slice(-MAX_BLOCKS);
    }
    if (kpm > state.bestKpm) {
      state.bestKpm = kpm;
    }
    state.pendingBlock = { hits: 0, misses: 0, totalMs: 0 };
  }

  saveState(state);
  return { ms, completedBlock };
}

export function getOverallSummary(state) {
  const total = state.totalCorrect;
  const clean = Math.max(0, total - state.totalMisses);
  const accuracy = total > 0 ? Math.round((clean / total) * 100) : 0;

  let totalMs = 0;
  let totalHits = 0;
  for (const k of Object.values(state.perKana)) {
    totalMs += k.totalMs;
    totalHits += k.hits;
  }
  const avgMs = totalHits > 0 ? Math.round(totalMs / totalHits) : 0;
  const avgKpm = avgMs > 0 ? Math.round((60000 / avgMs) * 10) / 10 : 0;

  // Recent trend: compare last 3 blocks vs previous 3 blocks (or first vs latest)
  let kpmDelta = null;
  if (state.blocks.length >= 2) {
    const n = state.blocks.length;
    const recentSlice = state.blocks.slice(-Math.min(3, Math.floor(n / 2)));
    const earlySlice = state.blocks.slice(0, Math.min(3, Math.floor(n / 2)));
    const avgRecent = recentSlice.reduce((s, b) => s + b.kpm, 0) / recentSlice.length;
    const avgEarly = earlySlice.reduce((s, b) => s + b.kpm, 0) / earlySlice.length;
    kpmDelta = Math.round((avgRecent - avgEarly) * 10) / 10;
  }

  const today = state.daily[todayKey()] || { hits: 0, misses: 0, totalMs: 0 };
  const daysPracticed = Object.keys(state.daily).length;

  return {
    total,
    accuracy,
    avgMs,
    avgKpm,
    bestKpm: state.bestKpm,
    currentStreak: state.currentStreak,
    bestStreak: state.bestStreak,
    kpmDelta,
    todayHits: today.hits,
    daysPracticed,
  };
}

export function getKanaDifficultyScore(state, char) {
  const s = state.perKana[char];
  if (!s || s.hits === 0) return 3.2; // Unseen kana get prioritized slightly in weak mode
  const missRate = s.misses / s.hits;
  const slowFactor = Math.min(4, s.ewmaMs / 1200);
  return 0.5 + slowFactor * 1.4 + missRate * 4.5;
}

export function pickNextKana(pool, state, lastChar, focusWeak) {
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  const candidates = pool.filter((item) => item.char !== lastChar);
  if (!focusWeak) {
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  const weights = candidates.map((item) => getKanaDifficultyScore(state, item.char));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * totalWeight;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

export function getMasteryLevel(entry) {
  if (!entry || entry.hits === 0) return 'unseen';
  const acc = (entry.hits - entry.misses) / entry.hits;
  if (entry.ewmaMs <= 950 && acc >= 0.9 && entry.hits >= 3) return 'fast';
  if (entry.ewmaMs <= 1600 && acc >= 0.78) return 'good';
  if (entry.ewmaMs <= 2400 && acc >= 0.6) return 'learning';
  return 'slow';
}
