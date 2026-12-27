// Local offline stats engine (localStorage) for Flick Kana PWA.
import { PROGRESSIVE_STAGES } from './kana.js';

export const STORAGE_KEY = 'flick_kana_stats_v1';
const BLOCK_SIZE = 20;
const MAX_BLOCKS = 500;
const MAX_REACTION_MS = 8000; // Clamp pauses (e.g., setting phone down)
const MIN_REACTION_MS = 80;

export const DEFAULT_SETTINGS = {
  mode: 'progressive', // 'progressive' | 'custom'
  unlockedStage: 1,    // 1..PROGRESSIVE_STAGES.length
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
    const merged = {
      ...base,
      ...parsed,
      perKana: parsed.perKana || {},
      blocks: Array.isArray(parsed.blocks) ? parsed.blocks : [],
      daily: parsed.daily || {},
      pendingBlock: parsed.pendingBlock || { hits: 0, misses: 0, totalMs: 0 },
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
    };
    // Upgrade existing v1-v3 users smoothly: compute unlockedStage from existing mastery if unset
    if (!parsed.settings || typeof parsed.settings.unlockedStage !== 'number') {
      let lv = 1;
      while (lv < PROGRESSIVE_STAGES.length && getStageProgress(merged, lv).complete) {
        lv += 1;
      }
      merged.settings.unlockedStage = lv;
    } else {
      merged.settings.unlockedStage = Math.max(
        1,
        Math.min(PROGRESSIVE_STAGES.length, Math.floor(merged.settings.unlockedStage))
      );
    }
    return merged;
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

export function getMeanMs(entry) {
  if (!entry || !entry.hits) return 0;
  return Math.round(entry.totalMs / entry.hits);
}

// Persist a miss and streak reset immediately so reload or Skip never loses it.
export function recordMiss(state, char) {
  const now = Date.now();
  const day = todayKey();

  state.totalMisses += 1;
  state.currentStreak = 0;

  const entry = state.perKana[char] || {
    hits: 0,
    misses: 0,
    totalMs: 0,
    ewmaMs: 0,
    bestMs: 0,
    lastSeen: now,
  };
  entry.misses += 1;
  entry.lastSeen = now;
  state.perKana[char] = entry;

  const d = state.daily[day] || { hits: 0, misses: 0, totalMs: 0 };
  d.misses += 1;
  state.daily[day] = d;

  state.pendingBlock.misses += 1;
  saveState(state);
}

export function recordResult(state, char, elapsedMs, hadMiss, missAlreadyRecorded = false) {
  const ms = clampMs(elapsedMs);
  const now = Date.now();
  const day = todayKey();

  state.totalCorrect += 1;
  if (hadMiss) {
    if (!missAlreadyRecorded) state.totalMisses += 1;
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
  if (hadMiss && !missAlreadyRecorded) entry.misses += 1;
  entry.totalMs += ms;
  entry.ewmaMs = entry.hits === 1 || !entry.ewmaMs ? ms : Math.round(entry.ewmaMs * 0.7 + ms * 0.3);
  if (!entry.bestMs || ms < entry.bestMs) entry.bestMs = ms;
  entry.lastSeen = now;
  state.perKana[char] = entry;

  // Daily rollup
  const d = state.daily[day] || { hits: 0, misses: 0, totalMs: 0 };
  d.hits += 1;
  if (hadMiss && !missAlreadyRecorded) d.misses += 1;
  d.totalMs += ms;
  state.daily[day] = d;

  // 20-kana progress blocks
  const pb = state.pendingBlock;
  pb.hits += 1;
  if (hadMiss && !missAlreadyRecorded) pb.misses += 1;
  pb.totalMs += ms;

  let completedBlock = null;
  if (pb.hits >= BLOCK_SIZE) {
    const avgMs = Math.round(pb.totalMs / pb.hits);
    const kpm = Math.round((60000 / Math.max(avgMs, 1)) * 10) / 10;
    const accuracy = Math.max(0, Math.min(100, Math.round(((pb.hits - pb.misses) / pb.hits) * 100)));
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
  const attempts = total + Math.max(0, state.totalMisses - total);
  const denom = Math.max(total, attempts);
  const clean = Math.max(0, total - state.totalMisses);
  const accuracy = denom > 0 ? Math.max(0, Math.min(100, Math.round((clean / denom) * 100))) : 0;

  let totalMs = 0;
  let totalHits = 0;
  for (const k of Object.values(state.perKana)) {
    totalMs += k.totalMs || 0;
    totalHits += k.hits || 0;
  }
  const avgMs = totalHits > 0 ? Math.round(totalMs / totalHits) : 0;
  const avgKpm = avgMs > 0 ? Math.round((60000 / avgMs) * 10) / 10 : 0;

  // Compare latest block against immediately preceding block (or last 2 vs prior 2 when >= 4)
  let kpmDelta = null;
  let kpmDeltaLabel = '';
  const n = state.blocks.length;
  if (n >= 2) {
    const win = n >= 4 ? 2 : 1;
    const recentSlice = state.blocks.slice(-win);
    const prevSlice = state.blocks.slice(-win * 2, -win);
    const avgRecent = recentSlice.reduce((s, b) => s + b.kpm, 0) / recentSlice.length;
    const avgPrev = prevSlice.reduce((s, b) => s + b.kpm, 0) / prevSlice.length;
    kpmDelta = Math.round((avgRecent - avgPrev) * 10) / 10;
    kpmDeltaLabel = win === 1 ? 'vs prev block' : 'vs prior 2 blocks';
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
    kpmDeltaLabel,
    todayHits: today.hits,
    daysPracticed,
  };
}

export function getKanaDifficultyScore(state, char) {
  const s = state.perKana[char];
  if (!s || (s.hits === 0 && s.misses === 0)) return 1.0;
  const totalAttempts = s.hits + s.misses;
  const missRate = totalAttempts > 0 ? s.misses / totalAttempts : 0;
  const meanMs = s.hits > 0 ? getMeanMs(s) : 2600;
  const slowFactor = Math.min(5, meanMs / 750);
  return 2.0 + slowFactor * 3.0 + missRate * 14.0;
}

function weightedPick(items, weights) {
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  if (totalWeight <= 0) return items[Math.floor(Math.random() * items.length)];
  let r = Math.random() * totalWeight;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

export function pickNextKana(pool, state, lastChar, focusWeak) {
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  const candidates = pool.filter((item) => item.char !== lastChar);
  if (!focusWeak) {
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  // Strongly prioritize practiced slow/low-accuracy kana (top 12 weakest get ~85% of picks)
  const practiced = candidates
    .filter((item) => {
      const e = state.perKana[item.char];
      return e && (e.hits > 0 || e.misses > 0);
    })
    .map((item) => ({ item, score: getKanaDifficultyScore(state, item.char) }))
    .sort((a, b) => b.score - a.score);

  if (practiced.length >= 3 && Math.random() < 0.85) {
    const topWeak = practiced.slice(0, Math.min(12, practiced.length));
    return weightedPick(
      topWeak.map((p) => p.item),
      topWeak.map((p) => p.score * p.score)
    );
  }

  const weights = candidates.map((item) => getKanaDifficultyScore(state, item.char));
  return weightedPick(candidates, weights);
}

export function getMasteryLevel(entry) {
  if (!entry || entry.hits === 0) {
    if (entry && entry.misses > 0) return 'slow';
    return 'unseen';
  }
  const meanMs = getMeanMs(entry);
  const acc = Math.max(0, (entry.hits - entry.misses) / entry.hits);
  if (meanMs <= 950 && acc >= 0.9 && entry.hits >= 3) return 'fast';
  if (meanMs <= 1600 && acc >= 0.78) return 'good';
  if (meanMs <= 2400 && acc >= 0.6) return 'learning';
  return 'slow';
}

// --- Progressive Unlock Helpers ---
export function isKanaUnlockMastered(entry) {
  if (!entry || entry.hits < 3) return false;
  const meanMs = getMeanMs(entry);
  const acc = (entry.hits - entry.misses) / entry.hits;
  return meanMs <= 1800 && acc >= 0.8;
}

export function getStageProgress(state, level) {
  const stage = PROGRESSIVE_STAGES[level - 1];
  if (!stage) return { mastered: 0, required: 0, total: 0, complete: false };
  const total = stage.items.length;
  const required = Math.ceil(total * 0.8);
  let mastered = 0;
  for (const item of stage.items) {
    if (isKanaUnlockMastered(state.perKana[item.char])) mastered += 1;
  }
  return { mastered, required, total, complete: mastered >= required };
}

export function getUnlockedPool(state) {
  const lv = Math.max(1, Math.min(PROGRESSIVE_STAGES.length, state.settings.unlockedStage || 1));
  const out = [];
  for (let i = 0; i < lv; i++) {
    out.push(...PROGRESSIVE_STAGES[i].items);
  }
  return out;
}

export function checkAndAdvanceUnlock(state) {
  if (state.settings.mode !== 'progressive') return null;
  const lv = state.settings.unlockedStage || 1;
  if (lv >= PROGRESSIVE_STAGES.length) return null;
  const prog = getStageProgress(state, lv);
  if (prog.complete) {
    state.settings.unlockedStage = lv + 1;
    saveState(state);
    return PROGRESSIVE_STAGES[lv]; // newly unlocked stage (0-indexed = lv)
  }
  return null;
}

export function pickNextProgressiveKana(state, lastChar, focusWeak) {
  const lv = Math.max(1, Math.min(PROGRESSIVE_STAGES.length, state.settings.unlockedStage || 1));
  const unlockedPool = getUnlockedPool(state);
  if (focusWeak) {
    return pickNextKana(unlockedPool, state, lastChar, true);
  }

  const frontier = PROGRESSIVE_STAGES[lv - 1].items.filter((i) => i.char !== lastChar);
  const earlier = lv > 1
    ? unlockedPool.slice(0, unlockedPool.length - PROGRESSIVE_STAGES[lv - 1].items.length).filter((i) => i.char !== lastChar)
    : [];

  // 65% frontier (weighted 3x toward unmastered kana), 35% earlier review (weighted by difficulty)
  const useFrontier = earlier.length === 0 || (frontier.length > 0 && Math.random() < 0.65);
  if (useFrontier) {
    const weights = frontier.map((item) => {
      const e = state.perKana[item.char];
      if (!e || e.hits === 0) return 4.5;
      if (!isKanaUnlockMastered(e)) return 3.2;
      return 1.0;
    });
    return weightedPick(frontier, weights);
  }
  const weights = earlier.map((item) => getKanaDifficultyScore(state, item.char));
  return weightedPick(earlier, weights);
}
