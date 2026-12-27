import { CATEGORIES, KANA_LIST, PROGRESSIVE_STAGES, formatFlickHint } from './kana.js';
import {
  STORAGE_KEY,
  loadState,
  saveState,
  createEmptyState,
  recordMiss,
  recordResult,
  getMeanMs,
  getOverallSummary,
  pickNextKana,
  pickNextProgressiveKana,
  getStageProgress,
  getUnlockedPool,
  checkAndAdvanceUnlock,
  getMasteryLevel,
  getKanaDifficultyScore,
} from './stats.js';

const state = loadState();

// DOM elements
const els = {
  offlinePill: document.getElementById('offline-pill'),
  navTabs: document.querySelectorAll('.nav-tab'),
  viewPractice: document.getElementById('view-practice'),
  viewStats: document.getElementById('view-stats'),
  filterStrip: document.getElementById('filter-strip'),
  hudKpm: document.getElementById('hud-kpm'),
  hudAcc: document.getElementById('hud-acc'),
  hudStreak: document.getElementById('hud-streak'),
  stage: document.getElementById('stage'),
  catBadge: document.getElementById('cat-badge'),
  speedPop: document.getElementById('speed-pop'),
  unlockStrip: document.getElementById('unlock-strip'),
  unlockLabel: document.getElementById('unlock-label'),
  unlockBarFill: document.getElementById('unlock-bar-fill'),
  unlockCount: document.getElementById('unlock-count'),
  targetKana: document.getElementById('target-kana'),
  upcomingKana: document.getElementById('upcoming-kana'),
  subInfo: document.getElementById('sub-info'),
  kanaInput: document.getElementById('kana-input'),
  kanaInputAlt: document.getElementById('kana-input-alt'),
  hintToggle: document.getElementById('hint-toggle'),
  skipBtn: document.getElementById('skip-btn'),
  // Stats view
  statsDays: document.getElementById('stats-days'),
  kpiGrid: document.getElementById('kpi-grid'),
  progSummary: document.getElementById('prog-summary'),
  stageList: document.getElementById('stage-list'),
  unlockNextBtn: document.getElementById('unlock-next-btn'),
  trendChart: document.getElementById('trend-chart'),
  catBreakdown: document.getElementById('cat-breakdown'),
  weakList: document.getElementById('weak-list'),
  drillWeakBtn: document.getElementById('drill-weak-btn'),
  heatmapGrid: document.getElementById('heatmap-grid'),
  hmDetail: document.getElementById('hm-detail'),
  exportBtn: document.getElementById('export-btn'),
  resetBtn: document.getElementById('reset-btn'),
};

// Runtime practice state
let pool = [];
let queue = [];
let currentTarget = null;
let promptStartTs = performance.now();
let currentHadMiss = false;
let currentMissPersisted = false;
let isComposing = false;
let anchor = '';
let prevVal = '';
let suppressNextCompositionEnd = false;
let activeInputIdx = 0;
let pendingEcho = null; // { text: string, expiresAt: number } | null
const kanaInputs = [els.kanaInput, els.kanaInputAlt];

function getActiveInput() {
  return kanaInputs[activeInputIdx];
}

function focusActiveInput() {
  getActiveInput().focus({ preventScroll: true });
}

function blurActiveInput() {
  getActiveInput().blur();
}
let flashTimer = null;
let activeView = 'practice';
let selectedHeatmapChar = null;
let swActive = false;

// Rolling session window for live HUD
const sessionWindow = []; // [{ ms, clean }]
const SESSION_WINDOW_SIZE = 20;

const KANJI_RE = /[\u4e00-\u9faf\u3400-\u4dbf]/;

// --- Visual Viewport sizing for iOS Safari keyboard ---
function updateViewportHeight() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  document.documentElement.style.setProperty('--vvh', `${Math.round(h)}px`);
  document.documentElement.classList.toggle('kb-open', h < 460);
  window.scrollTo(0, 0);
}

if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', updateViewportHeight);
  window.visualViewport.addEventListener('scroll', updateViewportHeight);
}
window.addEventListener('resize', updateViewportHeight);
updateViewportHeight();

// --- Pause / reset reaction timer when away from Practice ---
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && activeView === 'practice') {
    promptStartTs = performance.now();
  }
});

// --- Multi-tab storage sync ---
window.addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY) return;
  const fresh = loadState();
  Object.assign(state, fresh);
  renderFilters();
  renderHintButton();
  renderHud();
  if (activeView === 'stats') {
    renderStatsView();
  }
});

// --- Pool & Queue ---
function rebuildPool() {
  if (state.settings.mode === 'progressive') {
    pool = getUnlockedPool(state);
    return;
  }
  const activeSet = new Set(state.settings.categories);
  pool = KANA_LIST.filter((k) => activeSet.has(k.category));
  if (pool.length === 0) {
    state.settings.categories = ['basic'];
    pool = KANA_LIST.filter((k) => k.category === 'basic');
    saveState(state);
  }
}

function refillQueue() {
  while (queue.length < 4) {
    const prev = queue.length > 0 ? queue[queue.length - 1].char : (currentTarget ? currentTarget.char : null);
    const next = state.settings.mode === 'progressive'
      ? pickNextProgressiveKana(state, prev, state.settings.focusWeak)
      : pickNextKana(pool, state, prev, state.settings.focusWeak);
    if (!next) break;
    queue.push(next);
  }
}

function nextPrompt() {
  refillQueue();
  currentTarget = queue.shift();
  refillQueue();
  promptStartTs = performance.now();
  currentHadMiss = false;
  currentMissPersisted = false;
  renderPrompt();
}

function clearStageFeedback() {
  clearTimeout(flashTimer);
  els.stage.classList.remove('flash-ok', 'flash-miss', 'pending-mod');
}

function resetInputAndStage() {
  clearStageFeedback();
  clearInputNow({ resetIme: isComposing, swappedText: getActiveInput().value });
  els.speedPop.textContent = '';
}

function resetQueueAndPrompt() {
  resetInputAndStage();
  rebuildPool();
  queue = [];
  currentTarget = null;
  nextPrompt();
}

// --- Rendering Practice ---
let unlockBannerTimer = null;

function renderUnlockStrip(justUnlockedStage = null) {
  if (state.settings.mode !== 'progressive') {
    els.unlockStrip.classList.remove('visible', 'unlocked-flash');
    return;
  }
  els.unlockStrip.classList.add('visible');

  if (justUnlockedStage) {
    clearTimeout(unlockBannerTimer);
    els.unlockStrip.classList.add('unlocked-flash');
    els.unlockLabel.textContent = `Unlocked Lv ${justUnlockedStage.level}: ${justUnlockedStage.label}!`;
    els.unlockBarFill.style.width = '100%';
    els.unlockCount.textContent = `+${justUnlockedStage.items.length} kana`;
    unlockBannerTimer = setTimeout(() => {
      els.unlockStrip.classList.remove('unlocked-flash');
      renderUnlockStrip();
    }, 3200);
    return;
  }

  const lv = state.settings.unlockedStage || 1;
  const stage = PROGRESSIVE_STAGES[lv - 1];
  const prog = getStageProgress(state, lv);
  const nextStage = PROGRESSIVE_STAGES[lv] || null;
  const pct = prog.required > 0 ? Math.min(100, Math.round((prog.mastered / prog.required) * 100)) : 100;

  els.unlockLabel.textContent = `Lv ${lv}/${PROGRESSIVE_STAGES.length} · ${stage.label}`;
  els.unlockBarFill.style.width = `${pct}%`;
  els.unlockCount.textContent = nextStage
    ? `${prog.mastered}/${prog.required} → ${nextStage.short}`
    : `${prog.mastered}/${prog.total} mastered`;
}

function renderFilters() {
  els.filterStrip.innerHTML = '';

  const lv = state.settings.unlockedStage || 1;
  const progBtn = document.createElement('button');
  progBtn.type = 'button';
  progBtn.className = `chip prog${state.settings.mode === 'progressive' ? ' active' : ''}`;
  progBtn.textContent = `Lv ${lv}/${PROGRESSIVE_STAGES.length} Progressive`;
  progBtn.addEventListener('click', () => {
    state.settings.mode = 'progressive';
    saveState(state);
    renderFilters();
    resetQueueAndPrompt();
    renderUnlockStrip();
    focusActiveInput();
  });
  els.filterStrip.appendChild(progBtn);

  const weakBtn = document.createElement('button');
  weakBtn.type = 'button';
  weakBtn.className = `chip weak${state.settings.focusWeak ? ' active' : ''}`;
  weakBtn.textContent = '★ Weakest';
  weakBtn.addEventListener('click', () => {
    state.settings.focusWeak = !state.settings.focusWeak;
    saveState(state);
    renderFilters();
    resetQueueAndPrompt();
    focusActiveInput();
  });
  els.filterStrip.appendChild(weakBtn);

  for (const cat of CATEGORIES) {
    const active = state.settings.mode === 'custom' && state.settings.categories.includes(cat.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip${active ? ' active' : ''}`;
    btn.textContent = `${cat.short} ${cat.label}`;
    btn.addEventListener('click', () => {
      if (state.settings.mode !== 'custom') {
        state.settings.mode = 'custom';
        state.settings.categories = [cat.id];
      } else {
        const set = new Set(state.settings.categories);
        if (set.has(cat.id)) {
          if (set.size > 1) set.delete(cat.id);
        } else {
          set.add(cat.id);
        }
        state.settings.categories = Array.from(set);
      }
      saveState(state);
      renderFilters();
      resetQueueAndPrompt();
      renderUnlockStrip();
      focusActiveInput();
    });
    els.filterStrip.appendChild(btn);
  }
}

function renderHintButton() {
  const always = state.settings.showHint === 'always';
  els.hintToggle.classList.toggle('active', always);
  els.hintToggle.textContent = always ? 'Hint: On' : 'Hint';
}

function renderHud() {
  els.hudStreak.textContent = String(state.currentStreak);
  if (sessionWindow.length === 0) {
    const summary = getOverallSummary(state);
    els.hudKpm.textContent = summary.avgKpm > 0 ? String(summary.avgKpm) : '—';
    els.hudAcc.textContent = summary.total > 0 ? `${summary.accuracy}%` : '—';
    return;
  }
  const avgMs = sessionWindow.reduce((s, r) => s + r.ms, 0) / sessionWindow.length;
  const kpm = Math.round((60000 / Math.max(avgMs, 1)) * 10) / 10;
  const cleanCount = sessionWindow.filter((r) => r.clean).length;
  const acc = Math.round((cleanCount / sessionWindow.length) * 100);
  els.hudKpm.textContent = String(kpm);
  els.hudAcc.textContent = `${acc}%`;
}

function renderPrompt(feedbackHtml = '') {
  if (!currentTarget) return;
  const catObj = CATEGORIES.find((c) => c.id === currentTarget.category);
  els.catBadge.textContent = catObj ? catObj.label : currentTarget.category;

  els.targetKana.textContent = currentTarget.char;
  els.targetKana.classList.toggle('is-small', currentTarget.category === 'small');

  els.upcomingKana.innerHTML = '';
  for (const item of queue.slice(0, 3)) {
    const span = document.createElement('span');
    span.className = 'upcoming-char';
    span.textContent = item.char;
    els.upcomingKana.appendChild(span);
  }

  if (feedbackHtml) {
    els.subInfo.innerHTML = feedbackHtml;
  } else if (state.settings.showHint === 'always') {
    els.subInfo.innerHTML = `<span class="hint-pill">${formatFlickHint(currentTarget)}</span>`;
  } else if (currentTarget.category === 'small') {
    els.subInfo.innerHTML = `<span>small kana</span>`;
  } else {
    els.subInfo.innerHTML = '';
  }
}

function flashStage(cls) {
  clearTimeout(flashTimer);
  els.stage.classList.remove('flash-ok', 'flash-miss', 'pending-mod');
  if (!cls) return;
  void els.stage.offsetWidth;
  els.stage.classList.add(cls);
  if (cls !== 'pending-mod') {
    flashTimer = setTimeout(() => {
      els.stage.classList.remove('flash-ok', 'flash-miss');
    }, 240);
  }
}

// --- iOS-safe IME input handler ---
// On iOS Safari, setting input.value = '' mid-composition leaves UIKit's native
// marked-text buffer intact, causing the next flick to re-send the old prefix.
// Swapping focus to a paired <input> flushes UIKit's IME session while keeping
// the software keyboard open, and we absorb the single ~100ms focus-swap echo.
function swapToFreshInput(swappedText = '') {
  const prev = kanaInputs[activeInputIdx];
  const wasFocused = document.activeElement === prev;
  activeInputIdx = 1 - activeInputIdx;
  const next = kanaInputs[activeInputIdx];

  next.value = '';
  next.classList.remove('is-inactive');
  next.classList.add('is-active');
  next.removeAttribute('aria-hidden');
  next.removeAttribute('tabindex');

  prev.classList.remove('is-active');
  prev.classList.add('is-inactive');
  prev.setAttribute('aria-hidden', 'true');
  prev.setAttribute('tabindex', '-1');

  anchor = '';
  prevVal = '';
  isComposing = false;
  suppressNextCompositionEnd = false;
  pendingEcho = swappedText
    ? { text: swappedText, expiresAt: performance.now() + 260 }
    : null;

  if (wasFocused) {
    next.focus({ preventScroll: true });
  }
  prev.value = '';
}

function clearInputNow({ resetIme = false, swappedText = '' } = {}) {
  const active = getActiveInput();
  if (resetIme && document.activeElement === active) {
    swapToFreshInput(swappedText);
    return;
  }
  if (isComposing) {
    suppressNextCompositionEnd = true;
  }
  active.value = '';
  anchor = '';
  prevVal = '';
  pendingEcho = null;
}

function clearInputIfSafe() {
  if (!isComposing) {
    clearInputNow();
  }
}

function handleInput(e) {
  if (!currentTarget) return;
  const activeInput = getActiveInput();
  const val = activeInput.value;
  const composingNow = isComposing || Boolean(e && e.isComposing);

  if (pendingEcho) {
    if (performance.now() > pendingEcho.expiresAt) {
      pendingEcho = null;
    } else if (val === pendingEcho.text) {
      pendingEcho = null;
      activeInput.value = '';
      anchor = '';
      prevVal = '';
      isComposing = false;
      return;
    } else if (val.startsWith(pendingEcho.text) && val.length > pendingEcho.text.length) {
      anchor = pendingEcho.text;
      prevVal = pendingEcho.text;
      pendingEcho = null;
    } else if (val.length > 0) {
      pendingEcho = null;
    }
  }

  if (val.length > 0) {
    suppressNextCompositionEnd = false;
  }

  // 1. Backspace / deletion: never re-trigger miss flash, clear stale feedback
  if (val.length < prevVal.length && prevVal.startsWith(val)) {
    if (val.length <= anchor.length) {
      anchor = val;
    }
    prevVal = val;
    const rem = val.slice(anchor.length);
    const tail = rem ? Array.from(rem).at(-1) : '';
    if (tail && currentTarget.intermediates.includes(tail)) {
      flashStage('pending-mod');
      renderPrompt(`<span class="typed-feedback mod">「${tail}」 → tap ゛゜小</span>`);
    } else {
      clearStageFeedback();
      renderPrompt();
    }
    return;
  }

  // 2. Extra ゛゜小 tap mutating the already-matched character at the end of anchor in-place
  // (e.g. consecutive ば -> ぱ or か -> が): absorb mutation without double-advancing or missing
  if (
    anchor.length > 0 &&
    val.length === anchor.length &&
    val !== anchor &&
    val.slice(0, -1) === anchor.slice(0, -1)
  ) {
    anchor = val;
    prevVal = val;
    return;
  }

  // 3. Kanji candidate conversion or non-prefix replacement of anchor
  if (!val.startsWith(anchor)) {
    clearStageFeedback();
    renderPrompt();
    clearInputNow({ resetIme: composingNow, swappedText: val });
    return;
  }

  const active = val.slice(anchor.length);
  if (!active) {
    prevVal = val;
    clearStageFeedback();
    renderPrompt();
    return;
  }

  // Find newly added or mutated characters since prevVal within active slice
  const prevActive = prevVal.startsWith(anchor) ? prevVal.slice(anchor.length) : '';
  const chars = Array.from(active);
  const prevChars = Array.from(prevActive);

  let diffIdx = 0;
  while (diffIdx < chars.length && diffIdx < prevChars.length && chars[diffIdx] === prevChars[diffIdx]) {
    diffIdx += 1;
  }

  if (diffIdx >= chars.length) {
    prevVal = val;
    return;
  }

  // Process all newly added/mutated characters in order (handles coalesced multi-char input like "るを")
  const baseAnchor = anchor;
  let consumedUpTo = 0;
  let matchedAny = false;
  let hadWrongKana = false;
  let hasPendingIntermediate = false;
  let hasPendingAscii = false;

  for (let i = diffIdx; i < chars.length; i++) {
    const ch = chars[i];

    // Ignore whitespace / newline
    if (/^[\s\u3000]$/.test(ch)) {
      consumedUpTo = i + 1;
      continue;
    }

    // Ignore kanji candidate conversion characters without logging a false miss
    if (KANJI_RE.test(ch)) {
      consumedUpTo = i + 1;
      clearStageFeedback();
      renderPrompt();
      continue;
    }

    // Exact match
    if (currentTarget.accepts.includes(ch)) {
      const elapsed = performance.now() - promptStartTs;
      const { ms } = recordResult(state, currentTarget.char, elapsed, currentHadMiss, currentMissPersisted);
      sessionWindow.push({ ms, clean: !currentHadMiss });
      if (sessionWindow.length > SESSION_WINDOW_SIZE) sessionWindow.shift();

      const unlocked = checkAndAdvanceUnlock(state);
      if (unlocked) {
        rebuildPool();
        queue = [];
        renderFilters();
        renderUnlockStrip(unlocked);
      } else {
        renderUnlockStrip();
      }

      els.speedPop.textContent = `${ms}ms`;
      flashStage('flash-ok');
      consumedUpTo = i + 1;
      matchedAny = true;
      nextPrompt();
      renderHud();
      continue;
    }

    // Valid intermediate state while tapping ゛゜小 (only when at live composing tail)
    if (currentTarget.intermediates.includes(ch)) {
      if (i === chars.length - 1) {
        hasPendingIntermediate = true;
        flashStage('pending-mod');
        renderPrompt(`<span class="typed-feedback mod">「${ch}」 → tap ゛゜小</span>`);
      }
      continue;
    }

    // Ignore ASCII letters during desktop Romaji IME composition
    if (/^[a-zA-Z]$/.test(ch)) {
      hasPendingAscii = true;
      continue;
    }

    // Wrong kana: persist miss & streak reset immediately (once per prompt)
    hadWrongKana = true;
    if (!currentHadMiss) {
      currentHadMiss = true;
      currentMissPersisted = true;
      recordMiss(state, currentTarget.char);
      renderHud();
    }
    flashStage('flash-miss');
    const hint = state.settings.showHint !== 'never'
      ? `<span class="hint-pill">${formatFlickHint(currentTarget)}</span>`
      : '';
    renderPrompt(`<span class="typed-feedback miss">「${ch}」</span>${hint}`);
  }

  // Clear the input box and flush iOS native IME composition on match or wrong kana
  if (matchedAny && consumedUpTo === chars.length) {
    clearInputNow({ resetIme: composingNow, swappedText: val });
    return;
  }

  if (hadWrongKana && !hasPendingIntermediate && !hasPendingAscii) {
    clearInputNow({ resetIme: composingNow, swappedText: val });
    return;
  }

  if (consumedUpTo > 0) {
    anchor = baseAnchor + chars.slice(0, consumedUpTo).join('');
  }
  prevVal = val;

  // Keep non-composing input clean (and clear committed wrong/kanji chars)
  if (!composingNow && activeInput.value === anchor) {
    clearInputNow();
  }
}

for (const inp of kanaInputs) {
  inp.addEventListener('compositionstart', () => {
    if (inp !== getActiveInput()) return;
    isComposing = true;
    suppressNextCompositionEnd = false;
  });

  inp.addEventListener('compositionend', () => {
    if (inp !== getActiveInput()) {
      if (inp.value) inp.value = '';
      return;
    }
    isComposing = false;
    if (suppressNextCompositionEnd) {
      suppressNextCompositionEnd = false;
      clearInputNow();
      return;
    }
    // Only re-run handleInput if the committed text actually changed since the last input event
    if (inp.value !== prevVal) {
      handleInput();
    }
    // Always clear input once composition commits so wrong chars or kanji never stay stuck
    clearInputNow();
  });

  inp.addEventListener('input', (e) => {
    if (inp !== getActiveInput()) {
      if (inp.value) inp.value = '';
      return;
    }
    handleInput(e);
  });

  inp.addEventListener('keydown', (e) => {
    if (inp !== getActiveInput()) return;
    if (e.key === 'Enter' && !isComposing) {
      e.preventDefault();
      clearInputIfSafe();
    }
  });
}

// Tapping the stage keeps keyboard focused on iPhone
els.stage.addEventListener('click', () => {
  focusActiveInput();
});

els.hintToggle.addEventListener('click', () => {
  state.settings.showHint = state.settings.showHint === 'always' ? 'on-miss' : 'always';
  saveState(state);
  renderHintButton();
  renderPrompt();
  focusActiveInput();
});

els.skipBtn.addEventListener('click', () => {
  resetInputAndStage();
  nextPrompt();
  focusActiveInput();
});

// --- Stats View ---
function renderTrendChart(blocks) {
  if (blocks.length < 2) {
    const remaining = Math.max(0, 20 - state.pendingBlock.hits);
    const msg = blocks.length === 0
      ? `Type ${remaining} more kana to log your first 20-kana speed checkpoint.`
      : `1 checkpoint logged (${blocks[0].kpm} KPM). Type ${remaining} more kana to plot your trend!`;
    els.trendChart.innerHTML = `<div class="chart-empty">${msg}</div>`;
    return;
  }

  const recent = blocks.slice(-40);
  const w = 480;
  const h = 160;
  const padL = 38;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const kpms = recent.map((b) => b.kpm);
  const minK = Math.max(0, Math.floor(Math.min(...kpms) * 0.85));
  const maxK = Math.max(minK + 10, Math.ceil(Math.max(...kpms) * 1.1));

  const xAt = (i) => padL + (i / (recent.length - 1)) * plotW;
  const yKpm = (v) => padT + plotH - ((v - minK) / (maxK - minK)) * plotH;
  const yAcc = (v) => padT + plotH - (v / 100) * plotH;

  const kpmPts = recent.map((b, i) => `${xAt(i).toFixed(1)},${yKpm(b.kpm).toFixed(1)}`).join(' ');
  const accPts = recent.map((b, i) => `${xAt(i).toFixed(1)},${yAcc(b.accuracy).toFixed(1)}`).join(' ');
  const areaPts = `${padL},${padT + plotH} ${kpmPts} ${xAt(recent.length - 1).toFixed(1)},${padT + plotH}`;

  const last = recent[recent.length - 1];
  els.trendChart.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" role="img" aria-label="Speed and accuracy trend">
      <defs>
        <linearGradient id="kpmGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ff6b4a" stop-opacity="0.32"/>
          <stop offset="100%" stop-color="#ff6b4a" stop-opacity="0.0"/>
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="#2b2b31" stroke-dasharray="3 3"/>
      <line x1="${padL}" y1="${padT + plotH / 2}" x2="${w - padR}" y2="${padT + plotH / 2}" stroke="#2b2b31" stroke-dasharray="3 3"/>
      <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#323238"/>
      <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" fill="#a6a6b2" font-size="12">${maxK}</text>
      <text x="${padL - 6}" y="${padT + plotH + 4}" text-anchor="end" fill="#a6a6b2" font-size="12">${minK}</text>
      <polygon points="${areaPts}" fill="url(#kpmGrad)"/>
      <polyline points="${accPts}" fill="none" stroke="#34d399" stroke-width="1.8" stroke-dasharray="4 3" opacity="0.8"/>
      <polyline points="${kpmPts}" fill="none" stroke="#ff6b4a" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${xAt(recent.length - 1).toFixed(1)}" cy="${yKpm(last.kpm).toFixed(1)}" r="4" fill="#ff6b4a"/>
      <text x="${padL}" y="${h - 4}" fill="#ff6b4a" font-size="12" font-weight="600">● KPM (${last.kpm})</text>
      <text x="${padL + 115}" y="${h - 4}" fill="#34d399" font-size="12" font-weight="600">--- Acc (${last.accuracy}%)</text>
      <text x="${w - padR}" y="${h - 4}" text-anchor="end" fill="#a6a6b2" font-size="12">${blocks.length} blocks</text>
    </svg>
  `;
}

function renderHeatmapDetail(item) {
  const entry = state.perKana[item.char];
  els.hmDetail.classList.add('visible');
  if (entry && entry.hits > 0) {
    const meanMs = getMeanMs(entry);
    const acc = Math.max(0, Math.round(((entry.hits - entry.misses) / entry.hits) * 100));
    els.hmDetail.innerHTML =
      `<strong>${item.char}</strong> (${item.romaji}) — ${formatFlickHint(item)}<br>` +
      `${entry.hits} typed · ${acc}% accuracy · avg ${meanMs}ms · best ${entry.bestMs}ms`;
  } else if (entry && entry.misses > 0) {
    els.hmDetail.innerHTML =
      `<strong>${item.char}</strong> (${item.romaji}) — ${formatFlickHint(item)}<br>` +
      `${entry.misses} miss${entry.misses === 1 ? '' : 'es'} · not completed yet`;
  } else {
    els.hmDetail.innerHTML =
      `<strong>${item.char}</strong> (${item.romaji}) — ${formatFlickHint(item)}<br>` +
      `Not practiced yet`;
  }
}

function renderStatsView() {
  const s = getOverallSummary(state);
  els.statsDays.textContent = s.daysPracticed > 0 ? `${s.daysPracticed}d · ${s.todayHits} today` : 'No data yet';

  let deltaHtml = '';
  let kpmSub = `Avg KPM (Best ${s.bestKpm || '—'})`;
  if (s.kpmDelta !== null) {
    const sign = s.kpmDelta >= 0 ? '+' : '';
    const cls = s.kpmDelta >= 0 ? 'delta-up' : 'delta-down';
    deltaHtml = `<span class="${cls}" title="${s.kpmDeltaLabel}">${sign}${s.kpmDelta}</span>`;
    kpmSub = `Avg KPM (${sign}${s.kpmDelta} ${s.kpmDeltaLabel})`;
  }

  els.kpiGrid.innerHTML = `
    <div class="kpi">
      <div class="kpi-value">${s.avgKpm || '—'}${deltaHtml}</div>
      <div class="kpi-label">${kpmSub}</div>
    </div>
    <div class="kpi">
      <div class="kpi-value">${s.total > 0 ? `${s.accuracy}%` : '—'}</div>
      <div class="kpi-label">Accuracy (${s.total} typed)</div>
    </div>
    <div class="kpi">
      <div class="kpi-value">${s.avgMs ? `${s.avgMs}ms` : '—'}</div>
      <div class="kpi-label">Avg Reaction Time</div>
    </div>
    <div class="kpi">
      <div class="kpi-value">${s.bestStreak}</div>
      <div class="kpi-label">Best Streak (Now ${s.currentStreak})</div>
    </div>
  `;

  renderTrendChart(state.blocks);

  // Progressive unlock stages card
  const curLv = state.settings.unlockedStage || 1;
  const unlockedCount = getUnlockedPool(state).length;
  els.progSummary.textContent = `Lv ${curLv}/${PROGRESSIVE_STAGES.length} · ${unlockedCount}/82 kana`;
  els.stageList.innerHTML = '';
  for (const stg of PROGRESSIVE_STAGES) {
    const p = getStageProgress(state, stg.level);
    const isUnlocked = stg.level <= curLv;
    const isCurrent = stg.level === curLv;
    const isDone = stg.level < curLv || p.complete;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `stage-item${isCurrent ? ' current' : ''}${isDone ? ' done' : ''}${!isUnlocked ? ' locked' : ''}`;
    const badge = isDone
      ? `✓ ${p.mastered}/${p.total}`
      : isCurrent
        ? `${p.mastered}/${p.required} to unlock next`
        : 'Locked';
    btn.innerHTML = `
      <div class="stage-item-top">
        <span>Lv ${stg.level} · ${stg.label}</span>
        <span class="stage-item-badge">${badge}</span>
      </div>
      <div class="stage-item-kana">${stg.items.map((k) => k.char).join(' ')}</div>
    `;
    btn.addEventListener('click', () => {
      state.settings.mode = 'progressive';
      state.settings.unlockedStage = stg.level;
      saveState(state);
      renderFilters();
      resetQueueAndPrompt();
      renderUnlockStrip();
      renderStatsView();
    });
    els.stageList.appendChild(btn);
  }
  if (curLv >= PROGRESSIVE_STAGES.length) {
    els.unlockNextBtn.style.display = 'none';
  } else {
    els.unlockNextBtn.style.display = '';
    const nextStg = PROGRESSIVE_STAGES[curLv];
    els.unlockNextBtn.textContent = `Unlock Lv ${nextStg.level}: ${nextStg.label}`;
  }

  // Category breakdown
  els.catBreakdown.innerHTML = '';
  for (const cat of CATEGORIES) {
    const items = KANA_LIST.filter((k) => k.category === cat.id);
    let hits = 0;
    let misses = 0;
    let msSum = 0;
    for (const item of items) {
      const entry = state.perKana[item.char];
      if (entry) {
        hits += entry.hits || 0;
        misses += entry.misses || 0;
        msSum += entry.totalMs || 0;
      }
    }
    const avgMs = hits > 0 ? Math.round(msSum / hits) : 0;
    const acc = hits > 0 ? Math.max(0, Math.round(((hits - misses) / hits) * 100)) : 0;
    const pct = hits > 0 ? Math.max(10, Math.min(100, Math.round(((2600 - avgMs) / 2000) * 100))) : 0;

    const row = document.createElement('div');
    row.className = 'cat-row';
    row.innerHTML = `
      <span>${cat.label}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      <span class="cat-val">${hits > 0 ? `${avgMs}ms · ${acc}%` : '—'}</span>
    `;
    els.catBreakdown.appendChild(row);
  }

  // Slowest / Weakest kana — aligned with currently active pool (progressive unlocked or custom categories)
  const activePoolChars = new Set(pool.map((k) => k.char));
  const practiced = KANA_LIST
    .filter((k) => activePoolChars.has(k.char) && state.perKana[k.char] && (state.perKana[k.char].hits > 0 || state.perKana[k.char].misses > 0))
    .map((k) => ({
      item: k,
      stats: state.perKana[k.char],
      score: getKanaDifficultyScore(state, k.char),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);

  els.weakList.innerHTML = '';
  if (practiced.length === 0) {
    els.weakList.innerHTML = `<span style="font-size:12px;color:var(--text-muted)">Practice a few kana in your enabled groups to surface your slowest keys.</span>`;
  } else {
    for (const p of practiced) {
      const meanMs = getMeanMs(p.stats);
      const acc = p.stats.hits > 0
        ? Math.max(0, Math.round(((p.stats.hits - p.stats.misses) / p.stats.hits) * 100))
        : 0;
      const pill = document.createElement('div');
      pill.className = 'weak-pill';
      pill.innerHTML = `
        <span class="weak-char">${p.item.char}</span>
        <span>${meanMs ? `${meanMs}ms` : 'missed'} · ${acc}%</span>
      `;
      els.weakList.appendChild(pill);
    }
  }

  // Heatmap (all 82 hiragana, plus punct if enabled in custom mode)
  const showPunct = state.settings.mode === 'custom' && state.settings.categories.includes('punct');
  const mapItems = KANA_LIST.filter((k) => showPunct || k.category !== 'punct');
  els.heatmapGrid.innerHTML = '';
  for (const item of mapItems) {
    const entry = state.perKana[item.char];
    const level = getMasteryLevel(entry);
    const meanMs = getMeanMs(entry);
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = `hm-cell hm-${level}${selectedHeatmapChar === item.char ? ' selected' : ''}`;
    cell.innerHTML = `
      <div class="hm-char">${item.char}</div>
      <div class="hm-ms">${meanMs ? `${meanMs}ms` : (entry && entry.misses ? 'miss' : '·')}</div>
    `;
    cell.addEventListener('click', () => {
      selectedHeatmapChar = item.char;
      els.heatmapGrid.querySelectorAll('.hm-cell.selected').forEach((el) => el.classList.remove('selected'));
      cell.classList.add('selected');
      renderHeatmapDetail(item);
    });
    els.heatmapGrid.appendChild(cell);
  }
}

// --- Navigation & Actions ---
function switchView(viewName) {
  activeView = viewName;
  els.navTabs.forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.view === viewName);
  });
  els.viewPractice.classList.toggle('active', viewName === 'practice');
  els.viewStats.classList.toggle('active', viewName === 'stats');
  if (viewName === 'stats') {
    blurActiveInput();
    renderStatsView();
  } else {
    // Reset reaction timer so time spent viewing Stats never inflates reaction time
    promptStartTs = performance.now();
    renderHud();
  }
}

els.navTabs.forEach((tab) => {
  tab.addEventListener('click', () => switchView(tab.dataset.view));
});

els.unlockNextBtn.addEventListener('click', () => {
  const lv = state.settings.unlockedStage || 1;
  if (lv < PROGRESSIVE_STAGES.length) {
    state.settings.mode = 'progressive';
    state.settings.unlockedStage = lv + 1;
    saveState(state);
    renderFilters();
    resetQueueAndPrompt();
    renderUnlockStrip();
    renderStatsView();
  }
});

els.drillWeakBtn.addEventListener('click', () => {
  state.settings.focusWeak = true;
  saveState(state);
  renderFilters();
  resetQueueAndPrompt();
  switchView('practice');
  focusActiveInput();
});

els.exportBtn.addEventListener('click', async () => {
  const json = JSON.stringify(state, null, 2);
  try {
    await navigator.clipboard.writeText(json);
    els.exportBtn.textContent = 'Copied!';
    setTimeout(() => { els.exportBtn.textContent = 'Copy Stats JSON'; }, 1500);
  } catch {
    prompt('Copy your stats JSON:', json);
  }
});

els.resetBtn.addEventListener('click', () => {
  if (!confirm('Reset all Flick Kana stats and history?')) return;
  const keepSettings = { ...state.settings, unlockedStage: 1 };
  const fresh = createEmptyState();
  fresh.settings = keepSettings;
  Object.assign(state, fresh);
  sessionWindow.length = 0;
  selectedHeatmapChar = null;
  els.hmDetail.classList.remove('visible');
  els.hmDetail.innerHTML = '';
  saveState(state);
  renderFilters();
  resetQueueAndPrompt();
  renderUnlockStrip();
  renderStatsView();
  renderHud();
});

// --- Online/Offline status pill & Service Worker Registration ---
function updateOfflinePill() {
  if (!swActive && navigator.onLine) {
    els.offlinePill.classList.remove('visible', 'is-offline');
    return;
  }
  els.offlinePill.classList.add('visible');
  if (!navigator.onLine) {
    els.offlinePill.classList.add('is-offline');
    els.offlinePill.textContent = '● Offline';
  } else {
    els.offlinePill.classList.remove('is-offline');
    els.offlinePill.textContent = '● Offline ready';
  }
}

window.addEventListener('online', updateOfflinePill);
window.addEventListener('offline', updateOfflinePill);

if ('serviceWorker' in navigator) {
  let hadController = Boolean(navigator.serviceWorker.controller);
  let reloadedForSw = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloadedForSw) {
      reloadedForSw = true;
      window.location.reload();
    }
    hadController = true;
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
      const markReady = () => {
        swActive = true;
        updateOfflinePill();
      };
      if (reg.active || navigator.serviceWorker.controller) {
        markReady();
      }
      if (reg.waiting) {
        markReady();
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      if (reg.installing) {
        reg.installing.addEventListener('statechange', (e) => {
          if (e.target.state === 'activated') markReady();
        });
      }
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            nw.postMessage({ type: 'SKIP_WAITING' });
          } else if (nw.state === 'activated') {
            markReady();
          }
        });
      });
    }).catch(() => {});
  });
}

// --- Boot ---
renderFilters();
renderHintButton();
resetQueueAndPrompt();
renderUnlockStrip();
renderHud();
updateOfflinePill();
