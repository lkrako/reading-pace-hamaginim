// Personalized "Words for Practice" studio – accurate, zero-jargon games built strictly on the student's words
// and authentic sentences from the reading texts:
// 1. Word Builder         2. Missing Vowel/Letter   3. Spot the Impostor
// 4. Rapid Flash          5. Word Hunter            6. Memory Match
// 7. Vocalized -> Plain   8. Rapid Fluency Grid     9. Story Sentences     10. Real-Text Sentence Pyramid

import {
  analyzeWord, extractMarkedWords, extractSentences, buildTextPyramid, rankForPoints, hasNikud, stripNikud,
  buildWordPuzzles, generateLookalikes, buildFluencyGrid,
  buildMissingClusterPuzzles, buildImpostorPuzzles, buildMemoryDeck,
  buildWordHunterBoard, buildUnvocalizedMatching, buildRealSentenceExercises,
  shuffle, cleanHebrewWord,
} from '/hebrew-words.js';

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

function mount(el, ...children) {
  el.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
}

const SVGNS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, v);
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

const GAME_ICON_PATHS = {
  builder: [() => svgEl('path', { d: 'M14 4a2 2 0 1 1 0 4h4v4a2 2 0 1 1 0 4v4H4v-4a2 2 0 1 0 0-4V8h6a2 2 0 1 1 4-4z' })],
  missing_vowel: [() => svgEl('circle', { cx: '12', cy: '12', r: '9' }), () => svgEl('circle', { cx: '12', cy: '12', r: '5' }), () => svgEl('circle', { cx: '12', cy: '12', r: '1.5', fill: 'currentColor' })],
  impostor: [() => svgEl('circle', { cx: '11', cy: '11', r: '7' }), () => svgEl('path', { d: 'M20 20l-4.2-4.2M11 8v3M11 14h.01' })],
  flash: [() => svgEl('polygon', { points: '13 2 3 14 12 14 11 22 21 10 12 10 13 2' })],
  word_hunter: [() => svgEl('rect', { x: '3', y: '3', width: '7', height: '7', rx: '2' }), () => svgEl('rect', { x: '14', y: '3', width: '7', height: '7', rx: '2' }), () => svgEl('rect', { x: '3', y: '14', width: '7', height: '7', rx: '2' }), () => svgEl('circle', { cx: '17.5', cy: '17.5', r: '3.5' })],
  memory: [() => svgEl('rect', { x: '4', y: '4', width: '11', height: '14', rx: '2' }), () => svgEl('path', { d: 'M9 18v2a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3' })],
  unvocalized: [() => svgEl('rect', { x: '5', y: '11', width: '14', height: '10', rx: '2' }), () => svgEl('path', { d: 'M8 11V7a4 4 0 0 1 7.4-2' })],
  fluency_grid: [() => svgEl('circle', { cx: '12', cy: '13', r: '8' }), () => svgEl('path', { d: 'M12 9v4l2.5 2M9 2h6' })],
  pyramid: [() => svgEl('path', { d: 'M12 3 3 20h18L12 3zM7.5 12h9M5.5 16h13' })],
  sentences: [() => svgEl('path', { d: 'M2 5.5A2.5 2.5 0 0 1 4.5 3H11v17H4.5A2.5 2.5 0 0 0 2 22V5.5z' }), () => svgEl('path', { d: 'M22 5.5A2.5 2.5 0 0 0 19.5 3H13v17h6.5a2.5 2.5 0 0 1 2.5 2V5.5z' })],
  sound_on: [() => svgEl('polygon', { points: '11 5 6 9 2 9 2 15 6 15 11 19 11 5' }), () => svgEl('path', { d: 'M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13' })],
  sound_off: [() => svgEl('polygon', { points: '11 5 6 9 2 9 2 15 6 15 11 19 11 5' }), () => svgEl('path', { d: 'M22 9l-6 6M16 9l6 6' })],
};

function gameSvgIcon(key, size = 20) {
  const parts = GAME_ICON_PATHS[key] || GAME_ICON_PATHS.builder;
  return svgEl('svg', {
    viewBox: '0 0 24 24',
    width: String(size),
    height: String(size),
    'aria-hidden': 'true',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }, parts.map((fn) => fn()));
}

let soundMuted = false;
try { soundMuted = localStorage.getItem('rc_sound_off') === '1'; } catch { /* private mode */ }
function setSoundMuted(next) {
  soundMuted = !!next;
  try { localStorage.setItem('rc_sound_off', soundMuted ? '1' : '0'); } catch { /* ignore */ }
}

function playGameTone(kind) {
  if (soundMuted || typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    if (kind === 'win' || kind === 'ok') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.08);
      osc.frequency.setValueAtTime(kind === 'win' ? 1046.5 : 783.99, now + 0.16);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'win' ? 0.42 : 0.3));
      osc.start(now);
      osc.stop(now + (kind === 'win' ? 0.44 : 0.32));
    } else if (kind === 'try') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.setValueAtTime(200, now + 0.08);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.18);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(460, now);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.09);
    }
  } catch { /* ignore audio restrictions */ }
}

const g = (st, m, f, both = `${m}/${f}`) => (st?.gender === 'f' ? f : st?.gender === 'm' ? m : both);
const fmtSec = (ms) => `${(ms / 1000).toFixed(1)} שנ׳`;

// ---------- Hebrew TTS (graceful optional enhancement) ----------

function canSpeakHebrew() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

function speakHebrew(text) {
  if (!canSpeakHebrew()) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text));
    u.lang = 'he-IL';
    u.rate = 0.85;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const heVoice = voices.find((v) => /^he\b/i.test(v.lang));
    if (heVoice) u.voice = heVoice;
    window.speechSynthesis.speak(u);
  } catch { /* ignore unsupported browser speech engines */ }
}

// ---------- shared UI primitives ----------

export function starsBar(mastery = 0) {
  const m = Math.max(0, Math.min(3, Number(mastery) || 0));
  return h('span', { class: `pw-stars${m >= 3 ? ' mastered' : ''}`, 'aria-label': `שליטה: ${m} מתוך 3 כוכבים` },
    Array.from({ length: 3 }, (_, i) => h('span', { class: i < m ? 'star on' : 'star' }, i < m ? '★' : '☆')));
}

export function rankBanner(points = 0, gender = null) {
  const rank = rankForPoints(points, gender);
  const fill = h('span');
  fill.style.setProperty('width', `${Math.round((rank.next ? rank.next.progress : 1) * 100)}%`);
  return h('div', { class: 'pw-rank' },
    h('div', { class: 'pw-rank-top' },
      h('span', { class: 'pw-rank-badge' }, h('span', { class: 'pw-rank-icon' }, rank.icon), h('strong', {}, rank.title)),
      h('span', { class: 'pw-points-pill' }, `⭐ ${rank.points} נק׳`)),
    h('div', { class: 'pw-rank-bar' }, fill),
    h('div', { class: 'pw-rank-sub' }, rank.next
      ? `עוד ${rank.next.remaining} נק׳ לדרגת ${rank.next.icon} ${rank.next.title}`
      : '👑 הגעת לדרגה הגבוהה ביותר!'));
}

export const GAME_META = [
  { key: 'builder', tone: '', icon: '🧩', short: 'בנאי מילים', title: 'בנאי המילים', sub: 'מרכיבים מילה מחלקים ומתגברים על מסיחים', reward: 15, unit: 'למילה', scales: true },
  { key: 'missing_vowel', tone: 'tone-coral', icon: '🎯', short: 'התנועה החסרה', title: 'התנועה החסרה', sub: 'משלימים את האות והניקוד המדויק', reward: 20, unit: 'למילה', scales: true },
  { key: 'impostor', tone: 'tone-coral', icon: '🕵️‍♂️', short: 'המתחזה', title: 'מצאו את המתחזה', sub: 'מזהים מילה אחת עם ניקוד שונה', reward: 20, unit: 'למילה', scales: true },
  { key: 'flash', tone: '', icon: '⚡', short: 'בזק', title: 'קריאת בזק', sub: 'זיהוי מהיר ומדויק בין מילים כמעט זהות', reward: 20, unit: 'למילה', scales: true },
  { key: 'word_hunter', tone: 'tone-navy', icon: '🫧', short: 'צייד מילים', title: 'צייד המילים', sub: 'מוצאים את כל המופעים של המילה בלוח', reward: 20, unit: 'ללוח', scales: true },
  { key: 'memory', tone: 'tone-navy', icon: '🧠', short: 'זיכרון', title: 'משחק הזיכרון', sub: 'התאמת זוגות (במאתגר: מילה מול הברות!)', reward: 15, unit: 'לזוג', scales: true },
  { key: 'unvocalized', tone: 'tone-navy', icon: '🔓', short: 'בלי ניקוד', title: 'ממנוקד לבלי ניקוד', sub: 'מחברים כל מילה לצורה שלה בלי ניקוד', reward: 20, unit: 'לזוג', scales: true },
  { key: 'fluency_grid', tone: 'tone-olive', icon: '⏱️', short: 'לוח שטף', title: 'לוח שטף מהיר', sub: 'קריאה חוזרת עם שעון ושבירת שיא אישי', reward: 30, unit: 'לסיבוב', scales: true },
  { key: 'pyramid', tone: 'tone-olive', icon: '🔺', short: 'פירמידה', title: 'פירמידת המשפט', sub: 'קוראים משפט מרכזי מהטקסט מילה אחרי מילה', reward: 25, unit: 'למשפט', scales: true },
  { key: 'sentences', tone: 'tone-olive', icon: '📖', short: 'משפטים מהסיפור', title: 'משפטים מהסיפור', sub: 'השלמה וסידור משפטים אמיתיים מהטקסט', reward: 25, unit: 'למשפט', scales: true },
];

/** Returns only games that make sense for this student's active words and real text pyramid sentences. */
export function availableGamesFor(activeWords = [], pyramidSentences = []) {
  const hasRealSentences = buildRealSentenceExercises(activeWords).length > 0;
  const hasPyramid = (pyramidSentences || []).some((s) => buildTextPyramid(typeof s === 'string' ? s : s?.sentence));
  const anyNikud = activeWords.some((w) => hasNikud(w.word));
  return GAME_META.filter((gm) => {
    if (gm.key === 'pyramid') return hasPyramid;
    if (!activeWords.length) return false;
    if (gm.key === 'sentences') return hasRealSentences;
    if (gm.key === 'unvocalized') return anyNikud && activeWords.length >= 2;
    if (gm.key === 'memory') return activeWords.length >= 2;
    return true;
  });
}

// ---------- Student Card Section (/p/<token>) ----------

export function practiceStationCard({ student, practice, onStart, showRank = true }) {
  const words = practice?.words || [];
  const activeWords = words.filter((w) => w.status === 'active');
  const masteredWords = words.filter((w) => w.status === 'mastered');
  const pyramidSentences = practice?.pyramid_sentences || [];
  const stats = practice?.stats || { points: 0, sessions: 0 };

  if (!activeWords.length && !masteredWords.length && !pyramidSentences.length) return null;

  const games = availableGamesFor(activeWords, pyramidSentences);
  const section = h('section', { class: 'fam-card pw-station pw-compact-card' });

  const headerPill = activeWords.length
    ? `${activeWords.length} מילים פעילות`
    : pyramidSentences.length ? 'פירמידה מהטקסט' : `${masteredWords.length} הושלמו`;

  const previewWords = activeWords.slice(0, 5);
  const extraWords = activeWords.length - previewWords.length;

  const deck = previewWords.length ? h('div', { class: 'pw-deck pw-deck-compact', dir: 'rtl' },
    previewWords.map((w) => h('button', {
      type: 'button',
      class: `pw-word-pill${w.mastery >= 3 ? ' is-mastered' : ''}`,
      onclick: () => onStart('builder', w.id, 'normal'),
    },
    h('span', { class: 'pw-word-pill-text' }, w.word),
    starsBar(w.mastery))),
    extraWords > 0 ? h('button', {
      type: 'button',
      class: 'pw-more-chip',
      onclick: () => onStart('hub', null, 'normal'),
    }, `+${extraWords} נוספות`) : null) : null;

  const gameChips = games.length ? h('div', { class: 'pw-preview-icons', 'aria-hidden': 'true' },
    games.slice(0, 4).map((gm) => h('span', { class: `pw-mini-ic ${gm.tone}` }, gameSvgIcon(gm.key, 16))),
    games.length > 4 ? h('span', { class: 'pw-mini-more' }, `+${games.length - 4}`) : null) : null;

  const recordsLine = (stats.best_grid_ms || stats.best_pyramid_ms) ? h('div', { class: 'pw-records small' },
    stats.best_grid_ms ? h('span', { class: 'pw-rec-pill' }, `שיא לוח שטף: ${fmtSec(stats.best_grid_ms)}`) : null,
    stats.best_pyramid_ms ? h('span', { class: 'pw-rec-pill pw-rec-pyr' }, `שיא פירמידה: ${fmtSec(stats.best_pyramid_ms)}`) : null) : null;

  const enterBtn = games.length ? h('button', {
    type: 'button',
    class: 'pw-enter-bar',
    onclick: () => onStart('hub', null, 'normal'),
  },
  h('span', { class: 'pw-enter-main' },
    gameChips,
    h('span', { class: 'pw-enter-text' },
      h('strong', {}, `כניסה לאולפן המשחקים (${games.length} משחקים)`),
      h('span', { class: 'small muted' }, masteredWords.length
        ? `בחירת משחק ורמת קושי · ${masteredWords.length} מילים כבר בשליטה`
        : 'בחירת משחק, רמת מאתגר ×2 ומעקב שיאים'))),
  h('span', { class: 'pw-enter-arrow', 'aria-hidden': 'true' }, '←')) : null;

  mount(section,
    h('div', { class: 'row spread' },
      h('h2', {}, 'אולפן המשחקים והמילים'),
      h('span', { class: 'pill' }, headerPill)),
    showRank ? rankBanner(stats.points, student.gender) : null,
    recordsLine,
    deck,
    enterBtn || h('p', { class: 'muted small' }, 'כל המילים מהסבב האחרון הושלמו! כל הכבוד 🏆'));

  return section;
}

// ---------- Interactive Practice Studio Modal ----------

export function openPracticeStudio({
  student, practice, initialGame = 'hub', initialWordId = null, difficulty = 'normal',
  submitPractice, onUpdated, openModal, closeModal, toast,
}) {
  const words = practice?.words || [];
  const activeWords = words.filter((w) => w.status === 'active');
  const masteredWords = words.filter((w) => w.status === 'mastered');
  const pyramidSentences = practice?.pyramid_sentences || [];
  const stats = practice?.stats || { points: 0, sessions: 0 };
  const games = availableGamesFor(activeWords, pyramidSentences);
  if (!games.length) {
    toast('אין כרגע מילים או משפט פירמידה פעילים לאימון');
    return;
  }
  const prevPoints = stats.points || 0;
  let currentDifficulty = difficulty === 'challenge' ? 'challenge' : 'normal';
  const isChallenge = () => currentDifficulty === 'challenge';
  let activeTimer = null;
  let activeInterval = null;
  const clearTimers = () => {
    if (activeTimer) { clearTimeout(activeTimer); activeTimer = null; }
    if (activeInterval) { clearInterval(activeInterval); activeInterval = null; }
  };

  const root = h('div', { class: `pw-studio${isChallenge() ? ' is-challenge' : ''}` });
  openModal(root);

  const modalEl = root.closest('dialog');
  if (modalEl) {
    modalEl.classList.add('pw-studio-dialog');
    modalEl.addEventListener('close', clearTimers, { once: true });
  }

  function renderHub() {
    clearTimers();
    root.classList.toggle('is-challenge', isChallenge());

    const diffSwitch = h('div', { class: 'pw-diff-switch pw-diff-compact', role: 'radiogroup', 'aria-label': 'רמת קושי' },
      h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(!isChallenge()),
        class: !isChallenge() ? 'on' : '',
        onclick: () => { if (isChallenge()) { currentDifficulty = 'normal'; playGameTone('tap'); renderHub(); } },
      }, 'רגיל'),
      h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(isChallenge()),
        class: isChallenge() ? 'on challenge' : 'challenge',
        onclick: () => { if (!isChallenge()) { currentDifficulty = 'challenge'; playGameTone('tap'); renderHub(); } },
      }, 'מאתגר ×2'));

    const deck = activeWords.length ? h('div', { class: 'pw-deck', dir: 'rtl' },
      activeWords.map((w) => h('button', {
        type: 'button',
        class: `pw-word-pill${w.mastery >= 3 ? ' is-mastered' : ''}`,
        onclick: () => { playGameTone('tap'); launch('builder', w.id); },
      },
      h('span', { class: 'pw-word-pill-text' }, w.word),
      starsBar(w.mastery)))) : null;

    const gamesGrid = h('div', { class: 'pw-games-grid' },
      games.map((gm) => {
        const mult = isChallenge() && gm.scales ? 2 : 1;
        const pts = gm.reward * mult;
        const recText = gm.key === 'fluency_grid' && stats.best_grid_ms
          ? `שיא אישי: ${fmtSec(stats.best_grid_ms)}`
          : gm.key === 'pyramid' && stats.best_pyramid_ms
            ? `שיא אישי: ${fmtSec(stats.best_pyramid_ms)}`
            : null;
        return h('button', {
          type: 'button',
          class: ['pw-game-tile', gm.tone, `pw-game-${gm.key}`, isChallenge() && gm.scales ? 'challenge' : ''].filter(Boolean).join(' '),
          onclick: () => { playGameTone('tap'); launch(gm.key); },
        },
        h('div', { class: 'pw-game-band' },
          h('span', { class: 'pw-game-ic', 'aria-hidden': 'true' }, gameSvgIcon(gm.key, 24)),
          h('span', { class: 'pw-game-reward' }, `+${pts} נק׳${mult === 2 ? ' · ×2' : ''}`)),
        h('span', { class: 'pw-game-body' },
          h('strong', {}, gm.title),
          h('span', { class: 'pw-game-sub' }, gm.sub),
          recText ? h('span', { class: 'pw-game-rec' }, recText) : null));
      }));

    const masteredShelf = masteredWords.length ? h('details', { class: 'pw-mastered-shelf' },
      h('summary', {}, `🏆 מילים ש${student.first_name} כבר ${g(student, 'שלט', 'שלטה', 'שלט/ה')} בהן (${masteredWords.length})`),
      h('div', { class: 'pw-deck', dir: 'rtl' }, masteredWords.map((w) => h('span', { class: 'pw-word-pill is-mastered static' },
        h('span', { class: 'pw-word-pill-text' }, w.word), starsBar(3))))) : null;

    mount(root,
      h('div', { class: 'pw-studio-head pw-stage-banner' },
        h('div', { class: 'pw-studio-bar' },
          h('div', { class: 'pw-studio-title' },
            h('span', { class: 'pw-stage-ic', 'aria-hidden': 'true' }, gameSvgIcon('builder', 20)),
            h('strong', {}, `אולפן המשחקים של ${student.first_name}`)),
          h('div', { class: 'pw-studio-actions' },
            diffSwitch,
            h('span', { class: 'pw-live-pts' }, `⭐ ${prevPoints} נק׳`),
            h('button', { type: 'button', class: 'pw-close', 'aria-label': 'סגירה', onclick: () => { clearTimers(); closeModal(); } }, 'חזרה ✕'))),
        h('div', { class: 'pw-hub-sub' },
          activeWords.length
            ? `${activeWords.length} מילים לאימון · ${games.length} משחקים מוכנים — בחרו משחק או לחצו על מילה להתחיל`
            : 'משפט פירמידה מהטקסט מוכן לאימון — בחרו להתחיל!')),
      h('div', { class: 'pw-hub-body' },
        deck,
        gamesGrid,
        masteredShelf));
  }

  function launch(gameKey, startWordId = null) {
    clearTimers();
    root.classList.toggle('is-challenge', isChallenge());
    if (gameKey === 'hub') { renderHub(); return; }
    const valid = games.some((gm) => gm.key === gameKey) ? gameKey : games[0].key;
    if (valid === 'missing_vowel') renderMissingVowel();
    else if (valid === 'impostor') renderImpostor();
    else if (valid === 'flash') renderFlash();
    else if (valid === 'word_hunter') renderWordHunter();
    else if (valid === 'memory') renderMemory();
    else if (valid === 'unvocalized') renderUnvocalized();
    else if (valid === 'fluency_grid') renderFluencyGrid();
    else if (valid === 'pyramid') renderPyramid();
    else if (valid === 'sentences') renderSentences();
    else renderBuilder(startWordId);
  }

  function studioHeader(gameKey, stepIndex, totalSteps, livePoints) {
    const meta = games.find((m) => m.key === gameKey) || games[0];
    const mult = isChallenge() && meta.scales ? 2 : 1;

    const activityNav = games.length > 1 ? h('div', { class: 'pw-studio-nav', role: 'tablist', 'aria-label': 'בחירת משחק' },
      games.map((gm) => h('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': String(gm.key === gameKey),
        class: gm.key === gameKey ? 'on' : '',
        onclick: () => { if (gm.key !== gameKey) { playGameTone('tap'); launch(gm.key); } },
      }, gm.short))) : null;

    const diffSwitch = h('div', { class: 'pw-diff-switch pw-diff-compact', role: 'radiogroup', 'aria-label': 'רמת קושי' },
      h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(!isChallenge()),
        class: !isChallenge() ? 'on' : '',
        onclick: () => { if (isChallenge()) { currentDifficulty = 'normal'; playGameTone('tap'); launch(gameKey); } },
      }, 'רגיל'),
      h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(isChallenge()),
        class: isChallenge() ? 'on challenge' : 'challenge',
        onclick: () => { if (!isChallenge()) { currentDifficulty = 'challenge'; playGameTone('tap'); launch(gameKey); } },
      }, 'מאתגר ×2'));

    const soundBtn = h('button', {
      type: 'button',
      class: `pw-icon-btn${soundMuted ? ' muted-off' : ''}`,
      title: soundMuted ? 'הפעלת צלילי משחק' : 'השתקת צלילי משחק',
      'aria-label': soundMuted ? 'הפעלת צלילי משחק' : 'השתקת צלילי משחק',
      onclick: (e) => {
        setSoundMuted(!soundMuted);
        const btn = e.currentTarget;
        btn.classList.toggle('muted-off', soundMuted);
        btn.replaceChildren(gameSvgIcon(soundMuted ? 'sound_off' : 'sound_on', 17));
        if (!soundMuted) playGameTone('tap');
      },
    }, gameSvgIcon(soundMuted ? 'sound_off' : 'sound_on', 17));

    let progressEl;
    if (totalSteps > 1 && totalSteps <= 12) {
      progressEl = h('div', { class: 'pw-step-dots', 'aria-hidden': 'true' },
        Array.from({ length: totalSteps }, (_, i) => h('i', { class: i < stepIndex ? 'done' : i === stepIndex ? 'now' : '' })));
    } else {
      const bar = h('span');
      bar.style.setProperty('width', `${Math.round(((stepIndex + 1) / Math.max(1, totalSteps)) * 100)}%`);
      progressEl = h('div', { class: 'pw-step-bar' }, bar);
    }

    return h('div', { class: 'pw-studio-head pw-stage-banner' },
      h('div', { class: 'pw-studio-bar' },
        h('div', { class: 'pw-studio-title' },
          h('span', { class: 'pw-stage-ic', 'aria-hidden': 'true' }, gameSvgIcon(meta.key, 20)),
          h('strong', {}, meta.title)),
        h('div', { class: 'pw-studio-actions' },
          diffSwitch,
          h('span', { class: 'pw-live-pts' }, `⭐ +${livePoints * mult}`),
          soundBtn,
          games.length > 1 ? h('button', { type: 'button', class: 'pw-close', onclick: () => { playGameTone('tap'); renderHub(); } }, 'כל המשחקים') : null,
          h('button', { type: 'button', class: 'pw-close', 'aria-label': 'חזרה לכרטיס', onclick: () => { clearTimers(); closeModal(); } }, 'חזרה ✕'))),
      activityNav,
      h('div', { class: 'pw-step-meta' },
        h('span', { class: 'pw-step-count' }, `שלב ${stepIndex + 1} מתוך ${totalSteps}`),
        progressEl));
  }

  async function finishRound(gameKey, results, extra = {}) {
    clearTimers();
    playGameTone('win');
    const correctCount = results.filter((r) => r.correct).length;
    root.replaceChildren(h('div', { class: 'pw-loading' }, '✨ שומר נקודות והתקדמות…'));
    let saved = null;
    try {
      saved = await submitPractice({ game_type: gameKey, difficulty: currentDifficulty, results, ...extra });
      onUpdated?.(saved.practice);
    } catch (e) {
      toast(e.message || 'לא הצלחנו לשמור את הנקודות');
    }
    const newPoints = saved?.practice?.stats?.points ?? prevPoints;
    const earned = saved?.points_earned ?? 0;
    const bonus = saved?.bonus ?? 0;
    const beatRecord = !!saved?.beat_record;
    const oldRank = rankForPoints(prevPoints, student.gender);
    const newRank = rankForPoints(newPoints, student.gender);
    const leveledUp = newRank.level > oldRank.level;

    const order = games.map((gm) => gm.key);
    const nextGameKey = order[(order.indexOf(gameKey) + 1) % order.length];
    const nextMeta = games.find((m) => m.key === nextGameKey) || games[0];

    const confetti = h('div', { class: 'confetti', 'aria-hidden': 'true' }, Array.from({ length: 28 }, (_, i) => {
      const piece = h('i');
      piece.style.setProperty('--x', `${(i * 37) % 100}%`);
      piece.style.setProperty('--d', `${(i % 7) * 0.11}s`);
      return piece;
    }));

    const updatedWords = (saved?.practice?.words || activeWords).filter((w) => results.some((r) => r.word_id === w.id));

    root.replaceChildren(h('div', { class: 'celebrate pw-finish' },
      confetti,
      h('div', { class: 'big-emoji' }, beatRecord ? '🏆' : leveledUp ? newRank.icon : '🎉'),
      h('h2', {}, `כל הכבוד ${student.first_name}!`),
      h('div', { class: 'pw-earned-banner' },
        h('span', { class: 'pw-earned-big' }, `+${earned} נקודות ⭐`),
        saved?.multiplier === 2 ? h('span', { class: 'pw-diff-pill' }, '🔥 בונוס רמת מאתגר ×2!') : null,
        beatRecord ? h('span', { class: 'pw-bonus-tag' }, `🏆 שיא אישי חדש: ${fmtSec(extra.duration_ms)}!`) : null,
        bonus && !beatRecord ? h('span', { class: 'pw-bonus-tag' }, `כולל בונוס (+${bonus}) 🔥`) : null),
      leveledUp ? h('div', { class: 'pw-levelup' }, `🎊 עלית לדרגה חדשה: ${newRank.icon} ${newRank.title}!`) : null,
      h('p', { class: 'muted' }, extra.summaryText || `הצלחת ${correctCount} מתוך ${results.length} שלבים!`),
      rankBanner(newPoints, student.gender),
      updatedWords.length ? h('div', { class: 'pw-summary-words', dir: 'rtl' },
        updatedWords.map((w) => h('span', { class: 'pw-word-pill static' },
          h('span', { class: 'pw-word-pill-text' }, w.word), starsBar(w.mastery)))) : null,
      h('div', { class: 'row center-row pw-finish-actions' },
        games.length > 1 || gameKey === 'pyramid' ? h('button', {
          type: 'button', class: 'primary big',
          onclick: () => openPracticeStudio({
            student, practice: saved?.practice || practice, initialGame: nextGameKey, difficulty: currentDifficulty,
            submitPractice, onUpdated, openModal, closeModal, toast,
          }),
        }, games.length > 1 ? `${nextMeta.icon} למשחק הבא: ${nextMeta.title}` : '🔺 תרגול נוסף בפירמידה') : null,
        h('button', { type: 'button', onclick: closeModal }, 'חזרה לכרטיס'))));
  }

  // ----- GAME 1: Word Builder (with Distractor Syllables!) -----
  function renderBuilder(startWordId = null) {
    let ordered = shuffle(activeWords);
    if (startWordId) {
      const target = ordered.find((w) => w.id === startWordId);
      if (target) ordered = [target, ...ordered.filter((w) => w.id !== startWordId)];
    }
    const puzzles = buildWordPuzzles(ordered, { difficulty: currentDifficulty });
    let idx = 0;
    let livePoints = 0;
    const results = [];

    function runStep() {
      const puz = puzzles[idx];
      const chosen = [];
      let firstTry = true;
      let feedback = null;
      let solved = false;

      function draw() {
        const tray = h('div', { class: `pw-tray${feedback && !feedback.ok ? ' shake' : ''}${solved ? ' ok' : ''}`, dir: 'rtl' },
          puz.pieces.map((_, slotIdx) => {
            const tile = chosen[slotIdx];
            if (!tile) return h('span', { class: 'pw-slot empty' }, slotIdx + 1);
            return h('button', {
              type: 'button', class: 'pw-slot filled', disabled: solved,
              onclick: () => { chosen.splice(slotIdx, 1); feedback = null; draw(); },
            }, tile.text);
          }));

        const pool = h('div', { class: 'pw-tile-pool', dir: 'rtl' },
          puz.scrambled.map((tile) => {
            const used = chosen.some((c) => c.id === tile.id);
            const hideAsDistractor = solved && tile.distractor;
            return h('button', {
              type: 'button',
              class: `pw-tile${used ? ' used' : ''}${hideAsDistractor ? ' distractor-out' : ''}`,
              disabled: used || solved,
              onclick: () => {
                playGameTone('tap');
                chosen.push(tile);
                feedback = null;
                if (chosen.length === puz.pieces.length) checkAnswer();
                else draw();
              },
            }, tile.text);
          }));

        const hintBtn = !solved && !isChallenge() ? h('button', {
          type: 'button', class: 'link',
          onclick: () => {
            firstTry = false;
            let prefixOk = 0;
            while (prefixOk < chosen.length && chosen[prefixOk].text === puz.pieces[prefixOk]) prefixOk++;
            chosen.length = prefixOk;
            const neededText = puz.pieces[prefixOk];
            const match = puz.scrambled.find((t) => !t.distractor && t.text === neededText && !chosen.some((c) => c.id === t.id));
            if (match) chosen.push(match);
            feedback = { ok: false, msg: `💡 החלק הבא: "${neededText}"` };
            if (chosen.length === puz.pieces.length) checkAnswer();
            else draw();
          },
        }, '💡 רמז') : null;

        root.replaceChildren(
          studioHeader('builder', idx, puzzles.length, livePoints),
          h('div', { class: 'pw-game-card' },
            h('p', { class: 'pw-prompt' }, `מרכיבים את המילה (${puz.pieces.length} חלקים · זהירות מהמסיחים!)`),
            canSpeakHebrew() ? h('button', { type: 'button', class: 'pw-speak-btn', onclick: () => speakHebrew(puz.word) }, '🔊 לשמוע את המילה') : null,
            tray,
            pool,
            feedback ? h('div', { class: `pw-feedback ${feedback.ok ? 'ok' : 'try'}` }, feedback.msg) : null,
            solved ? h('div', { class: 'pw-solved-box' }, h('div', { class: 'pw-word-hero', dir: 'rtl' }, puz.word)) : null,
            h('div', { class: 'row spread pw-studio-foot' },
              solved ? h('span') : h('div', { class: 'row' },
                hintBtn,
                chosen.length ? h('button', { type: 'button', class: 'link', onclick: () => { chosen.length = 0; feedback = null; draw(); } }, '↺ ניקוי') : null),
              solved ? h('button', {
                type: 'button', class: 'primary big',
                onclick: () => {
                  if (idx < puzzles.length - 1) { idx++; runStep(); }
                  else finishRound('builder', results);
                },
              }, idx < puzzles.length - 1 ? 'למילה הבאה ←' : 'סיום ואיסוף נקודות ⭐') : null)));
      }

      function checkAnswer() {
        const built = chosen.map((c) => c.text).join('');
        const usedDistractor = chosen.some((c) => c.distractor);
        if (built === puz.word && !usedDistractor) {
          solved = true;
          playGameTone('ok');
          const pts = 15 + (firstTry ? 5 : 0);
          livePoints += pts;
          results.push({ word_id: puz.wordId, correct: true, first_try: firstTry });
          const shownPts = isChallenge() ? pts * 2 : pts;
          feedback = { ok: true, msg: firstTry ? `🎯 בול בפעם הראשונה! +${shownPts} נק׳` : `✅ מעולה! +${shownPts} נק׳` };
          speakHebrew(puz.word);
        } else {
          firstTry = false;
          playGameTone('try');
          feedback = {
            ok: false,
            msg: usedDistractor
              ? '👀 אחד החלקים הוא מסיח – לחצו עליו בשורה כדי להחזיר!'
              : `כמעט! המילה מתחילה ב"${puz.pieces[0]}"`,
          };
        }
        draw();
      }
      draw();
    }
    runStep();
  }

  // ----- GAME 2: Missing Vowel / Letter Cluster (השלימו את התנועה החסרה!) -----
  function renderMissingVowel() {
    const puzzles = buildMissingClusterPuzzles(shuffle(activeWords), { difficulty: currentDifficulty });
    let idx = 0;
    let livePoints = 0;
    const results = [];

    function runStep() {
      const puz = puzzles[idx];
      const triedWrong = new Set();
      let solved = false;
      let firstTry = true;

      function draw() {
        const wordDisplay = h('div', { class: 'pw-missing-word', dir: 'rtl' },
          puz.before ? h('span', {}, puz.before) : null,
          h('span', { class: `pw-missing-slot${solved ? ' ok' : ''}` }, solved ? puz.answer : '?'),
          puz.after ? h('span', {}, puz.after) : null);

        root.replaceChildren(
          studioHeader('missing_vowel', idx, puzzles.length, livePoints),
          h('div', { class: 'pw-game-card' },
            puz.fromTeacherMark ? h('div', { class: 'pw-clue-pill' }, '🎯 תנועה שסומנה לאימון בבדיקה') : null,
            h('p', { class: 'pw-prompt' }, 'הקשיבו למילה ובחרו את האות עם הניקוד הנכון:'),
            wordDisplay,
            canSpeakHebrew() ? h('button', { type: 'button', class: 'pw-speak-btn', onclick: () => speakHebrew(puz.word) }, '🔊 לשמוע את המילה') : null,
            h('div', { class: 'pw-cluster-opts', dir: 'rtl' }, puz.options.map((opt) => {
              const isCorrect = opt === puz.answer;
              const isWrong = triedWrong.has(opt);
              const cls = ['pw-cluster-btn', solved && isCorrect ? 'ok' : '', isWrong ? 'wrong' : ''].filter(Boolean).join(' ');
              return h('button', {
                type: 'button', class: cls, disabled: solved || isWrong,
                onclick: () => {
                  if (isCorrect) {
                    solved = true;
                    playGameTone('ok');
                    const pts = 20 + (firstTry ? 5 : 0);
                    livePoints += pts;
                    results.push({ word_id: puz.wordId, correct: true, first_try: firstTry });
                    speakHebrew(puz.word);
                  } else {
                    firstTry = false;
                    playGameTone('try');
                    triedWrong.add(opt);
                  }
                  draw();
                },
              }, opt);
            })),
            triedWrong.size && !solved ? h('div', { class: 'pw-feedback try' }, 'הקשיבו שוב לצליל ובדקו את הנקודות של הניקוד!') : null,
            solved ? h('div', { class: 'pw-feedback ok' }, `🎯 בול! "${puz.word}" (+${(20 + (firstTry ? 5 : 0)) * (isChallenge() ? 2 : 1)} נק׳)`) : null,
            solved ? h('div', { class: 'row center-row pw-studio-foot' },
              h('button', {
                type: 'button', class: 'primary big',
                onclick: () => {
                  if (idx < puzzles.length - 1) { idx++; runStep(); }
                  else finishRound('missing_vowel', results);
                },
              }, idx < puzzles.length - 1 ? 'למילה הבאה ←' : 'סיום ואיסוף נקודות ⭐')) : null));
      }
      draw();
      speakHebrew(puz.word);
    }
    runStep();
  }

  // ----- GAME 3: Spot the Impostor! (מצאו את המתחזה – 3 נכונות ו-1 שונה, ובמאתגר 5 נכונות ו-1 שונה) -----
  function renderImpostor() {
    const puzzles = buildImpostorPuzzles(shuffle(activeWords), { difficulty: currentDifficulty });
    let idx = 0;
    let livePoints = 0;
    const results = [];

    function runStep() {
      const puz = puzzles[idx];
      const triedWrong = new Set();
      let solved = false;
      let firstTry = true;

      function draw() {
        root.replaceChildren(
          studioHeader('impostor', idx, puzzles.length, livePoints),
          h('div', { class: 'pw-game-card' },
            h('p', { class: 'pw-prompt' }, `🕵️‍♂️ מצאו את המתחזה! מילה אחת מתוך ${puz.cards.length} כתובה אחרת:`),
            h('div', { class: `pw-options ${puz.cards.length > 4 ? 'pw-options-3' : 'pw-options-2'}`, dir: 'rtl' }, puz.cards.map((card) => {
              const isWrong = triedWrong.has(card.id);
              const cls = ['pw-opt pw-opt-word', solved && card.isImpostor ? 'impostor-caught' : '',
                solved && !card.isImpostor ? 'ok-soft' : '', isWrong ? 'wrong' : ''].filter(Boolean).join(' ');
              return h('button', {
                type: 'button', class: cls, disabled: solved || isWrong,
                onclick: () => {
                  if (card.isImpostor) {
                    solved = true;
                    playGameTone('ok');
                    livePoints += 20;
                    results.push({ word_id: puz.wordId, correct: true, first_try: firstTry });
                  } else {
                    firstTry = false;
                    playGameTone('try');
                    triedWrong.add(card.id);
                  }
                  draw();
                },
              }, card.text);
            })),
            triedWrong.size && !solved ? h('div', { class: 'pw-feedback try' }, 'זו מילה אמיתית! חפשו את המילה שבה נקודת ניקוד אחת שונה 👀') : null,
            solved ? h('div', { class: 'pw-feedback ok' }, `🕵️‍♂️ תפסת את המתחזה! "${puz.impostor}" במקום "${puz.word}" (+${isChallenge() ? 40 : 20} נק׳)`) : null,
            solved ? h('div', { class: 'row center-row pw-studio-foot' },
              h('button', {
                type: 'button', class: 'primary big',
                onclick: () => {
                  if (idx < puzzles.length - 1) { idx++; runStep(); }
                  else finishRound('impostor', results);
                },
              }, idx < puzzles.length - 1 ? 'לשלב הבא ←' : 'סיום ואיסוף נקודות ⭐')) : null));
      }
      draw();
    }
    runStep();
  }

  // ----- GAME 4: Rapid Fluency Flash -----
  function renderFlash() {
    const queue = shuffle(activeWords);
    const poolWords = activeWords.map((w) => w.word);
    const flashMs = isChallenge() ? 850 : 1850;
    let idx = 0;
    let livePoints = 0;
    let streak = 0;
    const results = [];

    function runStep() {
      const entry = queue[idx];
      const choices = generateLookalikes(entry.word, poolWords, { difficulty: currentDifficulty });
      let phase = 'show';
      let peeks = 0;
      const triedWrong = new Set();
      let firstTry = true;

      function startFlash() {
        clearTimers();
        phase = 'show';
        draw();
        activeTimer = setTimeout(() => { phase = 'pick'; draw(); }, flashMs);
      }

      function draw() {
        const header = studioHeader('flash', idx, queue.length, livePoints);
        if (phase === 'show') {
          const timerBar = h('span');
          timerBar.style.setProperty('animation-duration', `${flashMs}ms`);
          root.replaceChildren(
            header,
            h('div', { class: 'pw-game-card pw-flash-stage' },
              h('p', { class: 'pw-prompt' }, isChallenge() ? '⚡ מבט מהיר!' : '👀 הביטו טוב במילה:'),
              h('div', { class: 'pw-flash-word', dir: 'rtl' }, entry.word),
              h('div', { class: 'pw-flash-timer' }, timerBar),
              h('button', {
                type: 'button', class: 'link',
                onclick: () => { clearTimers(); phase = 'pick'; draw(); },
              }, 'ראיתי! לבחירה ←')));
          return;
        }
        const solved = phase === 'done';
        const canPeek = !solved && (!isChallenge() || peeks < 1);
        root.replaceChildren(
          header,
          h('div', { class: 'pw-game-card' },
            streak >= 2 ? h('div', { class: 'pw-streak-tag' }, `🔥 רצף של ${streak}!`) : null,
            h('p', { class: 'pw-prompt' }, 'איזו מילה הופיעה עכשיו?'),
            canPeek ? h('div', { class: 'center' },
              h('button', { type: 'button', class: 'link', onclick: () => { peeks++; firstTry = false; startFlash(); } },
                isChallenge() ? '👀 הצצה אחת אחרונה' : '👀 הצצה נוספת')) : null,
            h('div', { class: 'pw-options pw-options-2' }, choices.map((opt) => {
              const isCorrect = opt === entry.word;
              const isWrong = triedWrong.has(opt);
              const cls = ['pw-opt pw-opt-word', solved && isCorrect ? 'ok' : '', isWrong ? 'wrong' : ''].filter(Boolean).join(' ');
              return h('button', {
                type: 'button', class: cls, disabled: solved || isWrong,
                onclick: () => {
                  if (isCorrect) {
                    phase = 'done';
                    playGameTone('ok');
                    livePoints += 20;
                    streak = firstTry ? streak + 1 : 1;
                    results.push({ word_id: entry.id, correct: true, first_try: firstTry });
                    speakHebrew(entry.word);
                  } else {
                    firstTry = false;
                    playGameTone('try');
                    streak = 0;
                    triedWrong.add(opt);
                  }
                  draw();
                },
              }, opt);
            })),
            triedWrong.size && !solved ? h('div', { class: 'pw-feedback try' }, 'שימו לב לניקוד ולסוף המילה!') : null,
            solved ? h('div', { class: 'pw-feedback ok' }, `⚡ מדויק! "${entry.word}" (+${isChallenge() ? 40 : 20} נק׳)`) : null,
            solved ? h('div', { class: 'row center-row pw-studio-foot' },
              h('button', {
                type: 'button', class: 'primary big',
                onclick: () => {
                  if (idx < queue.length - 1) { idx++; runStep(); }
                  else finishRound('flash', results);
                },
              }, idx < queue.length - 1 ? 'למילה הבאה ←' : 'סיום ואיסוף נקודות ⭐')) : null));
      }
      startFlash();
    }
    runStep();
  }

  // ----- GAME 5: Word Hunter (צייד המילים – לאתר את כל המופעים המדויקים בלוח) -----
  function renderWordHunter() {
    const queue = shuffle(activeWords).slice(0, Math.min(4, activeWords.length));
    const pool = activeWords.map((w) => w.word);
    let idx = 0;
    let livePoints = 0;
    const results = [];

    function runStep() {
      const board = buildWordHunterBoard(queue[idx], pool, { difficulty: currentDifficulty });
      const found = new Set();
      let wrongId = null;
      let mistakes = 0;
      let hideTarget = isChallenge();

      if (isChallenge()) {
        hideTarget = false;
        activeTimer = setTimeout(() => { hideTarget = true; draw(); }, 1800);
      }

      function draw() {
        const solved = found.size >= board.targetCount;
        root.replaceChildren(
          studioHeader('word_hunter', idx, queue.length, livePoints),
          h('div', { class: 'pw-game-card' },
            h('div', { class: 'row spread' },
              h('span', { class: 'pw-clue-pill' }, `🫧 נמצאו ${found.size} מתוך ${board.targetCount}`),
              canSpeakHebrew() ? h('button', { type: 'button', class: 'link small', onclick: () => speakHebrew(board.word) }, '🔊 לשמוע') : null),
            h('div', { class: 'pw-hunter-target' },
              hideTarget && !solved
                ? h('button', { type: 'button', class: 'link', onclick: () => { hideTarget = false; draw(); activeTimer = setTimeout(() => { hideTarget = true; draw(); }, 1400); } }, '👀 הצצה במילת המטרה')
                : [h('span', { class: 'small muted' }, 'מצאו את כל המופעים של:'), h('div', { class: 'pw-word-sm', dir: 'rtl' }, board.word)]),
            h('div', { class: 'pw-fluency-grid', dir: 'rtl' }, board.cells.map((cell) => {
              const isFound = found.has(cell.id);
              const isWrongNow = wrongId === cell.id;
              return h('button', {
                type: 'button',
                class: `pw-fcell pw-hunter-cell${isFound ? ' found' : ''}${isWrongNow ? ' shake wrong-hit' : ''}`,
                disabled: solved || isFound,
                onclick: () => {
                  if (cell.isTarget) {
                    found.add(cell.id);
                    wrongId = null;
                    if (found.size >= board.targetCount) {
                      livePoints += 20;
                      results.push({ word_id: board.wordId, correct: true, first_try: mistakes === 0 });
                      speakHebrew(board.word);
                    }
                  } else {
                    mistakes++;
                    wrongId = cell.id;
                  }
                  draw();
                },
              }, cell.text);
            })),
            wrongId !== null && !solved ? h('div', { class: 'pw-feedback try' }, 'זו מילה דומה – שימו לב לניקוד המדויק!') : null,
            solved ? h('div', { class: 'pw-feedback ok' }, `🫧 מצאת את כל ${board.targetCount} המופעים של "${board.word}"! (+${isChallenge() ? 40 : 20} נק׳)`) : null,
            solved ? h('div', { class: 'row center-row pw-studio-foot' },
              h('button', {
                type: 'button', class: 'primary big',
                onclick: () => {
                  if (idx < queue.length - 1) { idx++; runStep(); }
                  else finishRound('word_hunter', results);
                },
              }, idx < queue.length - 1 ? 'למילה הבאה ←' : 'סיום ואיסוף נקודות ⭐')) : null));
      }
      draw();
    }
    runStep();
  }

  // ----- GAME 6: Vocalized Memory Match (משחק הזיכרון המנוקד) -----
  function renderMemory() {
    const deck = buildMemoryDeck(activeWords, { difficulty: currentDifficulty });
    const totalPairs = deck.length / 2;
    const matched = new Set();
    let flipped = [];
    let flips = 0;
    let locked = false;

    function draw() {
      const done = matched.size >= totalPairs;
      root.replaceChildren(
        studioHeader('memory', Math.min(matched.size, totalPairs - 1), totalPairs, matched.size * 15),
        h('div', { class: 'pw-game-card' },
          h('div', { class: 'row spread' },
            h('span', { class: 'pw-clue-pill' }, isChallenge() ? '🧠 חברו כל מילה לפירוק ההברות שלה!' : '🧠 מצאו את כל הזוגות הזהים'),
            h('span', { class: 'small muted' }, `זוגות: ${matched.size}/${totalPairs} · היפוכים: ${flips}`)),
          h('div', { class: `pw-mem-grid${deck.length >= 8 ? ' wide' : ''}`, dir: 'rtl' }, deck.map((card) => {
            const isOpen = matched.has(card.pairId) || flipped.some((f) => f.id === card.id);
            const isMatched = matched.has(card.pairId);
            return h('button', {
              type: 'button',
              class: `pw-mem-card${isOpen ? ' open' : ''}${isMatched ? ' matched' : ''}${card.kind === 'syllables' ? ' syl' : ''}`,
              disabled: locked || isOpen,
              onclick: () => {
                flipped.push(card);
                flips++;
                if (card.kind === 'word') speakHebrew(card.word);
                if (flipped.length === 2) {
                  const [a, b] = flipped;
                  if (a.pairId === b.pairId) {
                    matched.add(a.pairId);
                    flipped = [];
                    if (matched.size >= totalPairs) {
                      const efficient = flips <= totalPairs * 3;
                      const results = activeWords.slice(0, totalPairs).map((w) => ({ word_id: w.id, correct: true }));
                      activeTimer = setTimeout(() => finishRound('memory', results, {
                        efficient,
                        summaryText: `מצאת את כל ${totalPairs} הזוגות ב־${flips} היפוכים!`,
                      }), 550);
                    }
                  } else {
                    locked = true;
                    activeTimer = setTimeout(() => { flipped = []; locked = false; draw(); }, 950);
                  }
                }
                draw();
              },
            }, isOpen ? card.display : '?');
          })),
          done ? h('div', { class: 'pw-feedback ok' }, '🎉 מצאת את כל הזוגות!') : null));
    }
    draw();
  }

  // ----- GAME 7: Vocalized -> Unvocalized Bridge (ממנוקד לבלי ניקוד) -----
  function renderUnvocalized() {
    const board = buildUnvocalizedMatching(activeWords, { difficulty: currentDifficulty });
    const totalPairs = board.right.length;
    const matched = new Set(); // wordIds
    let pickedRight = null;
    let wrongFlash = false;
    let mistakes = 0;

    function draw() {
      root.replaceChildren(
        studioHeader('unvocalized', Math.min(matched.size, totalPairs - 1), totalPairs, matched.size * 20),
        h('div', { class: 'pw-game-card' },
          h('p', { class: 'pw-prompt' }, '🔓 בוחרים מילה מנוקדת מימין ומחברים אותה למילה שלה בלי ניקוד משמאל:'),
          h('div', { class: 'pw-match-cols', dir: 'rtl' },
            h('div', { class: 'pw-match-col' },
              h('div', { class: 'small muted center' }, 'עם ניקוד'),
              board.right.map((item) => {
                const isDone = matched.has(item.wordId);
                const isSel = pickedRight === item.wordId;
                return h('button', {
                  type: 'button',
                  class: `pw-opt pw-opt-word${isDone ? ' ok' : ''}${isSel ? ' selected' : ''}`,
                  disabled: isDone,
                  onclick: () => { pickedRight = item.wordId; wrongFlash = false; speakHebrew(item.word); draw(); },
                }, item.word);
              })),
            h('div', { class: 'pw-match-col' },
              h('div', { class: 'small muted center' }, 'בלי ניקוד'),
              board.left.map((item) => {
                const isDone = item.wordId !== null && matched.has(item.wordId);
                return h('button', {
                  type: 'button',
                  class: `pw-opt pw-opt-word${isDone ? ' ok' : ''}${wrongFlash && !isDone ? ' shake' : ''}`,
                  disabled: isDone || pickedRight === null,
                  onclick: () => {
                    if (!item.distractor && item.wordId === pickedRight) {
                      matched.add(item.wordId);
                      pickedRight = null;
                      wrongFlash = false;
                      if (matched.size >= totalPairs) {
                        const results = board.right.map((r) => ({ word_id: r.wordId, correct: true, first_try: mistakes === 0 }));
                        activeTimer = setTimeout(() => finishRound('unvocalized', results, {
                          summaryText: `חיברת את כל ${totalPairs} המילים ממנוקד לבלי ניקוד!`,
                        }), 450);
                      }
                    } else {
                      mistakes++;
                      wrongFlash = true;
                    }
                    draw();
                  },
                }, item.plain);
              }))),
          wrongFlash ? h('div', { class: 'pw-feedback try' }, 'לא בדיוק – הסתכלו טוב על האותיות של המילה שבחרתם!') : null));
    }
    draw();
  }

  // ----- GAME 8: Rapid Fluency Grid (לוח שטף מהיר + שבירת שיא!) -----
  function renderFluencyGrid() {
    const prevBestMs = practice?.stats?.best_grid_ms || null;
    let round = 1;
    let grid = buildFluencyGrid(activeWords, { difficulty: currentDifficulty });
    let phase = 'ready';
    let cursor = 0;
    let startedAt = 0;
    let round1Ms = null;
    let round2Ms = null;
    const clockEl = h('span', { class: 'pw-timer-badge' }, '⏱️ 0.0 שנ׳');

    function startClock() {
      clearTimers();
      startedAt = Date.now();
      activeInterval = setInterval(() => { clockEl.textContent = `⏱️ ${fmtSec(Date.now() - startedAt)}`; }, 100);
    }

    function advanceCell() {
      if (phase !== 'running') return;
      if (cursor < grid.length - 1) { cursor++; draw(); }
      else {
        clearTimers();
        const elapsed = Math.max(1000, Date.now() - startedAt);
        if (round === 1) { round1Ms = elapsed; phase = 'between'; draw(); }
        else {
          round2Ms = elapsed;
          phase = 'done';
          const bestNow = Math.min(round1Ms, round2Ms);
          const improved = round2Ms < round1Ms;
          const wpm = Math.round((grid.length * 60000) / bestNow);
          const results = activeWords.map((w) => ({ word_id: w.id, correct: true }));
          finishRound('fluency_grid', results, {
            duration_ms: bestNow,
            improved_round: improved,
            summaryText: improved
              ? `🚀 שיפרת מ־${fmtSec(round1Ms)} ל־${fmtSec(round2Ms)} (${wpm} מילים בדקה)!`
              : `⏱️ השלמת שני סבבים! הזמן הטוב ביותר: ${fmtSec(bestNow)} (${wpm} מילים בדקה).`,
          });
        }
      }
    }

    function draw() {
      const header = studioHeader('fluency_grid', round - 1, 2, round === 2 ? 30 : 0);
      if (phase === 'between') {
        const wpm1 = Math.round((grid.length * 60000) / round1Ms);
        root.replaceChildren(
          header,
          h('div', { class: 'pw-game-card pw-grid-between' },
            h('div', { class: 'big-emoji' }, '⏱️'),
            h('h3', {}, `סיבוב 1 הושלם ב־${fmtSec(round1Ms)}!`),
            h('p', { class: 'muted' }, `קצב של כ־${wpm1} מילים בדקה. מוכנים לסיבוב 2 מהיר יותר?`),
            h('div', { class: 'row center-row' },
              h('button', {
                type: 'button', class: 'primary big',
                onclick: () => {
                  round = 2;
                  grid = buildFluencyGrid(activeWords, { difficulty: currentDifficulty });
                  cursor = 0;
                  phase = 'running';
                  startClock();
                  draw();
                },
              }, '🚀 התחלת סיבוב 2 – אתגר שיא!'))));
        return;
      }

      const gridEl = h('div', { class: 'pw-fluency-grid', dir: 'rtl' },
        grid.map((cell, i) => {
          const isCurrent = phase === 'running' && i === cursor;
          const isDone = phase === 'running' && i < cursor;
          return h('button', {
            type: 'button',
            class: `pw-fcell${isCurrent ? ' current' : ''}${isDone ? ' done' : ''}${cell.isTransfer ? ' transfer' : ''}`,
            disabled: phase !== 'running' || i !== cursor,
            onclick: () => advanceCell(),
          }, cell.word, cell.isTransfer ? h('span', { class: 'pw-fcell-badge' }, 'חדשה') : null);
        }));

      root.replaceChildren(
        header,
        h('div', { class: 'pw-game-card' },
          h('div', { class: 'row spread' },
            h('span', { class: 'pw-clue-pill' }, round === 1
              ? `סיבוב 1 מתוך 2 · ${grid.length} מילים`
              : `🚀 סיבוב 2 · נסו לנצח ${fmtSec(round1Ms)}!`),
            h('div', { class: 'row' },
              prevBestMs ? h('span', { class: 'small muted' }, `🏆 שיא: ${fmtSec(prevBestMs)}`) : null,
              clockEl)),
          h('p', { class: 'pw-prompt' }, phase === 'ready'
            ? 'קוראים בקול כל מילה מודגשת ולוחצים עליה כדי לעבור לבאה:'
            : `קראו בקול ולחצו על המילה המודגשת (${cursor + 1}/${grid.length}):`),
          gridEl,
          h('div', { class: 'row center-row pw-studio-foot' },
            phase === 'ready'
              ? h('button', { type: 'button', class: 'primary big', onclick: () => { phase = 'running'; cursor = 0; startClock(); draw(); } }, '▶️ התחלת השעון!')
              : h('button', { type: 'button', class: 'primary big', onclick: () => advanceCell() }, cursor < grid.length - 1 ? '✅ קראתי – למילה הבאה ◀' : '🏁 סיום הלוח!'))));
    }
    draw();
  }

  // ----- GAME 9: Real-Text Central Sentence Pyramid (פירמידת משפט מרכזי מתוך הטקסט!) -----
  function renderPyramid() {
    const pyramids = pyramidSentences
      .map((item) => buildTextPyramid(typeof item === 'string' ? item : item.sentence, {
        title: typeof item === 'string' ? '' : item.title,
        practiceWords: activeWords,
      }))
      .filter(Boolean);
    if (!pyramids.length) { launch(games[0].key); return; }

    const prevBestMs = practice?.stats?.best_pyramid_ms || null;
    let selectedIdx = 0;
    let round = 1;
    let step = 0;
    let phase = 'climbing'; // 'climbing' | 'between'
    let startedAt = null;
    let round1Ms = null;
    const clockEl = h('span', { class: 'pw-timer-badge' }, '⏱️ 0.0 שנ׳');

    function startClockIfNeeded() {
      if (startedAt !== null) return;
      startedAt = Date.now();
      clearTimers();
      activeInterval = setInterval(() => {
        clockEl.textContent = `⏱️ ${fmtSec(Date.now() - startedAt)}`;
      }, 100);
    }

    function resetClimb(nextRound = 1) {
      clearTimers();
      round = nextRound;
      step = 0;
      phase = 'climbing';
      startedAt = null;
      clockEl.textContent = '⏱️ 0.0 שנ׳';
      if (nextRound === 2) startClockIfNeeded();
      draw();
    }

    function matchingWordResults(pyr) {
      const sentencePlains = new Set(pyr.words.map((w) => stripNikud(cleanHebrewWord(w))));
      return activeWords
        .filter((w) => sentencePlains.has(stripNikud(cleanHebrewWord(w.word))))
        .map((w) => ({ word_id: w.id, correct: true }));
    }

    function completePyramid(pyr, bestMs, improved) {
      const totalSteps = pyr.steps.length;
      finishRound('pyramid', matchingWordResults(pyr), {
        duration_ms: bestMs,
        pyramid_steps: totalSteps,
        improved_round: improved,
        summaryText: improved
          ? `🔺 אלוף/ת הפירמידה! קראת את המשפט בשטף ושיפרת מ־${fmtSec(round1Ms)} ל־${fmtSec(bestMs)}!`
          : `🔺 סיימת לקרוא את כל ${totalSteps} שלבי הפירמידה ב־${fmtSec(bestMs)}!`,
      });
    }

    function advanceStep() {
      const pyr = pyramids[selectedIdx];
      startClockIfNeeded();
      if (step < pyr.steps.length - 1) {
        playGameTone('tap');
        step++;
        draw();
      } else {
        clearTimers();
        playGameTone('ok');
        const elapsed = Math.max(1000, Date.now() - startedAt);
        if (round === 1) {
          round1Ms = elapsed;
          phase = 'between';
          if (!isChallenge()) speakHebrew(pyr.sentence);
          draw();
        } else {
          const bestNow = Math.min(round1Ms, elapsed);
          completePyramid(pyr, bestNow, elapsed < round1Ms);
        }
      }
    }

    function draw() {
      const pyr = pyramids[selectedIdx];
      const totalSteps = pyr.steps.length;
      const basePts = totalSteps >= 6 ? 30 : 25;
      const livePts = phase === 'between' || round === 2 ? basePts : Math.round((step / totalSteps) * basePts);
      const header = studioHeader('pyramid', Math.min(step, totalSteps - 1), totalSteps, livePts);

      const sentenceSwitcher = pyramids.length > 1 && round === 1 && phase === 'climbing'
        ? h('div', { class: 'pw-pyr-switch' },
          h('span', { class: 'small muted' }, 'משפט מהטקסט:'),
          pyramids.map((p, i) => h('button', {
            type: 'button',
            class: `pw-pyr-tab${i === selectedIdx ? ' on' : ''}`,
            onclick: () => { if (i !== selectedIdx) { selectedIdx = i; resetClimb(1); } },
          }, p.title ? `${p.title}` : `משפט ${i + 1}`)))
        : null;

      if (phase === 'between') {
        mount(root,
          header,
          h('div', { class: 'pw-game-card pw-grid-between' },
            h('div', { class: 'big-emoji' }, '🔺'),
            h('h3', {}, `קראת את כל המשפט ב־${fmtSec(round1Ms)}!`),
            h('div', { class: 'pw-pyr-full-quote', dir: 'rtl' }, pyr.sentence),
            h('p', { class: 'muted small' }, 'רוצה לעשות סיבוב מהיר נוסף ולנסות לשבור את הזמן שלך (+15 בונוס)?'),
            h('div', { class: 'row center-row' },
              h('button', { type: 'button', class: 'primary big', onclick: () => resetClimb(2) }, '🚀 סיבוב מהיר לשבירת שיא!'),
              h('button', { type: 'button', class: 'big', onclick: () => completePyramid(pyr, round1Ms, false) }, '⭐ סיום ואיסוף נקודות'))));
        return;
      }

      const activeRow = pyr.steps[step];
      const visibleRows = pyr.steps.slice(0, step + 1);
      const remaining = totalSteps - 1 - step;

      const pyramidBoard = h('div', { class: `pw-pyramid${isChallenge() ? ' challenge' : ''}`, dir: 'rtl' },
        visibleRows.map((row, rowIdx) => {
          const isCurrent = rowIdx === step;
          const isDone = rowIdx < step;
          return h('div', {
            class: `pw-pyr-row${isCurrent ? ' current' : ''}${isDone ? ' done' : ''}`,
            onclick: isCurrent ? () => advanceStep() : undefined,
          },
          h('span', { class: 'pw-pyr-num', 'aria-hidden': 'true' }, isDone ? '✓' : rowIdx + 1),
          h('div', { class: 'pw-pyr-words' },
            row.words.map((w) => {
              const cls = `pw-pyr-word${isCurrent && w.isNew ? ' new' : ''}${w.isPracticeWord ? ' practice' : ''}`;
              if (isCurrent && canSpeakHebrew() && !isChallenge()) {
                return h('button', {
                  type: 'button',
                  class: `${cls} speakable`,
                  title: 'לחיצה לשמיעת המילה',
                  onclick: (e) => { e.stopPropagation(); startClockIfNeeded(); speakHebrew(w.text); },
                }, w.text);
              }
              return h('span', { class: cls }, w.text);
            })));
        }));

      mount(root,
        header,
        h('div', { class: 'pw-game-card' },
          h('div', { class: 'row spread' },
            h('span', { class: 'pw-clue-pill' }, round === 2
              ? `🚀 סיבוב 2 · נסו לנצח ${fmtSec(round1Ms)}!`
              : (pyr.title ? `📖 מתוך הטקסט: ${pyr.title}` : '🔺 משפט מרכזי מהטקסט')),
            h('div', { class: 'row' },
              prevBestMs ? h('span', { class: 'small muted' }, `🏆 שיא: ${fmtSec(prevBestMs)}`) : null,
              clockEl)),
          sentenceSwitcher,
          h('p', { class: 'pw-prompt' }, step === 0
            ? 'קוראים בקול מילה אחת, ובכל שלב מתווספת עוד מילה למשפט:'
            : remaining > 0
              ? `קוראים בקול את כל השורה המודגשת (עוד ${remaining === 1 ? 'מילה אחת' : `${remaining} מילים`} עד סוף המשפט):`
              : '🎯 השורה האחרונה! קוראים בקול את המשפט המלא בשטף:'),
          canSpeakHebrew() && !isChallenge() ? h('button', {
            type: 'button', class: 'pw-speak-btn',
            onclick: () => { startClockIfNeeded(); speakHebrew(activeRow.text); },
          }, '🔊 לשמוע את השורה') : null,
          pyramidBoard,
          h('div', { class: 'row spread pw-studio-foot' },
            step > 0 && round === 1
              ? h('button', { type: 'button', class: 'link', onclick: () => resetClimb(1) }, '↺ מהתחלה')
              : h('span'),
            h('button', {
              type: 'button', class: 'primary big',
              onclick: () => advanceStep(),
            }, remaining > 0 ? '✅ קראתי! הוסיפו מילה ◀' : '🏁 קראתי את כל המשפט!'))));
    }
    draw();
  }

  // ----- GAME 10: Authentic Story Sentences (משפטים אמיתיים מתוך הטקסט בלבד – השלמה + סידור משפט!) -----
  function renderSentences() {
    const exercises = buildRealSentenceExercises(shuffle(activeWords), { difficulty: currentDifficulty });
    if (!exercises.length) { launch('builder'); return; }
    let idx = 0;
    let livePoints = 0;
    const results = [];

    function runStep() {
      const ex = exercises[idx];
      let firstTry = true;
      let solved = false;
      const triedWrong = new Set();
      const chosen = []; // for 'scramble'
      let feedback = null;

      function draw() {
        const header = studioHeader('sentences', idx, exercises.length, livePoints);

        if (ex.kind === 'scramble') {
          const tray = h('div', { class: `pw-tray pw-sent-tray${feedback && !feedback.ok ? ' shake' : ''}${solved ? ' ok' : ''}`, dir: 'rtl' },
            ex.tokens.map((_, slotIdx) => {
              const tile = chosen[slotIdx];
              if (!tile) return h('span', { class: 'pw-slot empty' }, slotIdx + 1);
              return h('button', {
                type: 'button', class: `pw-slot filled pw-sent-slot${tile.isTarget ? ' target' : ''}`, disabled: solved,
                onclick: () => { chosen.splice(slotIdx, 1); feedback = null; draw(); },
              }, tile.text);
            }));

          const pool = h('div', { class: 'pw-tile-pool', dir: 'rtl' },
            ex.scrambled.map((tile) => {
              const used = chosen.some((c) => c.id === tile.id);
              return h('button', {
                type: 'button',
                class: `pw-tile pw-sent-tile${tile.isTarget ? ' target' : ''}${used ? ' used' : ''}`,
                disabled: used || solved,
                onclick: () => {
                  chosen.push(tile);
                  feedback = null;
                  if (chosen.length === ex.tokens.length) {
                    const built = chosen.map((c) => c.text).join(' ');
                    if (built === ex.sentence) {
                      solved = true;
                      livePoints += 25;
                      results.push({ word_id: ex.wordId, correct: true, first_try: firstTry });
                      feedback = { ok: true, msg: `📖 מצוין! "${ex.sentence}" (+${isChallenge() ? 50 : 25} נק׳)` };
                      speakHebrew(ex.sentence);
                    } else {
                      firstTry = false;
                      feedback = { ok: false, msg: `כמעט! המילה הראשונה במשפט היא "${ex.tokens[0]}". לחצו על מילה כדי להחזיר.` };
                    }
                  }
                  draw();
                },
              }, tile.text);
            }));

          root.replaceChildren(
            header,
            h('div', { class: 'pw-game-card' },
              h('div', { class: 'pw-clue-pill' }, '📖 משפט מתוך הטקסט שקראת'),
              h('p', { class: 'pw-prompt' }, 'סדרו את המילים למשפט הנכון וקראו אותו בקול:'),
              canSpeakHebrew() && !isChallenge() ? h('button', { type: 'button', class: 'pw-speak-btn', onclick: () => speakHebrew(ex.sentence) }, '🔊 לשמוע את המשפט') : null,
              tray,
              pool,
              feedback ? h('div', { class: `pw-feedback ${feedback.ok ? 'ok' : 'try'}` }, feedback.msg) : null,
              h('div', { class: 'row spread pw-studio-foot' },
                solved ? h('span') : (chosen.length ? h('button', { type: 'button', class: 'link', onclick: () => { chosen.length = 0; feedback = null; draw(); } }, '↺ ניקוי') : h('span')),
                solved ? h('button', {
                  type: 'button', class: 'primary big',
                  onclick: () => {
                    if (idx < exercises.length - 1) { idx++; runStep(); }
                    else finishRound('sentences', results);
                  },
                }, idx < exercises.length - 1 ? 'למשפט הבא ←' : 'סיום ואיסוף נקודות ⭐') : null)));
          return;
        }

        // kind === 'cloze': Real story sentence with blank for the target word.
        root.replaceChildren(
          header,
          h('div', { class: 'pw-game-card' },
            h('div', { class: 'pw-clue-pill' }, '📖 משפט מתוך הטקסט שקראת'),
            h('p', { class: 'pw-prompt' }, 'בחרו את המילה המדויקת שמשלימה את המשפט:'),
            h('div', { class: 'pw-cloze-box', dir: 'rtl' }, solved ? ex.sentence : ex.clozeSentence),
            h('div', { class: 'pw-options pw-options-2', dir: 'rtl' }, ex.options.map((opt) => {
              const isCorrect = opt === ex.answer;
              const isWrong = triedWrong.has(opt);
              const cls = ['pw-opt pw-opt-word', solved && isCorrect ? 'ok' : '', isWrong ? 'wrong' : ''].filter(Boolean).join(' ');
              return h('button', {
                type: 'button', class: cls, disabled: solved || isWrong,
                onclick: () => {
                  if (isCorrect) {
                    solved = true;
                    livePoints += 25;
                    results.push({ word_id: ex.wordId, correct: true, first_try: firstTry });
                    speakHebrew(ex.sentence);
                  } else {
                    firstTry = false;
                    triedWrong.add(opt);
                  }
                  draw();
                },
              }, opt);
            })),
            triedWrong.size && !solved ? h('div', { class: 'pw-feedback try' }, 'שימו לב לניקוד ולמשמעות המשפט!') : null,
            solved ? h('div', { class: 'pw-feedback ok' }, `📖 בול! "${ex.sentence}" (+${isChallenge() ? 50 : 25} נק׳)`) : null,
            solved ? h('div', { class: 'row center-row pw-studio-foot' },
              h('button', {
                type: 'button', class: 'primary big',
                onclick: () => {
                  if (idx < exercises.length - 1) { idx++; runStep(); }
                  else finishRound('sentences', results);
                },
              }, idx < exercises.length - 1 ? 'למשפט הבא ←' : 'סיום ואיסוף נקודות ⭐')) : null));
      }
      draw();
    }
    runStep();
  }

  launch(initialGame, initialWordId);
}

// ---------- Teacher Flow: Select 3–5 Words from a Reading Check (keeps exact real sentence from text!) ----------

const REASON_LABELS = { word: 'שגיאת מילה', vowel: 'שגיאת תנועה/אות', phrase: 'צירוף', text: '⭐ מילה קבועה מהטקסט' };

export async function openWordPickerModal({
  student, readings = [], initialReading = null, initialText = null,
  existingWords = [], api, openModal, closeModal, toast, onSaved,
}) {
  const markedReadings = readings.filter((r) => r.text_id && r.reading_marks);
  const textCache = new Map();
  if (initialText) textCache.set(initialText.id, initialText);

  let libraryTexts = [];
  api('GET', '/api/texts').then(({ texts }) => {
    libraryTexts = (texts || []).filter((t) => t.active && t.practice_words?.length);
    render();
  }).catch(() => {});

  let currentReading = initialReading || markedReadings[0] || null;
  let candidates = [];
  let textStdWords = [];
  const selected = new Map(); // plain -> { word, focus_cluster, teacher_tip, context_sentence, reasons }
  let replaceActive = existingWords.some((w) => w.status === 'active');
  const errBox = h('p', { class: 'error', hidden: true, role: 'alert' });

  const container = h('div', { class: 'grid pw-picker' });
  openModal(container);

  async function loadCandidatesFor(reading) {
    currentReading = reading;
    candidates = [];
    textStdWords = [];
    if (!reading?.text_id) { render(); return; }
    let text = textCache.get(reading.text_id);
    if (!text) {
      container.replaceChildren(h('h2', {}, `✨ בחירת מילים לאימון – ${student.first_name}`), h('p', { class: 'muted' }, 'טוען מילים מהבדיקה…'));
      try {
        text = (await api('GET', `/api/texts/${reading.text_id}`)).text;
        textCache.set(text.id, text);
      } catch (e) {
        errBox.textContent = e.message; errBox.hidden = false;
      }
    }
    if (text) {
      candidates = reading.reading_marks ? extractMarkedWords(text.content, reading.reading_marks) : [];
      textStdWords = (text.practice_words || []).map((w) => ({
        word: cleanHebrewWord(typeof w === 'string' ? w : w.word),
        plain: stripNikud(cleanHebrewWord(typeof w === 'string' ? w : w.word)),
        contextSentence: typeof w === 'string' ? '' : (w.context_sentence || ''),
      })).filter((w) => w.word);

      if (!selected.size) {
        for (const c of candidates.slice(0, 5)) {
          selected.set(c.plain, {
            word: c.word, focus_cluster: c.focusCluster, teacher_tip: '',
            context_sentence: c.contextSentence || '', reasons: c.reasons,
          });
        }
        for (const sw of textStdWords) {
          if (selected.size >= 10) break;
          if (!selected.has(sw.plain)) {
            selected.set(sw.plain, {
              word: sw.word, focus_cluster: null, teacher_tip: '',
              context_sentence: sw.contextSentence, reasons: ['text'],
            });
          }
        }
      }
    }
    render();
  }

  function addManualWord(raw) {
    const cleaned = cleanHebrewWord(raw);
    if (!cleaned) return false;
    const info = analyzeWord(cleaned);
    if (selected.size >= 10 && !selected.has(info.plain)) {
      errBox.textContent = 'אפשר לשלוח עד 10 מילים יחד (מומלץ 3–5 מילים ממוקדות)';
      errBox.hidden = false;
      return false;
    }
    selected.set(info.plain, { word: info.word, focus_cluster: null, teacher_tip: '', context_sentence: '', reasons: [] });
    errBox.hidden = true;
    render();
    return true;
  }

  function render() {
    const count = selected.size;
    const manualInput = h('input', {
      type: 'text', dir: 'rtl', maxLength: 60,
      placeholder: 'הקלדה או הדבקה של מילה מנוקדת (לדוגמה: הַחֲבֵרִים)…',
      'aria-label': 'הוספת מילה ידנית',
    });
    const addManualBtn = h('button', {
      type: 'button',
      onclick: () => { if (addManualWord(manualInput.value)) manualInput.value = ''; },
    }, '+ הוספה');
    manualInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (addManualWord(manualInput.value)) manualInput.value = ''; }
    });

    const readingSelect = markedReadings.length > 1 ? h('label', {}, 'בדיקת קריאה לשליפת מילים שגויות',
      h('select', {
        onchange: (e) => {
          const r = markedReadings.find((x) => String(x.id) === e.target.value);
          selected.clear();
          if (r) loadCandidatesFor(r);
        },
      }, markedReadings.map((r) => h('option', { value: r.id, selected: currentReading && r.id === currentReading.id },
        `${r.read_on} · ${r.book_title || 'טקסט'} (${r.errors ?? 0} שגיאות)`)))) : null;

    const candidatesBox = candidates.length ? h('div', { class: 'pw-cand-box' },
      h('div', { class: 'small muted' }, 'מילים שסומנו בבדיקה – לוחצים כדי לבחור או לבטל (מומלץ 3–5 מילים):'),
      h('div', { class: 'pw-cand-chips', dir: 'rtl' }, candidates.map((c) => {
        const isOn = selected.has(c.plain);
        return h('button', {
          type: 'button',
          class: `pw-cand-chip${isOn ? ' on' : ''}`,
          onclick: () => {
            if (isOn) selected.delete(c.plain);
            else if (selected.size < 10) {
              selected.set(c.plain, {
                word: c.word, focus_cluster: c.focusCluster, teacher_tip: '',
                context_sentence: c.contextSentence || '', reasons: c.reasons,
              });
            }
            errBox.hidden = true;
            render();
          },
        },
        h('span', { class: 'pw-cand-word' }, c.word),
        h('span', { class: 'pw-cand-tag' }, c.reasons.map((r) => REASON_LABELS[r]).join(' · ')));
      })))
      : (currentReading
        ? h('p', { class: 'muted small' }, 'לא סומנו מילים שגויות בבדיקה הזו. אפשר להוסיף מילים לאימון באופן ידני למטה.')
        : h('p', { class: 'muted small' }, 'עוד אין בדיקה מטקסט ספרייה עם סימונים. אפשר להוסיף כאן מילים מנוקדות ידנית לאימון!'));

    const stdWordsBox = textStdWords.length ? h('div', { class: 'pw-cand-box' },
      h('div', { class: 'small muted' }, '⭐ מילות אימון קבועות של הטקסט – לוחצים כדי לבחור או לבטל:'),
      h('div', { class: 'pw-cand-chips', dir: 'rtl' }, textStdWords.map((sw) => {
        const isOn = selected.has(sw.plain);
        return h('button', {
          type: 'button',
          class: `pw-cand-chip pw-cand-std${isOn ? ' on' : ''}`,
          onclick: () => {
            if (isOn) selected.delete(sw.plain);
            else if (selected.size < 10) {
              selected.set(sw.plain, {
                word: sw.word, focus_cluster: null, teacher_tip: '',
                context_sentence: sw.contextSentence, reasons: ['text'],
              });
            }
            errBox.hidden = true;
            render();
          },
        },
        h('span', { class: 'pw-cand-word' }, sw.word),
        h('span', { class: 'pw-cand-tag' }, '⭐ קבועה בטקסט'));
      }))) : null;

    const libraryPicker = libraryTexts.length ? (() => {
      const sel = h('select', { 'aria-label': 'ייבוא מילות אימון מטקסט' },
        h('option', { value: '' }, '⭐ הוספת מילות אימון קבועות מטקסט בספרייה…'),
        libraryTexts.map((t) => h('option', { value: t.id }, `${t.title} (${t.practice_words.length} מילים)`)));
      sel.addEventListener('change', () => {
        const t = libraryTexts.find((x) => String(x.id) === sel.value);
        if (!t) return;
        for (const item of t.practice_words) {
          if (selected.size >= 10) break;
          const w = cleanHebrewWord(typeof item === 'string' ? item : item.word);
          const p = stripNikud(w);
          if (w && !selected.has(p)) {
            selected.set(p, {
              word: w, focus_cluster: null, teacher_tip: '',
              context_sentence: typeof item === 'string' ? '' : (item.context_sentence || ''),
              reasons: ['text'],
            });
          }
        }
        sel.value = '';
        render();
      });
      return sel;
    })() : null;

    const selectedList = count ? h('div', { class: 'pw-selected-list' },
      h('div', { class: 'row spread' },
        h('strong', {}, `נבחרו ${count} מילים לאימון`),
        h('span', { class: `badge ${count >= 3 && count <= 5 ? 'ok' : ''}` }, count >= 3 && count <= 5 ? 'טווח מומלץ (3–5) ✓' : 'מומלץ 3–5 מילים')),
      [...selected.entries()].map(([plain, item]) => {
        const info = analyzeWord(item.word, { focusCluster: item.focus_cluster });
        return h('div', { class: 'pw-sel-row' },
          h('div', { class: 'row spread' },
            h('div', { class: 'pw-sel-word-wrap' },
              h('input', {
                class: 'pw-sel-word-input', dir: 'rtl', value: item.word, 'aria-label': 'מילה לאימון',
                onchange: (e) => { item.word = e.target.value.trim() || item.word; render(); },
              }),
              h('span', { class: 'small muted' }, info.syllables.join(' · '))),
            h('button', { type: 'button', class: 'link danger', onclick: () => { selected.delete(plain); render(); } }, 'הסרה')),
          h('input', {
            class: 'pw-sentence-input', dir: 'rtl', maxLength: 260, value: item.context_sentence,
            placeholder: '📖 משפט אמיתי מהטקסט (לא חובה – מפעיל את משחק "משפטים מהסיפור")',
            'aria-label': 'משפט מהטקסט',
            oninput: (e) => { item.context_sentence = e.target.value; },
          }));
      })) : null;

    const replaceToggle = existingWords.some((w) => w.status === 'active') ? h('label', { class: 'row small' },
      h('input', { type: 'checkbox', checked: replaceActive, onchange: (e) => { replaceActive = e.target.checked; } }),
      'להחליף את המילים הפעילות הקודמות (כדי שיישארו רק המילים מהסט החדש)') : null;

    const saveBtn = h('button', {
      type: 'button', class: 'primary', disabled: count === 0,
      onclick: async () => {
        saveBtn.disabled = true;
        errBox.hidden = true;
        try {
          const payload = {
            reading_id: currentReading?.id || null,
            replace_active: replaceActive,
            words: [...selected.values()].map((w) => ({
              word: w.word,
              focus_cluster: w.focus_cluster,
              teacher_tip: w.teacher_tip || null,
              context_sentence: w.context_sentence || null,
            })),
          };
          const res = await api('POST', `/api/students/${student.id}/practice-words`, payload);
          closeModal();
          toast(`נשלחו ${count} מילים לאימון לכרטיס של ${student.first_name} ✨`);
          onSaved?.(res.practice);
        } catch (ex) {
          errBox.textContent = ex.message || 'השמירה נכשלה';
          errBox.hidden = false;
          saveBtn.disabled = false;
        }
      },
    }, `שליחת ${count} מילים לכרטיס של ${student.first_name} ✨`);

    mount(container,
      h('h2', {}, `✨ בחירת מילים לאימון – ${student.first_name}`),
      h('p', { class: 'muted small' }, 'המילים יוצגו בכרטיס התלמיד/ה עם מגוון משחקי דיוק, זיכרון, שטף מהיר ומשפטים מתוך הסיפור.'),
      readingSelect,
      candidatesBox,
      stdWordsBox,
      libraryPicker,
      h('div', { class: 'row pw-manual-row' }, manualInput, addManualBtn),
      selectedList,
      replaceToggle,
      errBox,
      h('div', { class: 'row' }, saveBtn, h('button', { type: 'button', onclick: closeModal }, 'ביטול')));
  }

  await loadCandidatesFor(currentReading);
}

// ---------- Teacher Flow: Pick a Central Pyramid Sentence for a Student ----------

export async function openPyramidPickerModal({
  student, readings = [], currentSentence = null, api, openModal, closeModal, toast, onSaved,
}) {
  const textCache = new Map();
  const readTextIds = [...new Set(readings.map((r) => r.text_id).filter(Boolean))];
  let allTexts = [];
  let selectedTextId = readTextIds[0] || null;
  let sentenceValue = currentSentence || '';
  const errBox = h('p', { class: 'error', hidden: true, role: 'alert' });

  const container = h('div', { class: 'grid pw-picker' });
  openModal(container);

  async function ensureText(id) {
    if (!id) return null;
    if (textCache.has(id)) return textCache.get(id);
    try {
      const { text } = await api('GET', `/api/texts/${id}`);
      textCache.set(id, text);
      return text;
    } catch { return null; }
  }

  container.replaceChildren(h('h2', {}, `🔺 משפט מרכזי לפירמידה – ${student.first_name}`), h('p', { class: 'muted' }, 'טוען טקסטים…'));
  try {
    const [{ texts }] = await Promise.all([
      api('GET', '/api/texts'),
      ...readTextIds.slice(0, 3).map(ensureText),
    ]);
    allTexts = (texts || []).filter((t) => t.active || readTextIds.includes(t.id));
    if (!selectedTextId && allTexts.length) selectedTextId = allTexts[0].id;
    if (selectedTextId) await ensureText(selectedTextId);
  } catch (e) {
    errBox.textContent = e.message; errBox.hidden = false;
  }

  function render() {
    const curText = selectedTextId ? textCache.get(selectedTextId) : null;
    const extracted = curText ? extractSentences(curText.content) : [];

    const textSelect = allTexts.length ? h('label', {}, 'בחירת טקסט לשליפת משפט מרכזי',
      h('select', {
        onchange: async (e) => {
          selectedTextId = e.target.value ? Number(e.target.value) : null;
          if (selectedTextId) await ensureText(selectedTextId);
          render();
        },
      }, allTexts.map((t) => h('option', { value: t.id, selected: t.id === selectedTextId },
        `${t.title}${readTextIds.includes(t.id) ? ' (נקרא ע״י התלמיד/ה)' : ''}${t.pyramid_sentence ? ' · 🔺' : ''}`)))) : null;

    const sentencesBox = extracted.length ? h('div', { class: 'pw-pyr-pick-list', dir: 'rtl' },
      h('div', { class: 'small muted' }, 'לחצו על משפט אחד מרכזי מהטקסט:'),
      extracted.map((item) => {
        const isOn = sentenceValue.trim() === item.sentence;
        const isTextDefault = curText?.pyramid_sentence === item.sentence;
        return h('button', {
          type: 'button',
          class: `pw-pyr-pick-item${isOn ? ' on' : ''}`,
          onclick: () => { sentenceValue = item.sentence; errBox.hidden = true; render(); },
        },
        h('span', { class: 'pw-pyr-pick-text' }, item.sentence),
        h('span', { class: 'pw-cand-tag' }, `${item.wordCount} מילים${isTextDefault ? ' · ⭐ מומלץ לטקסט' : ''}`));
      })) : (curText ? h('p', { class: 'muted small' }, 'לא נמצאו משפטים בני 3 מילים ומעלה בטקסט הזה.') : null);

    const input = h('input', {
      type: 'text', class: 'pw-sentence-input', dir: 'rtl', maxLength: 260, value: sentenceValue,
      placeholder: 'משפט אחד מרכזי מנוקד מהטקסט (לפחות 3 מילים)…',
      'aria-label': 'משפט לפירמידה',
      oninput: (e) => { sentenceValue = e.target.value; },
    });

    const saveBtn = h('button', {
      type: 'button', class: 'primary',
      onclick: async () => {
        saveBtn.disabled = true;
        errBox.hidden = true;
        try {
          const res = await api('PUT', `/api/students/${student.id}/pyramid-sentence`, {
            pyramid_sentence: sentenceValue.trim() || null,
          });
          closeModal();
          toast(res.pyramid_sentence ? `משפט הפירמידה נשמר לכרטיס של ${student.first_name} 🔺` : 'הוסר המשפט המותאם (יחזור לברירת המחדל מהטקסט)');
          onSaved?.(res.practice);
        } catch (ex) {
          errBox.textContent = ex.message || 'השמירה נכשלה';
          errBox.hidden = false;
          saveBtn.disabled = false;
        }
      },
    }, sentenceValue.trim() ? 'שמירת משפט הפירמידה 🔺' : 'איפוס לברירת המחדל מהטקסט');

    mount(container,
      h('h2', {}, `🔺 משפט מרכזי לפירמידה – ${student.first_name}`),
      h('p', { class: 'muted small' }, 'בוחרים משפט אחד מרכזי מתוך הטקסט כדי שהתלמיד/ה יתרגלו קריאה שלו בפירמידה – מילה אחרי מילה עד לשטף מלא.'),
      textSelect,
      sentencesBox,
      h('label', {}, 'המשפט שנבחר (אפשר גם לערוך או לנקות)', input),
      errBox,
      h('div', { class: 'row' },
        saveBtn,
        sentenceValue.trim() ? h('button', { type: 'button', class: 'link danger', onclick: () => { sentenceValue = ''; render(); } }, 'ניקוי') : null,
        h('button', { type: 'button', onclick: closeModal }, 'ביטול')));
  }
  render();
}
