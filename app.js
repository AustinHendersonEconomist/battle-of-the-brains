/* Battle of the Brains — University of Otago Economics Department Prep App */

const STORAGE_KEY = 'botb_otago_econ_v1';

const ROUNDS = [
  { id: 'survey-1', num: '1', name: 'Survey Says (Round 1)', desc: 'Top-ranked answers & Family Feud favourites', points: 8, defaultStyle: 'mc' },
  { id: 'anagrammatical', num: '2', name: 'Anagrammatical', desc: 'Unscramble the exact letters', points: 8, defaultStyle: 'type' },
  { id: 'just-one-number', num: '3', name: 'Just One Number', desc: 'Single exact number answers', points: 8, defaultStyle: 'type' },
  { id: 'somethings-missing', num: '4', name: "Something's Missing", desc: 'Spot the missing member of the set', points: 8, defaultStyle: 'mc' },
  { id: 'what-comes-next', num: '5', name: 'What Comes Next (Decades)', desc: 'Decade-by-decade progressions', points: 8, defaultStyle: 'mc' },
  { id: 'black-and-white', num: '6', name: 'Black and White', desc: 'All things Black, White, or both', points: 8, defaultStyle: 'mc' },
  { id: 'the-goat', num: '7', name: 'The Goat', desc: 'Greatest Of All Time (plus sneaky goats!)', points: 8, defaultStyle: 'mc' },
  { id: 'just-one-name', num: '8', name: 'Just One Name', desc: 'Famous mononyms across culture & history', points: 8, defaultStyle: 'type' },
  { id: 'survey-2', num: '9', name: 'Survey Says (Round 2)', desc: 'More top-survey & Kiwi ranked lists', points: 8, defaultStyle: 'mc' },
  { id: 'kiwiana', num: '10', name: 'Kiwiana', desc: 'Aotearoa & Otago cultural icons', points: 8, defaultStyle: 'mc' },
  { id: 'grab-bag', num: '11', name: 'Grab Bag', desc: 'Eclectic pub-quiz wildcard mix', points: 8, defaultStyle: 'mc' },
  { id: 'spelling-bee', num: '12', name: 'Spelling Bee', desc: 'Strict NZ / British Oxford English spelling', points: 8, defaultStyle: 'type' },
  { id: 'cumulative', num: '★', name: 'Cumulative Puzzle', desc: '4 progressive clues: 8 → 6 → 4 → 2 pts', points: 8, defaultStyle: 'type', isCumulative: true },
];

const ROUND_BY_ID = Object.fromEntries(ROUNDS.map((r) => [r.id, r]));

const state = {
  questions: [],
  byId: new Map(),
  byRound: new Map(),
  activeView: 'mock',

  // Persisted stats
  seen: new Set(),
  bookmarks: new Set(),
  stats: {
    answered: 0,
    correct: 0,
    streak: 0,
    bestStreak: 0,
    bestMockScore: 0,
    byRound: {}, // { [roundId]: { answered, correct } }
  },

  // Mock tournament state
  mockSetIndex: 0, // 0..4 or -1 for random
  mockPlan: {}, // { [roundId]: [questions] }
  mockScores: {}, // { [roundId]: { done: bool, earned: number, max: 8 } }
  activeMockRoundId: null,
  mockQIdx: 0,
  mockRoundEarned: 0,
  mockStyle: 'mc',

  // Drill state
  drillRoundId: 'all',
  drillStyle: 'auto',
  drillQueue: [],
  drillCurrent: null,

  // Active card transient state
  cardAnswered: false,
  cumCluesShown: 1, // 1..4
};

// ---------------- Persistence ----------------
function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (Array.isArray(saved.seen)) state.seen = new Set(saved.seen);
    if (Array.isArray(saved.bookmarks)) state.bookmarks = new Set(saved.bookmarks);
    if (saved.stats) {
      state.stats = {
        answered: saved.stats.answered || 0,
        correct: saved.stats.correct || 0,
        streak: saved.stats.streak || 0,
        bestStreak: saved.stats.bestStreak || 0,
        bestMockScore: saved.stats.bestMockScore || 0,
        byRound: saved.stats.byRound || {},
      };
    }
  } catch (e) {
    console.warn('Could not load saved state:', e);
  }
}

function saveProgress() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        seen: Array.from(state.seen),
        bookmarks: Array.from(state.bookmarks),
        stats: state.stats,
      })
    );
  } catch (e) {
    console.warn('Could not save state:', e);
  }
}

// ---------------- Helpers ----------------
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripDiacritics(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeLoose(s) {
  return stripDiacritics(String(s).toLowerCase())
    .replace(/^(the|a|an)\s+/, '')
    .replace(/[^a-z0-9]/g, '');
}

function checkTypedAnswer(userInput, q) {
  const raw = String(userInput || '').trim();
  if (!raw) return false;

  const accepted = [q.answer, ...(Array.isArray(q.acceptAnswers) ? q.acceptAnswers : [])];

  // Strict exact spelling (case-insensitive) for Spelling Bee!
  if (q.roundId === 'spelling-bee') {
    const cleanRaw = raw.toLowerCase().replace(/\s+/g, ' ');
    return accepted.some((a) => String(a).trim().toLowerCase() === cleanRaw);
  }

  // Exact numeric match for Just One Number (ignoring commas/spaces)
  if (q.roundId === 'just-one-number') {
    const numRaw = raw.replace(/[,\s]/g, '');
    return accepted.some((a) => String(a).replace(/[,\s]/g, '') === numRaw);
  }

  // Forgiving normalization for all other rounds (ignores articles, punctuation, macrons, minor spacing)
  const normRaw = normalizeLoose(raw);
  if (!normRaw) return false;
  return accepted.some((a) => {
    const na = normalizeLoose(a);
    return na === normRaw || (na.length >= 6 && normRaw.length >= 6 && levenshtein(na, normRaw) <= 1);
  });
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

function currentMockTotal() {
  return Object.values(state.mockScores).reduce((sum, r) => sum + (r.earned || 0), 0);
}

function updateHeaderStats() {
  const total = currentMockTotal();
  if (total > state.stats.bestMockScore) {
    state.stats.bestMockScore = total;
  }
  document.getElementById('header-mock-score').textContent = `${total} / 104`;
  document.getElementById('header-streak').textContent = String(state.stats.streak);
}

function recordOutcome(q, isCorrect) {
  state.seen.add(q.id);
  state.stats.answered += 1;
  if (!state.stats.byRound[q.roundId]) {
    state.stats.byRound[q.roundId] = { answered: 0, correct: 0 };
  }
  state.stats.byRound[q.roundId].answered += 1;
  if (isCorrect) {
    state.stats.correct += 1;
    state.stats.byRound[q.roundId].correct += 1;
    state.stats.streak += 1;
    if (state.stats.streak > state.stats.bestStreak) {
      state.stats.bestStreak = state.stats.streak;
    }
  } else {
    state.stats.streak = 0;
  }
  updateHeaderStats();
  saveProgress();
}

function toggleBookmark(qid) {
  if (state.bookmarks.has(qid)) state.bookmarks.delete(qid);
  else state.bookmarks.add(qid);
  saveProgress();
  return state.bookmarks.has(qid);
}

// ---------------- Data Loading ----------------
async function loadBank() {
  const res = await fetch('./data/questions.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const list = await res.json();
  state.questions = list;

  ROUNDS.forEach((r) => state.byRound.set(r.id, []));
  for (const q of list) {
    state.byId.set(q.id, q);
    if (!state.byRound.has(q.roundId)) state.byRound.set(q.roundId, []);
    state.byRound.get(q.roundId).push(q);
  }

  document.getElementById('bank-subtitle').textContent =
    `Otago Econ Prep • ${list.length} Qs • 13 Rounds`;

  populateDrillSelect();
  buildMockSet(0);
}

function populateDrillSelect() {
  const sel = document.getElementById('drill-round-select');
  sel.innerHTML =
    `<option value="all">All 13 Rounds Mixed (${state.questions.length})</option>` +
    ROUNDS.map((r) => {
      const cnt = (state.byRound.get(r.id) || []).length;
      return `<option value="${r.id}">${r.num}. ${escapeHtml(r.name)} (${cnt})</option>`;
    }).join('');
}

// ---------------- View Navigation ----------------
function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    const active = btn.dataset.view === viewName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.getElementById('view-mock').classList.toggle('hidden', viewName !== 'mock');
  document.getElementById('view-drill').classList.toggle('hidden', viewName !== 'drill');
  document.getElementById('view-stats').classList.toggle('hidden', viewName !== 'stats');

  if (viewName === 'mock') {
    if (!state.activeMockRoundId) renderScorecard();
  }
  if (viewName === 'drill') {
    if (!state.drillCurrent) {
      rebuildDrillQueue();
      showNextDrillQuestion();
    }
  }
  if (viewName === 'stats') {
    renderStats();
  }
}

// ---------------- MOCK TOURNAMENT ----------------
function buildMockSet(setIdx) {
  state.mockSetIndex = setIdx;
  state.mockPlan = {};
  state.mockScores = {};
  state.activeMockRoundId = null;

  ROUNDS.forEach((r) => {
    const pool = state.byRound.get(r.id) || [];
    if (r.isCumulative) {
      // 1 progressive cumulative puzzle worth up to 8 pts
      if (setIdx >= 0) {
        const idx = setIdx % Math.max(1, pool.length);
        state.mockPlan[r.id] = pool.length ? [pool[idx]] : [];
      } else {
        state.mockPlan[r.id] = pool.length ? [shuffle(pool)[0]] : [];
      }
    } else {
      // 8 questions per round worth 1 pt each = 8 pts
      if (setIdx >= 0) {
        const start = setIdx * 8;
        let slice = pool.slice(start, start + 8);
        if (slice.length < 8) slice = shuffle(pool).slice(0, 8);
        state.mockPlan[r.id] = slice;
      } else {
        const unseen = pool.filter((q) => !state.seen.has(q.id));
        const src = unseen.length >= 8 ? unseen : pool;
        state.mockPlan[r.id] = shuffle(src).slice(0, 8);
      }
    }
    state.mockScores[r.id] = { done: false, earned: 0, max: r.points };
  });

  document.querySelectorAll('#mock-set-chips .chip').forEach((c) => {
    c.classList.toggle('active', Number(c.dataset.set) === setIdx);
  });

  document.getElementById('mock-title').textContent =
    setIdx >= 0 ? `Official Format • Mock #${setIdx + 1}` : 'Official Format • Fresh Shuffled Mock';

  document.getElementById('mock-scorecard-screen').classList.remove('hidden');
  document.getElementById('mock-runner-screen').classList.add('hidden');
  updateHeaderStats();
  renderScorecard();
}

function renderScorecard() {
  const listEl = document.getElementById('scorecard-list');
  const total = currentMockTotal();
  document.getElementById('mock-total-badge').textContent = `${total} / 104 pts`;
  updateHeaderStats();

  listEl.innerHTML = ROUNDS.map((r) => {
    const sc = state.mockScores[r.id] || { done: false, earned: 0, max: 8 };
    const extraCls = [
      r.isCumulative ? 'row-cumulative' : '',
      r.id === 'kiwiana' ? 'row-kiwiana' : '',
      sc.done ? 'row-done' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const ptsCls = sc.done && sc.earned === sc.max ? 'perfect' : sc.done ? 'has-score' : '';

    return `
      <div class="scorecard-row ${extraCls}" data-round-id="${r.id}" role="button" tabindex="0">
        <div class="sc-left">
          <div class="sc-num">${sc.done ? '✓' : r.num}</div>
          <div class="sc-info">
            <div class="sc-name">${escapeHtml(r.name)}</div>
            <div class="sc-desc">${escapeHtml(r.desc)}</div>
          </div>
        </div>
        <div class="sc-right">
          <span class="sc-pts ${ptsCls}">${sc.done ? `${sc.earned} / ${sc.max}` : `${sc.max} pts`}</span>
          <span class="sc-go">${sc.done ? 'Replay' : 'Play →'}</span>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.scorecard-row').forEach((row) => {
    const open = () => startMockRound(row.dataset.roundId);
    row.addEventListener('click', open);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}

function startMockRound(roundId) {
  const round = ROUND_BY_ID[roundId];
  if (!round) return;
  state.activeMockRoundId = roundId;
  state.mockQIdx = 0;
  state.mockRoundEarned = 0;
  state.mockStyle = round.defaultStyle || 'mc';

  document.getElementById('mock-scorecard-screen').classList.add('hidden');
  document.getElementById('mock-runner-screen').classList.remove('hidden');
  document.getElementById('runner-round-title').textContent = `${round.num}. ${round.name}`;

  syncMockStyleButtons();
  renderMockQuestion();
}

function syncMockStyleButtons() {
  document.querySelectorAll('#mock-style-toggle .style-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.style === state.mockStyle);
  });
}

function renderMockQuestion() {
  const round = ROUND_BY_ID[state.activeMockRoundId];
  const qs = state.mockPlan[state.activeMockRoundId] || [];
  const mount = document.getElementById('mock-question-mount');

  if (state.mockQIdx >= qs.length) {
    // Round finished!
    state.mockScores[round.id] = { done: true, earned: state.mockRoundEarned, max: round.points };
    updateHeaderStats();
    saveProgress();

    const nextIdx = ROUNDS.findIndex((r) => r.id === round.id) + 1;
    const nextRound = nextIdx < ROUNDS.length ? ROUNDS[nextIdx] : null;
    document.getElementById('runner-progress').textContent = 'Done';

    mount.innerHTML = `
      <div class="round-complete">
        <h2>${escapeHtml(round.name)} Complete!</h2>
        <p>You scored <strong>${state.mockRoundEarned} / ${round.points}</strong> points. Mock total: <strong>${currentMockTotal()} / 104</strong>.</p>
        <div class="complete-actions">
          <button id="btn-rc-scorecard" class="btn btn-ghost btn-lg">← Scorecard</button>
          ${nextRound ? `<button id="btn-rc-next" class="btn btn-gold btn-lg">Next: ${escapeHtml(nextRound.name)} →</button>` : ''}
        </div>
      </div>
    `;
    document.getElementById('btn-rc-scorecard').addEventListener('click', exitMockRound);
    const nextBtn = document.getElementById('btn-rc-next');
    if (nextBtn) nextBtn.addEventListener('click', () => startMockRound(nextRound.id));
    return;
  }

  const q = qs[state.mockQIdx];
  document.getElementById('runner-progress').textContent = round.isCumulative
    ? 'Cumulative (8 pts)'
    : `Q ${state.mockQIdx + 1} / ${qs.length}`;

  renderQuestionCard({
    mount,
    q,
    style: state.mockStyle,
    onResult: (isCorrect, ptsEarned) => {
      state.mockRoundEarned += ptsEarned;
    },
    onNext: () => {
      state.mockQIdx += 1;
      renderMockQuestion();
    },
    nextLabel: state.mockQIdx + 1 >= qs.length ? 'Finish Round →' : 'Next Question →',
  });
}

function exitMockRound() {
  state.activeMockRoundId = null;
  document.getElementById('mock-runner-screen').classList.add('hidden');
  document.getElementById('mock-scorecard-screen').classList.remove('hidden');
  renderScorecard();
}

// ---------------- ROUND DRILL ----------------
function rebuildDrillQueue() {
  const pool =
    state.drillRoundId === 'all'
      ? state.questions
      : state.byRound.get(state.drillRoundId) || [];
  const unseen = pool.filter((q) => !state.seen.has(q.id));
  const seen = pool.filter((q) => state.seen.has(q.id));
  state.drillQueue = [...shuffle(unseen), ...shuffle(seen)];
  document.getElementById('drill-pool-info').textContent =
    `${pool.length} questions • ${unseen.length} unseen`;
}

function showNextDrillQuestion() {
  if (state.drillQueue.length === 0) rebuildDrillQueue();
  const q = state.drillQueue.shift();
  state.drillCurrent = q || null;
  const mount = document.getElementById('drill-question-mount');
  if (!q) {
    mount.innerHTML = '<div class="q-card"><p>No questions found for this round.</p></div>';
    return;
  }

  const round = ROUND_BY_ID[q.roundId] || { defaultStyle: 'mc' };
  const style = state.drillStyle === 'auto' ? round.defaultStyle : state.drillStyle;

  renderQuestionCard({
    mount,
    q,
    style,
    onResult: () => {
      const pool =
        state.drillRoundId === 'all'
          ? state.questions
          : state.byRound.get(state.drillRoundId) || [];
      const unseen = pool.filter((item) => !state.seen.has(item.id)).length;
      document.getElementById('drill-pool-info').textContent =
        `${pool.length} questions • ${unseen} unseen`;
    },
    onNext: showNextDrillQuestion,
    nextLabel: 'Next Question →',
  });
}

// ---------------- UNIFIED QUESTION CARD RENDERER ----------------
function renderQuestionCard({ mount, q, style, onResult, onNext, nextLabel }) {
  state.cardAnswered = false;
  state.cumCluesShown = 1;

  const isCum = Array.isArray(q.clues) && q.clues.length > 0;
  const isBm = state.bookmarks.has(q.id);
  const roundBadgeClass = q.roundId === 'kiwiana' ? 'badge badge-nz' : 'badge badge-gold';

  const cumPtsFor = (shown) => Math.max(2, 10 - shown * 2); // 1->8, 2->6, 3->4, 4->2

  mount.innerHTML = `
    <div class="q-card">
      <div class="q-card-header">
        <div class="q-badges">
          <span class="${roundBadgeClass}">${escapeHtml(q.roundName)}</span>
          <span class="badge badge-diff ${q.difficulty}">${escapeHtml(q.difficulty)}</span>
        </div>
        <button id="card-bm-btn" class="icon-btn ${isBm ? 'bookmarked' : ''}" title="Bookmark for review" aria-label="Bookmark">${isBm ? '★' : '☆'}</button>
      </div>

      ${q.anagramSource ? `<div class="anagram-pill">${escapeHtml(q.anagramSource)}</div>` : ''}

      ${
        isCum
          ? `
            <div class="cum-controls">
              <span id="cum-pts-badge" class="cum-pts-badge">Worth 8 pts right now</span>
              <button id="btn-cum-next-clue" class="btn btn-ghost btn-sm">Reveal Clue 2 (-2 pts)</button>
            </div>
            <div id="cum-clues-box" class="cum-clues"></div>
          `
          : `<h2 class="q-text">${escapeHtml(q.question)}</h2>`
      }

      <div id="card-interaction"></div>

      <div id="card-feedback" class="q-feedback hidden">
        <div class="feedback-top">
          <div id="card-feedback-msg" class="feedback-msg"></div>
          <button id="card-next-btn" class="btn btn-gold btn-lg">${escapeHtml(nextLabel)}</button>
        </div>
        ${q.note ? `<div class="study-note"><strong>Study note:</strong> ${escapeHtml(q.note)}</div>` : ''}
      </div>
    </div>
  `;

  // Bookmark button
  const bmBtn = mount.querySelector('#card-bm-btn');
  bmBtn.addEventListener('click', () => {
    const on = toggleBookmark(q.id);
    bmBtn.textContent = on ? '★' : '☆';
    bmBtn.classList.toggle('bookmarked', on);
  });

  // Cumulative clue renderer
  function renderCumClues() {
    if (!isCum) return;
    const box = mount.querySelector('#cum-clues-box');
    const ptsNow = cumPtsFor(state.cumCluesShown);
    mount.querySelector('#cum-pts-badge').textContent = `Worth ${ptsNow} pts right now`;
    const btn = mount.querySelector('#btn-cum-next-clue');
    if (state.cumCluesShown >= q.clues.length || state.cardAnswered) {
      btn.classList.add('hidden');
    } else {
      btn.textContent = `Reveal Clue ${state.cumCluesShown + 1} (-2 pts)`;
      btn.classList.remove('hidden');
    }
    box.innerHTML = q.clues
      .slice(0, state.cumCluesShown)
      .map(
        (txt, idx) => `
        <div class="cum-clue-item">
          <div class="cum-clue-label">Clue ${idx + 1} • ${cumPtsFor(idx + 1)} pts</div>
          <div class="cum-clue-body">${escapeHtml(txt)}</div>
        </div>
      `
      )
      .join('');
  }

  if (isCum) {
    renderCumClues();
    mount.querySelector('#btn-cum-next-clue').addEventListener('click', () => {
      if (state.cardAnswered) return;
      if (state.cumCluesShown < q.clues.length) {
        state.cumCluesShown += 1;
        renderCumClues();
      }
    });
  }

  function finishCard(isCorrect, customMsg) {
    if (state.cardAnswered) return;
    state.cardAnswered = true;
    const ptsEarned = isCorrect ? (isCum ? cumPtsFor(state.cumCluesShown) : 1) : 0;
    recordOutcome(q, isCorrect);
    if (onResult) onResult(isCorrect, ptsEarned);

    if (isCum) {
      // Reveal all clues on finish so player sees full puzzle
      state.cumCluesShown = q.clues.length;
      renderCumClues();
    }

    const msgEl = mount.querySelector('#card-feedback-msg');
    msgEl.textContent =
      customMsg || (isCorrect ? `✓ Correct! (+${ptsEarned} pt${ptsEarned === 1 ? '' : 's'})` : `✕ Answer: ${q.answer}`);
    msgEl.className = `feedback-msg ${isCorrect ? 'right' : 'wrong'}`;
    mount.querySelector('#card-feedback').classList.remove('hidden');
  }

  const inter = mount.querySelector('#card-interaction');

  if (style === 'mc') {
    const choices = shuffle(q.choices);
    const letters = ['A', 'B', 'C', 'D'];
    const grid = document.createElement('div');
    grid.className = 'mc-choices';
    choices.forEach((choice, idx) => {
      const btn = document.createElement('button');
      btn.className = 'choice-btn';
      btn.innerHTML = `<span class="choice-key">${letters[idx]}</span><span>${escapeHtml(choice)}</span>`;
      btn.addEventListener('click', () => {
        if (state.cardAnswered) return;
        const isRight = choice === q.answer;
        grid.querySelectorAll('.choice-btn').forEach((b, j) => {
          b.disabled = true;
          if (choices[j] === q.answer) b.classList.add('is-correct');
          else if (j === idx && !isRight) b.classList.add('is-wrong');
          else b.classList.add('is-dimmed');
        });
        finishCard(isRight);
      });
      grid.appendChild(btn);
    });
    inter.appendChild(grid);
  } else if (style === 'type') {
    const placeholder =
      q.roundId === 'spelling-bee'
        ? 'Type exact NZ/UK spelling (spellcheck off)…'
        : q.roundId === 'just-one-number'
        ? 'Enter a single number…'
        : 'Type your answer…';

    inter.innerHTML = `
      <form id="card-type-form" class="type-form" autocomplete="off">
        <input
          id="card-type-input"
          class="type-input"
          type="${q.roundId === 'just-one-number' ? 'text' : 'text'}"
          inputmode="${q.roundId === 'just-one-number' ? 'decimal' : 'text'}"
          placeholder="${placeholder}"
          spellcheck="false"
          autocorrect="off"
          autocapitalize="off"
          autocomplete="off"
        />
        <button type="submit" class="btn btn-gold">Check</button>
      </form>
      <div class="action-grid" id="type-helper-btns">
        <button type="button" id="btn-type-hint-mc" class="btn btn-ghost btn-sm">Switch to 4 Choices</button>
        <button type="button" id="btn-type-giveup" class="btn btn-ghost btn-sm">Show Answer</button>
      </div>
    `;

    const input = inter.querySelector('#card-type-input');
    setTimeout(() => input && input.focus(), 30);

    inter.querySelector('#card-type-form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (state.cardAnswered) return;
      const val = input.value.trim();
      if (!val) return;
      const isRight = checkTypedAnswer(val, q);
      input.disabled = true;
      inter.querySelector('button[type="submit"]').disabled = true;
      inter.querySelector('#type-helper-btns').classList.add('hidden');

      let msg = null;
      if (!isRight && q.roundId === 'just-one-number') {
        const diff = Math.abs(Number(val.replace(/,/g, '')) - Number(String(q.answer).replace(/,/g, '')));
        if (!Number.isNaN(diff)) {
          msg = `✕ Answer: ${q.answer} (off by ${diff.toLocaleString()})`;
        }
      }
      finishCard(isRight, msg);
    });

    inter.querySelector('#btn-type-hint-mc').addEventListener('click', () => {
      renderQuestionCard({ mount, q, style: 'mc', onResult, onNext, nextLabel });
    });

    inter.querySelector('#btn-type-giveup').addEventListener('click', () => {
      input.disabled = true;
      inter.querySelector('#type-helper-btns').classList.add('hidden');
      finishCard(false, `Answer: ${q.answer}`);
    });
  } else {
    // Flashcard / Reveal self-grade
    inter.innerHTML = `
      <div id="flash-box" class="flash-answer-box hidden">
        <div class="flash-answer-label">ANSWER</div>
        <div class="flash-answer-val">${escapeHtml(q.answer)}</div>
      </div>
      <div id="flash-pre" class="action-grid">
        <button id="btn-flash-reveal" class="btn btn-gold btn-lg">Reveal Answer</button>
      </div>
      <div id="flash-post" class="action-grid hidden">
        <button id="btn-flash-wrong" class="btn btn-wrong btn-lg">✕ Missed</button>
        <button id="btn-flash-right" class="btn btn-right btn-lg">✓ Got It!</button>
      </div>
    `;

    inter.querySelector('#btn-flash-reveal').addEventListener('click', () => {
      inter.querySelector('#flash-box').classList.remove('hidden');
      inter.querySelector('#flash-pre').classList.add('hidden');
      inter.querySelector('#flash-post').classList.remove('hidden');
    });

    inter.querySelector('#btn-flash-right').addEventListener('click', () => {
      inter.querySelector('#flash-post').classList.add('hidden');
      finishCard(true);
    });

    inter.querySelector('#btn-flash-wrong').addEventListener('click', () => {
      inter.querySelector('#flash-post').classList.add('hidden');
      finishCard(false);
    });
  }

  mount.querySelector('#card-next-btn').addEventListener('click', onNext);
}

// ---------------- TEAM READINESS / STATS ----------------
function renderStats() {
  const total = state.questions.length || 1;
  document.getElementById('stat-seen').textContent = state.seen.size.toLocaleString();
  document.getElementById('stat-seen-sub').textContent = `of ${total}`;

  const acc =
    state.stats.answered > 0
      ? Math.round((state.stats.correct / state.stats.answered) * 100) + '%'
      : '—';
  document.getElementById('stat-accuracy').textContent = acc;
  document.getElementById('stat-correct-sub').textContent = `${state.stats.correct} / ${state.stats.answered} correct`;
  document.getElementById('stat-best-streak').textContent = String(state.stats.bestStreak);
  document.getElementById('stat-best-mock').textContent = String(state.stats.bestMockScore);

  const list = document.getElementById('round-stats-list');
  list.innerHTML = ROUNDS.map((r) => {
    const s = state.stats.byRound[r.id] || { answered: 0, correct: 0 };
    const pct = s.answered > 0 ? Math.round((s.correct / s.answered) * 100) : 0;
    const label = s.answered > 0 ? `${pct}% (${s.correct}/${s.answered})` : 'Not tried';
    return `
      <div class="cat-stat-row">
        <span>${r.num}. ${escapeHtml(r.name)}</span>
        <div class="cat-bar-track"><div class="cat-bar-fill" style="width:${pct}%"></div></div>
        <span class="cat-stat-pct">${label}</span>
      </div>
    `;
  }).join('');

  const bmList = document.getElementById('bookmarks-list');
  const bmIds = Array.from(state.bookmarks).reverse();
  document.getElementById('bookmark-count').textContent = String(bmIds.length);
  if (bmIds.length === 0) {
    bmList.innerHTML = '<p class="help-text">Tap ☆ on any tricky question to save it for team cramming.</p>';
  } else {
    bmList.innerHTML = bmIds
      .map((id) => {
        const q = state.byId.get(id);
        if (!q) return '';
        return `
          <div class="bookmark-item">
            <div>
              <div class="bookmark-q">${escapeHtml(q.question)}</div>
              <div class="bookmark-a">→ ${escapeHtml(q.answer)}</div>
              ${q.note ? `<div class="bookmark-note">${escapeHtml(q.note)}</div>` : ''}
              <div class="bookmark-meta">${escapeHtml(q.roundName)}</div>
            </div>
            <button class="icon-btn" data-remove-bm="${escapeHtml(id)}" title="Remove">✕</button>
          </div>
        `;
      })
      .join('');

    bmList.querySelectorAll('[data-remove-bm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.bookmarks.delete(btn.dataset.removeBm);
        saveProgress();
        renderStats();
      });
    });
  }
}

// ---------------- Bind Events ----------------
function bindEvents() {
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.querySelectorAll('#mock-set-chips .chip').forEach((chip) => {
    chip.addEventListener('click', () => buildMockSet(Number(chip.dataset.set)));
  });

  document.getElementById('btn-random-mock').addEventListener('click', () => buildMockSet(-1));
  document.getElementById('btn-back-scorecard').addEventListener('click', exitMockRound);

  document.querySelectorAll('#mock-style-toggle .style-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mockStyle = btn.dataset.style;
      syncMockStyleButtons();
      if (state.activeMockRoundId && !state.cardAnswered) {
        renderMockQuestion();
      }
    });
  });

  document.getElementById('drill-round-select').addEventListener('change', (e) => {
    state.drillRoundId = e.target.value;
    rebuildDrillQueue();
    showNextDrillQuestion();
  });

  document.getElementById('drill-style-select').addEventListener('change', (e) => {
    state.drillStyle = e.target.value;
    if (state.drillCurrent && !state.cardAnswered) {
      const round = ROUND_BY_ID[state.drillCurrent.roundId] || { defaultStyle: 'mc' };
      const style = state.drillStyle === 'auto' ? round.defaultStyle : state.drillStyle;
      renderQuestionCard({
        mount: document.getElementById('drill-question-mount'),
        q: state.drillCurrent,
        style,
        onNext: showNextDrillQuestion,
        nextLabel: 'Next Question →',
      });
    }
  });

  document.getElementById('btn-drill-shuffle').addEventListener('click', () => {
    rebuildDrillQueue();
    showNextDrillQuestion();
  });

  document.getElementById('btn-clear-bookmarks').addEventListener('click', () => {
    if (state.bookmarks.size === 0) return;
    if (confirm('Clear all bookmarked questions?')) {
      state.bookmarks.clear();
      saveProgress();
      renderStats();
    }
  });

  document.getElementById('btn-reset-progress').addEventListener('click', () => {
    if (confirm('Reset all practice stats and seen history? (Bookmarks stay saved.)')) {
      state.seen.clear();
      state.stats = { answered: 0, correct: 0, streak: 0, bestStreak: 0, bestMockScore: 0, byRound: {} };
      saveProgress();
      updateHeaderStats();
      renderStats();
      buildMockSet(0);
    }
  });

  // Keyboard shortcuts for MC & Next
  window.addEventListener('keydown', (e) => {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    const mount =
      state.activeView === 'mock' && state.activeMockRoundId
        ? document.getElementById('mock-question-mount')
        : state.activeView === 'drill'
        ? document.getElementById('drill-question-mount')
        : null;
    if (!mount) return;
    if (!state.cardAnswered && ['1', '2', '3', '4'].includes(e.key)) {
      const btn = mount.querySelectorAll('.choice-btn')[Number(e.key) - 1];
      if (btn) btn.click();
    } else if (state.cardAnswered && e.key === 'Enter') {
      const nextBtn = mount.querySelector('#card-next-btn');
      if (nextBtn) nextBtn.click();
    }
  });
}

// ---------------- Boot ----------------
async function init() {
  loadProgress();
  updateHeaderStats();
  bindEvents();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  try {
    await loadBank();
    document.getElementById('loading-view').classList.add('hidden');
    switchView('mock');
  } catch (err) {
    console.error(err);
    document.getElementById('loading-text').textContent =
      'Could not load questions.json. Serve over HTTP (e.g. GitHub Pages or python -m http.server).';
  }
}

init();
