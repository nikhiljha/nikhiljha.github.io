import { CATEGORIES, KANA_LIST, KANA_BY_CHAR, formatFlickHint } from './kana.js';
import {
  loadState,
  saveState,
  createEmptyState,
  recordResult,
  getOverallSummary,
  pickNextKana,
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
  targetKana: document.getElementById('target-kana'),
  upcomingKana: document.getElementById('upcoming-kana'),
  subInfo: document.getElementById('sub-info'),
  kanaInput: document.getElementById('kana-input'),
  hintToggle: document.getElementById('hint-toggle'),
  skipBtn: document.getElementById('skip-btn'),
  // Stats view
  statsDays: document.getElementById('stats-days'),
  kpiGrid: document.getElementById('kpi-grid'),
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
let lastWrongChar = '';
let isComposing = false;
let anchor = '';
let flashTimer = null;

// Rolling session window for live HUD
const sessionWindow = []; // [{ ms, clean }]
const SESSION_WINDOW_SIZE = 20;

// --- Visual Viewport sizing for iOS Safari keyboard ---
function updateViewportHeight() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  document.documentElement.style.setProperty('--vvh', `${Math.round(h)}px`);
  window.scrollTo(0, 0);
}

if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', updateViewportHeight);
  window.visualViewport.addEventListener('scroll', updateViewportHeight);
}
window.addEventListener('resize', updateViewportHeight);
updateViewportHeight();

// --- Pool & Queue ---
function rebuildPool() {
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
    const next = pickNextKana(pool, state, prev, state.settings.focusWeak);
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
  lastWrongChar = '';
  renderPrompt();
}

function resetQueueAndPrompt() {
  rebuildPool();
  queue = [];
  currentTarget = null;
  nextPrompt();
}

// --- Rendering Practice ---
function renderFilters() {
  els.filterStrip.innerHTML = '';

  const weakBtn = document.createElement('button');
  weakBtn.type = 'button';
  weakBtn.className = `chip weak${state.settings.focusWeak ? ' active' : ''}`;
  weakBtn.textContent = '★ Weakest';
  weakBtn.addEventListener('click', () => {
    state.settings.focusWeak = !state.settings.focusWeak;
    saveState(state);
    renderFilters();
    resetQueueAndPrompt();
    els.kanaInput.focus();
  });
  els.filterStrip.appendChild(weakBtn);

  for (const cat of CATEGORIES) {
    const active = state.settings.categories.includes(cat.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip${active ? ' active' : ''}`;
    btn.textContent = `${cat.short} ${cat.label}`;
    btn.addEventListener('click', () => {
      const set = new Set(state.settings.categories);
      if (set.has(cat.id)) {
        if (set.size > 1) set.delete(cat.id);
      } else {
        set.add(cat.id);
      }
      state.settings.categories = Array.from(set);
      saveState(state);
      renderFilters();
      resetQueueAndPrompt();
      els.kanaInput.focus();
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
  // Force reflow so repeat flashes re-trigger animation
  void els.stage.offsetWidth;
  els.stage.classList.add(cls);
  if (cls !== 'pending-mod') {
    flashTimer = setTimeout(() => {
      els.stage.classList.remove('flash-ok', 'flash-miss');
    }, 240);
  }
}

// --- iOS-safe IME input handler ---
function clearInputIfSafe() {
  if (!isComposing && els.kanaInput.value === anchor) {
    els.kanaInput.value = '';
    anchor = '';
  }
}

function handleInput() {
  if (!currentTarget) return;
  const val = els.kanaInput.value;

  if (!val.startsWith(anchor)) {
    if (anchor.startsWith(val)) {
      // User backspaced into already-accepted text; just shrink anchor
      anchor = val;
      return;
    }
    anchor = '';
  }

  const active = val.slice(anchor.length);
  if (!active) {
    els.stage.classList.remove('pending-mod');
    return;
  }

  const chars = Array.from(active);
  const ch = chars[chars.length - 1];

  // Ignore whitespace / newline
  if (/^[\s\u3000]$/.test(ch)) {
    anchor = val;
    clearInputIfSafe();
    return;
  }

  // Exact match
  if (currentTarget.accepts.includes(ch)) {
    const elapsed = performance.now() - promptStartTs;
    const { ms } = recordResult(state, currentTarget.char, elapsed, currentHadMiss);
    sessionWindow.push({ ms, clean: !currentHadMiss });
    if (sessionWindow.length > SESSION_WINDOW_SIZE) sessionWindow.shift();

    els.speedPop.textContent = `${ms}ms`;
    flashStage('flash-ok');
    anchor = val;
    clearInputIfSafe();
    nextPrompt();
    renderHud();
    return;
  }

  // Valid intermediate state while tapping ゛゜小 (e.g. か before が, つ before っ/づ, は/ば before ぱ)
  if (currentTarget.intermediates.includes(ch)) {
    flashStage('pending-mod');
    renderPrompt(
      `<span class="typed-feedback mod">「${ch}」 → tap ゛゜小</span>`
    );
    return;
  }

  // Ignore ASCII letters during desktop Romaji IME composition
  if (/^[a-zA-Z]$/.test(ch)) {
    return;
  }

  // Miss
  if (ch !== lastWrongChar) {
    currentHadMiss = true;
    lastWrongChar = ch;
    state.currentStreak = 0;
    renderHud();
  }
  flashStage('flash-miss');
  const hint = state.settings.showHint !== 'never'
    ? `<span class="hint-pill">${formatFlickHint(currentTarget)}</span>`
    : '';
  renderPrompt(`<span class="typed-feedback miss">「${ch}」</span>${hint}`);
}

els.kanaInput.addEventListener('compositionstart', () => {
  isComposing = true;
});

els.kanaInput.addEventListener('compositionend', () => {
  isComposing = false;
  handleInput();
  clearInputIfSafe();
});

els.kanaInput.addEventListener('input', handleInput);

els.kanaInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!isComposing) {
      els.kanaInput.value = '';
      anchor = '';
    }
  }
});

// Tapping the stage keeps keyboard focused on iPhone
els.stage.addEventListener('click', () => {
  els.kanaInput.focus();
});

els.hintToggle.addEventListener('click', () => {
  state.settings.showHint = state.settings.showHint === 'always' ? 'on-miss' : 'always';
  saveState(state);
  renderHintButton();
  renderPrompt();
  els.kanaInput.focus();
});

els.skipBtn.addEventListener('click', () => {
  els.kanaInput.value = '';
  anchor = '';
  els.speedPop.textContent = '';
  nextPrompt();
  els.kanaInput.focus();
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
  const h = 148;
  const padL = 34;
  const padR = 12;
  const padT = 14;
  const padB = 22;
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
      <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" fill="#9898a3" font-size="10">${maxK}</text>
      <text x="${padL - 6}" y="${padT + plotH + 3}" text-anchor="end" fill="#9898a3" font-size="10">${minK}</text>
      <polygon points="${areaPts}" fill="url(#kpmGrad)"/>
      <polyline points="${accPts}" fill="none" stroke="#34d399" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.75"/>
      <polyline points="${kpmPts}" fill="none" stroke="#ff6b4a" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${xAt(recent.length - 1).toFixed(1)}" cy="${yKpm(last.kpm).toFixed(1)}" r="4" fill="#ff6b4a"/>
      <text x="${padL}" y="${h - 4}" fill="#ff6b4a" font-size="10" font-weight="600">● KPM (${last.kpm})</text>
      <text x="${padL + 95}" y="${h - 4}" fill="#34d399" font-size="10" font-weight="600">--- Accuracy (${last.accuracy}%)</text>
      <text x="${w - padR}" y="${h - 4}" text-anchor="end" fill="#9898a3" font-size="10">${blocks.length} blocks</text>
    </svg>
  `;
}

function renderStatsView() {
  const s = getOverallSummary(state);
  els.statsDays.textContent = s.daysPracticed > 0 ? `${s.daysPracticed}d · ${s.todayHits} today` : 'No data yet';

  let deltaHtml = '';
  if (s.kpmDelta !== null) {
    const sign = s.kpmDelta >= 0 ? '+' : '';
    const cls = s.kpmDelta >= 0 ? 'delta-up' : 'delta-down';
    deltaHtml = `<span class="${cls}">${sign}${s.kpmDelta}</span>`;
  }

  els.kpiGrid.innerHTML = `
    <div class="kpi">
      <div class="kpi-value">${s.avgKpm || '—'}${deltaHtml}</div>
      <div class="kpi-label">Avg KPM (Best ${s.bestKpm || '—'})</div>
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
        hits += entry.hits;
        misses += entry.misses;
        msSum += entry.totalMs;
      }
    }
    const avgMs = hits > 0 ? Math.round(msSum / hits) : 0;
    const acc = hits > 0 ? Math.round(((hits - misses) / hits) * 100) : 0;
    // Speed bar: 2500ms -> 15%, 600ms -> 100%
    const pct = hits > 0 ? Math.max(10, Math.min(100, Math.round(((2600 - avgMs) / 2000) * 100))) : 0;

    const row = document.createElement('div');
    row.className = 'cat-row';
    row.innerHTML = `
      <span>${cat.label}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      <span style="text-align:right;color:var(--text-muted);font-variant-numeric:tabular-nums">
        ${hits > 0 ? `${avgMs}ms · ${acc}%` : '—'}
      </span>
    `;
    els.catBreakdown.appendChild(row);
  }

  // Slowest / Weakest kana
  const practiced = KANA_LIST
    .filter((k) => state.perKana[k.char] && state.perKana[k.char].hits > 0)
    .map((k) => ({
      item: k,
      stats: state.perKana[k.char],
      score: getKanaDifficultyScore(state, k.char),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);

  els.weakList.innerHTML = '';
  if (practiced.length === 0) {
    els.weakList.innerHTML = `<span style="font-size:12px;color:var(--text-muted)">Practice a few kana to surface your slowest keys.</span>`;
  } else {
    for (const p of practiced) {
      const acc = Math.round(((p.stats.hits - p.stats.misses) / p.stats.hits) * 100);
      const pill = document.createElement('div');
      pill.className = 'weak-pill';
      pill.innerHTML = `
        <span class="weak-char">${p.item.char}</span>
        <span>${p.stats.ewmaMs}ms · ${acc}%</span>
      `;
      els.weakList.appendChild(pill);
    }
  }

  // Heatmap (all 82 hiragana, plus punct if enabled)
  const showPunct = state.settings.categories.includes('punct');
  const mapItems = KANA_LIST.filter((k) => showPunct || k.category !== 'punct');
  els.heatmapGrid.innerHTML = '';
  for (const item of mapItems) {
    const entry = state.perKana[item.char];
    const level = getMasteryLevel(entry);
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = `hm-cell hm-${level}`;
    cell.innerHTML = `
      <div class="hm-char">${item.char}</div>
      <div class="hm-ms">${entry ? `${entry.ewmaMs}ms` : '·'}</div>
    `;
    cell.addEventListener('click', () => {
      const acc = entry ? Math.round(((entry.hits - entry.misses) / entry.hits) * 100) : null;
      els.hmDetail.classList.add('visible');
      els.hmDetail.innerHTML = entry
        ? `<strong>${item.char}</strong> (${item.romaji}) — ${formatFlickHint(item)}<br>
           ${entry.hits} typed · ${acc}% accuracy · avg ${entry.ewmaMs}ms · best ${entry.bestMs}ms`
        : `<strong>${item.char}</strong> (${item.romaji}) — ${formatFlickHint(item)}<br>
           Not practiced yet`;
    });
    els.heatmapGrid.appendChild(cell);
  }
}

// --- Navigation & Actions ---
function switchView(viewName) {
  els.navTabs.forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.view === viewName);
  });
  els.viewPractice.classList.toggle('active', viewName === 'practice');
  els.viewStats.classList.toggle('active', viewName === 'stats');
  if (viewName === 'stats') {
    els.kanaInput.blur();
    renderStatsView();
  } else {
    renderHud();
  }
}

els.navTabs.forEach((tab) => {
  tab.addEventListener('click', () => switchView(tab.dataset.view));
});

els.drillWeakBtn.addEventListener('click', () => {
  state.settings.focusWeak = true;
  saveState(state);
  renderFilters();
  resetQueueAndPrompt();
  switchView('practice');
  els.kanaInput.focus();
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
  const keepSettings = { ...state.settings };
  const fresh = createEmptyState();
  fresh.settings = keepSettings;
  Object.assign(state, fresh);
  sessionWindow.length = 0;
  saveState(state);
  renderStatsView();
  renderHud();
});

// --- Service Worker Registration ---
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
      const markReady = () => els.offlinePill.classList.add('visible');
      if (reg.active || navigator.serviceWorker.controller) {
        markReady();
      } else if (reg.installing) {
        reg.installing.addEventListener('statechange', (e) => {
          if (e.target.state === 'activated') markReady();
        });
      }
    }).catch(() => {});
  });
}

// --- Boot ---
renderFilters();
renderHintButton();
resetQueueAndPrompt();
renderHud();
