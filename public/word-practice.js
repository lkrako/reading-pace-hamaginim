// Personalized "Words for Practice" studio: vocalized flashcards, Pyramid Sentences,
// hardened morphological games (distractors + active affix application), Rapid Flash,
// Repeated-Reading Fluency Grid with personal records, Challenge Mode (x2 points),
// and the teacher word-selection modal with sentence context.

import {
  analyzeWord, extractMarkedWords, rankForPoints,
  buildWordPuzzles, buildPatternQuestions, generateLookalikes,
  buildPyramidExercise, buildFluencyGrid, shuffle, cleanHebrewWord,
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

function renderMorphWord(info, { mode = 'morph', activeSyl = -1, onTapSyl } = {}) {
  if (mode === 'plain') {
    return h('div', { class: 'pw-word-hero', dir: 'rtl' }, info.word);
  }
  if (mode === 'syllables') {
    return h('div', { class: 'pw-syl-row', dir: 'rtl' },
      info.syllables.map((syl, idx) => h('button', {
        type: 'button',
        class: `pw-syl-chip${activeSyl === idx ? ' active' : ''}`,
        onclick: () => onTapSyl?.(idx, syl),
      }, syl)));
  }
  const partsEl = h('div', { class: 'pw-word-hero pw-morph-word', dir: 'rtl' });
  let clusterOffset = 0;
  for (const part of info.parts) {
    const span = h('span', { class: `pw-part pw-part-${part.role}` });
    let consumed = '';
    let idx = clusterOffset;
    while (idx < info.clusters.length && consumed.length < part.text.length) {
      const cl = info.clusters[idx];
      consumed += cl.text;
      if (info.focusInfo && info.focusInfo.index === idx) {
        span.append(h('span', { class: 'pw-focus-cluster', title: info.focusInfo.hint }, cl.text));
      } else {
        span.append(cl.text);
      }
      idx++;
    }
    clusterOffset = idx;
    partsEl.append(span);
  }
  return partsEl;
}

function morphLegend(info) {
  if (!info.prefix && !info.suffix && !info.focusInfo) return null;
  return h('div', { class: 'pw-legend' },
    info.prefix ? h('span', { class: 'pw-leg-item pw-leg-prefix' }, `תחילית: ${info.prefix.short}`) : null,
    h('span', { class: 'pw-leg-item pw-leg-base' }, `בסיס: ${info.base}`),
    info.suffix ? h('span', { class: 'pw-leg-item pw-leg-suffix' }, `סיומת: ${info.suffix.short}`) : null,
    info.focusInfo ? h('span', { class: 'pw-leg-item pw-leg-focus' }, `דגש תנועה: ${info.focusInfo.text}`) : null);
}

export const GAME_META = [
  { key: 'cards', icon: '🃏', short: 'כרטיסיות', title: 'כרטיסיות מנוקדות', sub: 'הברות, מוספיות וסוד המילה', reward: 5, unit: 'למילה', scales: false },
  { key: 'pyramid', icon: '🔺', short: 'פירמידה', title: 'משפטי פירמידה', sub: 'המילה בתחילת המשפט + מילה בכל שורה', reward: 25, unit: 'לפירמידה', scales: true },
  { key: 'builder', icon: '🧩', short: 'בנאי', title: 'בנאי המילים', sub: 'מרכיבים מילה ומתגברים על מסיחים', reward: 15, unit: 'למילה', scales: true },
  { key: 'patterns', icon: '🔍', short: 'מוספיות', title: 'בלש המוספיות', sub: 'יישום כללי לשון על מילים חדשות', reward: 20, unit: 'לשאלה', scales: true },
  { key: 'flash', icon: '⚡', short: 'בזק', title: 'קריאת בזק', sub: 'זיהוי מהיר בין מילים כמעט זהות', reward: 20, unit: 'למילה', scales: true },
  { key: 'fluency_grid', icon: '⏱️', short: 'לוח שטף', title: 'לוח שטף מהיר', sub: 'קריאה חוזרת עם שעון ושבירת שיא', reward: 30, unit: 'לסיבוב', scales: true },
];

// ---------- Student Card Section (/p/<token>) ----------

export function practiceStationCard({ student, practice, onStart }) {
  const words = practice?.words || [];
  const activeWords = words.filter((w) => w.status === 'active');
  const masteredWords = words.filter((w) => w.status === 'mastered');
  const stats = practice?.stats || { points: 0, sessions: 0 };

  if (!activeWords.length && !masteredWords.length) return null;

  let difficulty = 'normal';
  const section = h('section', { class: 'fam-card pw-station' });

  function render() {
    const isChallenge = difficulty === 'challenge';
    section.classList.toggle('is-challenge', isChallenge);

    const diffToggle = activeWords.length ? h('div', { class: 'pw-diff-bar' },
      h('span', { class: 'small muted' }, 'רמת קושי:'),
      h('div', { class: 'pw-diff-switch', role: 'radiogroup', 'aria-label': 'רמת קושי' },
        h('button', {
          type: 'button', role: 'radio', 'aria-checked': String(!isChallenge),
          class: !isChallenge ? 'on' : '',
          onclick: () => { difficulty = 'normal'; render(); },
        }, '⭐ רגיל'),
        h('button', {
          type: 'button', role: 'radio', 'aria-checked': String(isChallenge),
          class: isChallenge ? 'on challenge' : 'challenge',
          onclick: () => { difficulty = 'challenge'; render(); },
        }, '🔥 מאתגר (×2 נקודות!)')),
    ) : null;

    const deck = h('div', { class: 'pw-deck', dir: 'rtl' },
      activeWords.map((w) => h('button', {
        type: 'button',
        class: `pw-word-pill${w.mastery >= 3 ? ' is-mastered' : ''}`,
        onclick: () => onStart('cards', w.id, difficulty),
      },
      h('span', { class: 'pw-word-pill-text' }, w.word),
      starsBar(w.mastery))));

    const gamesGrid = activeWords.length ? h('div', { class: 'pw-games-grid' },
      GAME_META.map((gm) => {
        const mult = isChallenge && gm.scales ? 2 : 1;
        const pts = gm.reward * mult;
        return h('button', {
          type: 'button',
          class: `pw-game-tile pw-game-${gm.key}${isChallenge && gm.scales ? ' challenge' : ''}`,
          onclick: () => onStart(gm.key, null, difficulty),
        },
        h('span', { class: 'pw-game-icon', 'aria-hidden': 'true' }, gm.icon),
        h('span', { class: 'pw-game-body' },
          h('strong', {}, gm.title),
          h('span', { class: 'pw-game-sub' }, gm.sub),
          h('span', { class: 'pw-game-reward' }, `+${pts} נק׳ ${gm.unit}${mult === 2 ? ' · 🔥×2' : ''}`)));
      })) : null;

    const recordsLine = (stats.best_grid_ms || stats.best_pyramid_ms) ? h('div', { class: 'pw-records small' },
      stats.best_grid_ms ? h('span', { class: 'pw-rec-pill' }, `⏱️ שיא לוח שטף: ${fmtSec(stats.best_grid_ms)}`) : null,
      stats.best_pyramid_ms ? h('span', { class: 'pw-rec-pill' }, `🔺 שיא פירמידה: ${fmtSec(stats.best_pyramid_ms)}`) : null) : null;

    const masteredShelf = masteredWords.length ? h('details', { class: 'pw-mastered-shelf' },
      h('summary', {}, `🏆 מילים ש${student.first_name} כבר ${g(student, 'שלט', 'שלטה', 'שלט/ה')} בהן (${masteredWords.length})`),
      h('div', { class: 'pw-deck', dir: 'rtl' }, masteredWords.map((w) => h('span', { class: 'pw-word-pill is-mastered static' },
        h('span', { class: 'pw-word-pill-text' }, w.word), starsBar(3))))) : null;

    section.replaceChildren(
      h('div', { class: 'row spread' },
        h('h2', {}, `✨ מילים לאימון של ${student.first_name}`),
        activeWords.length ? h('span', { class: 'pill' }, `${activeWords.length} מילים לאימון`) : null),
      rankBanner(stats.points, student.gender),
      recordsLine,
      activeWords.length ? [
        h('p', { class: 'muted small pw-intro' },
          `הצוות בחר עבור ${student.first_name} מילים מאתגרות מהקריאה. בוחרים רמת קושי ופעילות – מכרטיסיות ומשפטי פירמידה ועד משחקי תבניות ולוח שטף מהיר!`),
        diffToggle,
        deck,
        gamesGrid,
      ] : h('p', { class: 'muted small' }, 'כל המילים מהסבב האחרון הושלמו! כל הכבוד 🏆'),
      masteredShelf);
  }
  render();
  return section;
}

// ---------- Interactive Practice Studio Modal (6 Activities) ----------

export function openPracticeStudio({
  student, practice, initialGame = 'cards', initialWordId = null, difficulty = 'normal',
  submitPractice, onUpdated, openModal, closeModal, toast,
}) {
  const activeWords = (practice?.words || []).filter((w) => w.status === 'active');
  if (!activeWords.length) {
    toast('אין כרגע מילים פעילות לאימון');
    return;
  }
  const prevPoints = practice?.stats?.points || 0;
  let currentDifficulty = difficulty === 'challenge' ? 'challenge' : 'normal';
  const isChallenge = () => currentDifficulty === 'challenge';
  let activeTimer = null;
  let activeInterval = null;
  const clearTimers = () => {
    if (activeTimer) { clearTimeout(activeTimer); activeTimer = null; }
    if (activeInterval) { clearInterval(activeInterval); activeInterval = null; }
  };

  const root = h('div', { class: 'pw-studio' });
  openModal(root);

  const modalEl = root.closest('dialog');
  if (modalEl) modalEl.addEventListener('close', clearTimers, { once: true });

  function launch(gameKey, startWordId = null) {
    clearTimers();
    if (gameKey === 'cards') renderCards(startWordId);
    else if (gameKey === 'pyramid') renderPyramid();
    else if (gameKey === 'builder') renderBuilder();
    else if (gameKey === 'patterns') renderPatterns();
    else if (gameKey === 'flash') renderFlash();
    else if (gameKey === 'fluency_grid') renderFluencyGrid();
  }

  function studioHeader(gameKey, stepIndex, totalSteps, livePoints) {
    const meta = GAME_META.find((m) => m.key === gameKey);
    const bar = h('span');
    bar.style.setProperty('width', `${Math.round(((stepIndex + 1) / Math.max(1, totalSteps)) * 100)}%`);
    const mult = isChallenge() && meta.scales ? 2 : 1;

    const activityNav = h('div', { class: 'pw-studio-nav', role: 'tablist', 'aria-label': 'בחירת פעילות' },
      GAME_META.map((gm) => h('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': String(gm.key === gameKey),
        class: gm.key === gameKey ? 'on' : '',
        onclick: () => { if (gm.key !== gameKey) launch(gm.key); },
      }, `${gm.icon} ${gm.short}`)));

    const diffSwitch = h('div', { class: 'pw-diff-switch pw-diff-compact', role: 'radiogroup', 'aria-label': 'רמת קושי' },
      h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(!isChallenge()),
        class: !isChallenge() ? 'on' : '',
        onclick: () => { if (isChallenge()) { currentDifficulty = 'normal'; launch(gameKey); } },
      }, '⭐ רגיל'),
      h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(isChallenge()),
        class: isChallenge() ? 'on challenge' : 'challenge',
        onclick: () => { if (!isChallenge()) { currentDifficulty = 'challenge'; launch(gameKey); } },
      }, '🔥 מאתגר ×2'));

    return h('div', { class: 'pw-studio-head' },
      h('div', { class: 'row spread' },
        h('div', { class: 'pw-studio-title' },
          h('span', {}, meta.icon),
          h('strong', {}, meta.title)),
        h('div', { class: 'row' },
          diffSwitch,
          h('span', { class: 'pw-live-pts' }, `⭐ +${livePoints * mult}`),
          h('button', { type: 'button', class: 'pw-close', 'aria-label': 'סגירה', onclick: () => { clearTimers(); closeModal(); } }, '✕'))),
      activityNav,
      h('div', { class: 'pw-step-meta' },
        h('span', { class: 'small muted' }, `שלב ${stepIndex + 1} מתוך ${totalSteps}`),
        h('div', { class: 'pw-step-bar' }, bar)));
  }

  async function finishRound(gameKey, results, extra = {}) {
    clearTimers();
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

    const order = ['cards', 'pyramid', 'builder', 'patterns', 'flash', 'fluency_grid'];
    const nextGameKey = order[(order.indexOf(gameKey) + 1) % order.length];
    const nextMeta = GAME_META.find((m) => m.key === nextGameKey);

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
      h('p', { class: 'muted' }, extra.summaryText || (gameKey === 'cards'
        ? `תרגלת ${correctCount} כרטיסיות מנוקדות!`
        : `הצלחת ${correctCount} מתוך ${results.length} שלבים!`)),
      rankBanner(newPoints, student.gender),
      h('div', { class: 'pw-summary-words', dir: 'rtl' },
        updatedWords.map((w) => h('span', { class: 'pw-word-pill static' },
          h('span', { class: 'pw-word-pill-text' }, w.word), starsBar(w.mastery)))),
      h('div', { class: 'row center-row pw-finish-actions' },
        h('button', {
          type: 'button', class: 'primary big',
          onclick: () => openPracticeStudio({
            student, practice: saved?.practice || practice, initialGame: nextGameKey, difficulty: currentDifficulty,
            submitPractice, onUpdated, openModal, closeModal, toast,
          }),
        }, `${nextMeta.icon} לפעילות הבאה: ${nextMeta.title}`),
        h('button', { type: 'button', onclick: closeModal }, 'חזרה לכרטיס'))));
  }

  // ----- ACTIVITY 1: Smart Vocalized Flashcards -----
  function renderCards(startWordId) {
    const startIdx = startWordId ? Math.max(0, activeWords.findIndex((w) => w.id === startWordId)) : 0;
    const deckWords = startIdx > 0
      ? [...activeWords.slice(startIdx), ...activeWords.slice(0, startIdx)]
      : activeWords;
    let idx = 0;
    let mode = 'morph';
    let activeSyl = -1;
    const practiced = new Set();

    function draw() {
      const entry = deckWords[idx];
      const info = analyzeWord(entry.word, {
        customSyllables: entry.syllables, focusCluster: entry.focus_cluster, teacherTip: entry.teacher_tip,
      });
      const doneCount = practiced.size;
      const modeBtn = (key, label) => h('button', {
        type: 'button', class: mode === key ? 'on' : '',
        onclick: () => { mode = key; activeSyl = -1; draw(); },
      }, label);

      const card = h('div', { class: 'pw-flashcard' },
        h('div', { class: 'pw-card-top' },
          h('div', { class: 'pw-mode-tabs', role: 'tablist' },
            modeBtn('morph', 'צבעי מוספיות'),
            modeBtn('syllables', 'הברות'),
            modeBtn('plain', 'קריאה רצופה')),
          starsBar(entry.mastery)),
        h('div', { class: 'pw-card-stage' },
          renderMorphWord(info, {
            mode,
            activeSyl,
            onTapSyl: (sIdx, syl) => { activeSyl = sIdx; speakHebrew(syl); draw(); },
          }),
          mode === 'syllables' ? h('p', { class: 'small muted center' }, 'לוחצים על כל הברה לפי הסדר וקוראים בקול') : null,
          mode === 'morph' ? morphLegend(info) : null,
          canSpeakHebrew() ? h('button', {
            type: 'button', class: 'pw-speak-btn',
            onclick: () => speakHebrew(info.word),
          }, '🔊 האזנה למילה') : null),
        h('div', { class: 'pw-secret-box' },
          h('div', { class: 'pw-secret-title' }, `💡 סוד המילה · ${info.primaryRule.label}`),
          h('p', { class: 'pw-secret-text' }, info.primaryRule.rule),
          info.focusInfo ? h('p', { class: 'pw-focus-note' }, `🎯 ${info.focusInfo.hint}`) : null,
          info.teacherTip ? h('p', { class: 'pw-teacher-note' }, `📝 טיפ מהמורה: ${info.teacherTip}`) : null,
          info.relatedWords.length ? h('div', { class: 'pw-related' },
            h('span', { class: 'small muted' }, 'מילים נוספות באותה תבנית: '),
            info.relatedWords.map((rw) => h('span', { class: 'pw-related-chip', dir: 'rtl' }, rw))) : null));

      const isLast = idx === deckWords.length - 1;
      const nextBtn = h('button', {
        type: 'button', class: 'primary big',
        onclick: () => {
          practiced.add(entry.id);
          if (!isLast) { idx++; activeSyl = -1; draw(); }
          else {
            const results = deckWords.filter((w) => practiced.has(w.id)).map((w) => ({ word_id: w.id, correct: true }));
            finishRound('cards', results);
          }
        },
      }, isLast ? '✅ קראתי שוטף – סיום ואיסוף נקודות! ⭐' : '✅ קראתי שוטף! למילה הבאה (+5⭐)');

      root.replaceChildren(
        studioHeader('cards', idx, deckWords.length, doneCount * 5),
        card,
        h('div', { class: 'row spread pw-studio-foot' },
          h('button', { type: 'button', disabled: idx === 0, onclick: () => { idx--; activeSyl = -1; draw(); } }, '▶ הקודמת'),
          nextBtn));
    }
    draw();
  }

  // ----- ACTIVITY 2: Pyramid Sentences (המילה תמיד ראשונה, +1 מילה בכל שורה, משפט חדש בכל פעם!) -----
  function renderPyramid() {
    const pool = activeWords.map((w) => w.word);
    const usedSentences = new Set();
    const exercises = activeWords.map((w) => buildPyramidExercise(w, {
      pool, difficulty: currentDifficulty, excludeSentences: usedSentences,
    }));
    let idx = 0;
    let livePoints = 0;
    let totalDurationMs = 0;
    const results = [];

    function runStep() {
      let ex = exercises[idx];
      let revealed = 1; // 1..ex.lines.length
      let phase = 'read'; // 'read' -> 'reread' -> 'check' -> 'done'
      let pass1Ms = null;
      let pass2Ms = null;
      let startedAt = Date.now();
      const clockEl = h('span', { class: 'pw-timer-badge' }, '⏱️ 0.0 שנ׳');
      const triedWrong = new Set();
      let firstTry = true;

      clearTimers();
      activeInterval = setInterval(() => {
        if (phase === 'read' || phase === 'reread') {
          clockEl.textContent = `⏱️ ${fmtSec(Date.now() - startedAt)}`;
        }
      }, 150);

      function renderLine(line, lineIdx) {
        const isCurrent = lineIdx === revealed - 1 && (phase === 'read' || phase === 'reread');
        const isDone = lineIdx < revealed - 1;
        return h('div', { class: `pw-pyr-line${isCurrent ? ' current' : ''}${isDone ? ' done' : ''}`, dir: 'rtl' },
          line.tokens.map((tok, ti) => [
            ti > 0 ? ' ' : null,
            tok.isTarget ? h('span', { class: 'pw-pyr-target' }, tok.text) : tok.text,
          ]));
      }

      function regenerateSentence() {
        const wordEntry = activeWords[idx];
        ex = buildPyramidExercise(wordEntry, {
          pool, difficulty: currentDifficulty, excludeSentences: usedSentences, forceFresh: true,
        });
        exercises[idx] = ex;
        revealed = 1;
        phase = 'read';
        pass1Ms = null;
        pass2Ms = null;
        startedAt = Date.now();
        draw();
      }

      function draw() {
        const header = studioHeader('pyramid', idx, exercises.length, livePoints);

        if (phase === 'read' || phase === 'reread') {
          const isLastLine = revealed >= ex.lines.length;
          const fullSentenceDone = phase === 'read' && pass1Ms !== null;
          root.replaceChildren(
            header,
            h('div', { class: 'pw-game-card pw-pyr-card' },
              h('div', { class: 'row spread' },
                h('div', { class: 'row' },
                  h('span', { class: 'pw-clue-pill' }, ex.fromText ? '📖 פירמידה מהטקסט' : `🔺 פירמידה למילה "${ex.word}"`),
                  h('button', { type: 'button', class: 'link small', onclick: regenerateSentence }, '🔄 משפט אחר')),
                clockEl),
              h('p', { class: 'pw-prompt' }, phase === 'reread'
                ? `🚀 סיבוב 2 מהיר! קראו את הפירמידה ברצף מהר יותר מ־${fmtSec(pass1Ms)}:`
                : 'קראו בקול מלמעלה למטה – המילה שלכם תמיד ראשונה, ובכל שורה מתווספת עוד מילה אחת:'),
              h('div', { class: 'pw-pyramid', dir: 'rtl' }, ex.lines.slice(0, revealed).map((line, i) => renderLine(line, i))),
              !isChallenge() && canSpeakHebrew() && !fullSentenceDone ? h('button', {
                type: 'button', class: 'pw-speak-btn',
                onclick: () => speakHebrew(ex.lines[revealed - 1].text),
              }, '🔊 האזנה לשורה הזו') : null,
              fullSentenceDone ? [
                h('div', { class: 'pw-feedback ok' },
                  pass2Ms !== null
                    ? (pass2Ms < pass1Ms
                      ? `🚀 וואו! שיפרת את הקצב מ־${fmtSec(pass1Ms)} ל־${fmtSec(pass2Ms)}!`
                      : `✅ קראת פעמיים ברצף! (${fmtSec(pass1Ms)} · ${fmtSec(pass2Ms)})`)
                    : `✅ קראת את כל הפירמידה ב־${fmtSec(pass1Ms)}!`),
                h('div', { class: 'row center-row' },
                  pass2Ms === null ? h('button', {
                    type: 'button',
                    onclick: () => {
                      phase = 'reread';
                      revealed = 1;
                      startedAt = Date.now();
                      draw();
                    },
                  }, '🔁 קריאה חוזרת מהירה יותר!') : null,
                  h('button', {
                    type: 'button', class: 'primary big',
                    onclick: () => {
                      clearTimers();
                      totalDurationMs += Math.min(pass1Ms, pass2Ms ?? pass1Ms);
                      phase = 'check';
                      draw();
                    },
                  }, 'לבדיקת דיוק במשפט ←')),
              ] : h('div', { class: 'row center-row' },
                h('button', {
                  type: 'button', class: 'primary big',
                  onclick: () => {
                    if (!isLastLine) { revealed++; draw(); }
                    else {
                      const elapsed = Math.max(1000, Date.now() - startedAt);
                      if (phase === 'read') { pass1Ms = elapsed; draw(); }
                      else {
                        pass2Ms = elapsed;
                        phase = 'read'; // show summary buttons with both times
                        draw();
                      }
                    }
                  },
                }, isLastLine ? '✅ סיימתי לקרוא את המשפט המלא!' : `✅ קראתי – להוסיף שורה (${revealed}/${ex.lines.length})`)),
            ));
          return;
        }

        // Phase 2: Context Cloze Verification (active accuracy check!)
        const solved = phase === 'done';
        root.replaceChildren(
          header,
          h('div', { class: 'pw-game-card' },
            h('div', { class: 'pw-clue-pill' }, '🎯 בדיקת דיוק בהקשר'),
            h('p', { class: 'pw-prompt' }, 'השלימו את המילה המדויקת שהופיעה במשפט הפירמידה (שימו לב לניקוד ולמוספיות!):'),
            h('div', { class: 'pw-cloze-box', dir: 'rtl' }, ex.cloze.sentence),
            h('div', { class: 'pw-options pw-options-2' }, ex.cloze.options.map((opt) => {
              const isCorrect = opt === ex.cloze.answer;
              const isWrong = triedWrong.has(opt);
              const cls = ['pw-opt pw-opt-word', solved && isCorrect ? 'ok' : '', isWrong ? 'wrong' : ''].filter(Boolean).join(' ');
              return h('button', {
                type: 'button', class: cls, disabled: solved || isWrong,
                onclick: () => {
                  if (isCorrect) {
                    phase = 'done';
                    livePoints += 25;
                    results.push({ word_id: ex.wordId, correct: true, first_try: firstTry });
                  } else {
                    firstTry = false;
                    triedWrong.add(opt);
                  }
                  draw();
                },
              }, opt);
            })),
            triedWrong.size && !solved ? h('div', { class: 'pw-feedback try' }, `שימו לב לניקוד ולסיומת של המילה – הכלל: ${ex.rule.label}`) : null,
            solved ? h('div', { class: 'pw-feedback ok' }, `🔺 מדויק! "${ex.sentence}" (+${isChallenge() ? 50 : 25} נק׳)`) : null,
            solved ? h('div', { class: 'row center-row pw-studio-foot' },
              h('button', {
                type: 'button', class: 'primary big',
                onclick: () => {
                  if (idx < exercises.length - 1) { idx++; runStep(); }
                  else finishRound('pyramid', results, {
                    duration_ms: Math.max(1000, Math.round(totalDurationMs)),
                    summaryText: `השלמת ${exercises.length} משפטי פירמידה בזמן כולל של ${fmtSec(totalDurationMs)}!`,
                  });
                },
              }, idx < exercises.length - 1 ? 'לפירמידה הבאה ←' : 'סיום ואיסוף נקודות ⭐')) : null));
      }
      draw();
    }
    runStep();
  }

  // ----- ACTIVITY 3: Hardened Word Builder (with Distractor Syllables!) -----
  function renderBuilder() {
    const puzzles = buildWordPuzzles(shuffle(activeWords), { difficulty: currentDifficulty });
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
            feedback = { ok: false, msg: `💡 רמז: החלק הבא הוא "${neededText}"` };
            if (chosen.length === puz.pieces.length) checkAnswer();
            else draw();
          },
        }, '💡 רמז') : null;

        root.replaceChildren(
          studioHeader('builder', idx, puzzles.length, livePoints),
          h('div', { class: 'pw-game-card' },
            h('p', { class: 'pw-prompt' }, `הרכיבו את המילה (${puz.pieces.length} חלקים) – זהירות! מסתתרים ${puz.distractors.length === 1 ? 'אריח מסיח אחד' : `${puz.distractors.length} אריחים מסיחים`} דומים:`),
            h('div', { class: 'pw-clue-pill' }, `💡 ${puz.rule.label}`),
            canSpeakHebrew() ? h('button', { type: 'button', class: 'pw-speak-btn', onclick: () => speakHebrew(puz.word) }, '🔊 לשמוע את המילה') : null,
            tray,
            pool,
            feedback ? h('div', { class: `pw-feedback ${feedback.ok ? 'ok' : 'try'}` }, feedback.msg) : null,
            solved ? h('div', { class: 'pw-solved-box' },
              h('div', { class: 'pw-word-hero', dir: 'rtl' }, puz.word),
              h('p', { class: 'small muted' }, puz.rule.rule)) : null,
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
          const pts = 15 + (firstTry ? 5 : 0);
          livePoints += pts;
          results.push({ word_id: puz.wordId, correct: true, first_try: firstTry });
          const shownPts = isChallenge() ? pts * 2 : pts;
          feedback = { ok: true, msg: firstTry ? `🎯 בול בפעם הראשונה בלי ליפול במסיח! +${shownPts} נק׳` : `✅ מעולה! הרכבת נכון (+${shownPts} נק׳)` };
          speakHebrew(puz.word);
        } else {
          firstTry = false;
          feedback = {
            ok: false,
            msg: usedDistractor
              ? '🕵️‍♂️ שימו לב! נבחר אריח מסיח עם ניקוד או סיומת שונה. לחצו עליו בשורה כדי להחזיר אותו!'
              : `כמעט! בדקו את סדר ההברות – המילה מתחילה ב"${puz.pieces[0]}".`,
          };
        }
        draw();
      }
      draw();
    }
    runStep();
  }

  // ----- ACTIVITY 4: Active Pattern & Affix Detective (יישום אקטיבי על מילים חדשות!) -----
  function renderPatterns() {
    const questions = buildPatternQuestions(shuffle(activeWords), { difficulty: currentDifficulty });
    let idx = 0;
    let livePoints = 0;
    const results = [];

    function runStep() {
      const q = questions[idx];
      const wordEntry = activeWords.find((w) => w.id === q.wordId);
      const info = analyzeWord(q.word, {
        customSyllables: wordEntry?.syllables, focusCluster: wordEntry?.focus_cluster,
      });
      const triedWrong = new Set();
      let solved = false;
      let firstTry = true;

      function draw() {
        // In Challenge Mode, show plain vocalized word first (hide color-coded hints until solved!).
        const showMorphColors = !isChallenge() || solved;
        root.replaceChildren(
          studioHeader('patterns', idx, questions.length, livePoints),
          h('div', { class: 'pw-game-card' },
            h('div', { class: 'pw-detective-word' },
              renderMorphWord(info, { mode: showMorphColors ? 'morph' : 'plain' }),
              showMorphColors ? morphLegend(info) : null),
            h('p', { class: 'pw-prompt' }, q.prompt),
            h('div', { class: `pw-options${q.kind === 'apply' || q.kind === 'transfer' ? ' pw-options-2' : ''}` }, q.options.map((opt) => {
              const isCorrect = opt === q.answer;
              const isWrong = triedWrong.has(opt);
              const cls = ['pw-opt', (q.kind === 'transfer' || q.kind === 'apply') ? 'pw-opt-word' : '',
                solved && isCorrect ? 'ok' : '', isWrong ? 'wrong' : ''].filter(Boolean).join(' ');
              return h('button', {
                type: 'button', class: cls, disabled: solved || isWrong,
                onclick: () => {
                  if (isCorrect) {
                    solved = true;
                    livePoints += 20;
                    results.push({ word_id: q.wordId, correct: true, first_try: firstTry });
                  } else {
                    firstTry = false;
                    triedWrong.add(opt);
                  }
                  draw();
                },
              }, opt);
            })),
            triedWrong.size && !solved ? h('div', { class: 'pw-feedback try' }, `💡 רמז: ${q.hint}`) : null,
            solved ? h('div', { class: 'pw-feedback ok' }, `✨ ${q.explain} (+${isChallenge() ? 40 : 20} נק׳)`) : null,
            solved ? h('div', { class: 'row center-row pw-studio-foot' },
              h('button', {
                type: 'button', class: 'primary big',
                onclick: () => {
                  if (idx < questions.length - 1) { idx++; runStep(); }
                  else finishRound('patterns', results);
                },
              }, idx < questions.length - 1 ? 'לשאלה הבאה ←' : 'סיום ואיסוף נקודות ⭐')) : null));
      }
      draw();
    }
    runStep();
  }

  // ----- ACTIVITY 5: Rapid Fluency Flash (with Challenge Speed & Minimal Pairs!) -----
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
        activeTimer = setTimeout(() => {
          phase = 'pick';
          draw();
        }, flashMs);
      }

      function draw() {
        const header = studioHeader('flash', idx, queue.length, livePoints);
        if (phase === 'show') {
          const timerBar = h('span');
          timerBar.style.setProperty('animation-duration', `${flashMs}ms`);
          root.replaceChildren(
            header,
            h('div', { class: 'pw-game-card pw-flash-stage' },
              h('p', { class: 'pw-prompt' }, isChallenge()
                ? '⚡ הבזק מהיר! שימו לב לכל נקודת ניקוד ומוספית:'
                : '👀 הביטו טוב במילה וזכרו את הניקוד והמוספיות:'),
              h('div', { class: 'pw-flash-word', dir: 'rtl' }, entry.word),
              h('div', { class: 'pw-flash-timer' }, timerBar),
              h('button', {
                type: 'button', class: 'link',
                onclick: () => { clearTimers(); phase = 'pick'; draw(); },
              }, 'ראיתי! להמשיך לבחירה ←')));
          return;
        }
        const solved = phase === 'done';
        const canPeek = !solved && (!isChallenge() || peeks < 1);
        root.replaceChildren(
          header,
          h('div', { class: 'pw-game-card' },
            streak >= 2 ? h('div', { class: 'pw-streak-tag' }, `🔥 רצף של ${streak}!`) : null,
            h('p', { class: 'pw-prompt' }, 'איזו מילה בדיוק הופיעה עכשיו? שימו לב להבדלים הקטנים בניקוד!'),
            canPeek ? h('div', { class: 'center' },
              h('button', { type: 'button', class: 'link', onclick: () => { peeks++; firstTry = false; startFlash(); } },
                isChallenge() ? '👀 הצצה אחת אחרונה' : '👀 הצצה נוספת במילה')) : null,
            h('div', { class: 'pw-options pw-options-2' }, choices.map((opt) => {
              const isCorrect = opt === entry.word;
              const isWrong = triedWrong.has(opt);
              const cls = ['pw-opt pw-opt-word', solved && isCorrect ? 'ok' : '', isWrong ? 'wrong' : ''].filter(Boolean).join(' ');
              return h('button', {
                type: 'button', class: cls, disabled: solved || isWrong,
                onclick: () => {
                  if (isCorrect) {
                    phase = 'done';
                    livePoints += 20;
                    streak = firstTry ? streak + 1 : 1;
                    results.push({ word_id: entry.id, correct: true, first_try: firstTry });
                    speakHebrew(entry.word);
                  } else {
                    firstTry = false;
                    streak = 0;
                    triedWrong.add(opt);
                  }
                  draw();
                },
              }, opt);
            })),
            triedWrong.size && !solved ? h('div', { class: 'pw-feedback try' }, 'שימו לב היטב להבדלי הניקוד והמוספיות – כמעט זהות!') : null,
            solved ? h('div', { class: 'pw-feedback ok' }, `⚡ זיהוי מדויק! "${entry.word}" (+${isChallenge() ? 40 : 20} נק׳)`) : null,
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

  // ----- ACTIVITY 6: Rapid Repeated-Reading Fluency Grid (לוח שטף מהיר + שבירת שיא!) -----
  function renderFluencyGrid() {
    const prevBestMs = practice?.stats?.best_grid_ms || null;
    let round = 1; // 1 (baseline) -> 2 (beat round 1!)
    let grid = buildFluencyGrid(activeWords, { difficulty: currentDifficulty });
    let phase = 'ready'; // 'ready' | 'running' | 'between' | 'done'
    let cursor = 0;
    let startedAt = 0;
    let round1Ms = null;
    let round2Ms = null;
    const clockEl = h('span', { class: 'pw-timer-badge' }, '⏱️ 0.0 שנ׳');

    function startClock() {
      clearTimers();
      startedAt = Date.now();
      activeInterval = setInterval(() => {
        clockEl.textContent = `⏱️ ${fmtSec(Date.now() - startedAt)}`;
      }, 100);
    }

    function advanceCell() {
      if (phase !== 'running') return;
      if (cursor < grid.length - 1) {
        cursor++;
        draw();
      } else {
        clearTimers();
        const elapsed = Math.max(1000, Date.now() - startedAt);
        if (round === 1) {
          round1Ms = elapsed;
          phase = 'between';
          draw();
        } else {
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
              ? `🚀 שיפרת מ־${fmtSec(round1Ms)} ל־${fmtSec(round2Ms)} (קצב של ${wpm} מילים בדקה)!`
              : `⏱️ השלמת שני סבבי לוח שטף! הזמן הטוב ביותר: ${fmtSec(bestNow)} (${wpm} מילים בדקה).`,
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
            h('p', { class: 'muted' }, `קצב של כ־${wpm1} מילים בדקה. עכשיו סיבוב 2 עם לוח מעורבב חדש – בואו ננסה לשבור את הזמן הזה ולזכות בבונוס שיא!`),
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
          },
          cell.word,
          cell.isTransfer ? h('span', { class: 'pw-fcell-badge' }, 'חדשה') : null);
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
            ? (isChallenge()
              ? 'קוראים את כל המילים בקול מהר ומדויק (כולל מילים חדשות מאותה תבנית!). לוחצים על כל מילה מודגשת מיד אחרי שקוראים אותה:'
              : 'לוחצים "התחלה", קוראים בקול כל מילה מודגשת ולוחצים עליה כדי לעבור למילה הבאה:')
            : `קראו בקול את המילה המודגשת ולחצו עליה (${cursor + 1}/${grid.length}):`),
          gridEl,
          h('div', { class: 'row center-row pw-studio-foot' },
            phase === 'ready'
              ? h('button', {
                type: 'button', class: 'primary big',
                onclick: () => { phase = 'running'; cursor = 0; startClock(); draw(); },
              }, '▶️ התחלת השעון!')
              : h('button', {
                type: 'button', class: 'primary big',
                onclick: () => advanceCell(),
              }, cursor < grid.length - 1 ? '✅ קראתי – למילה הבאה ◀' : '🏁 סיום הלוח!'))));
    }
    draw();
  }

  launch(initialGame, initialWordId);
}

// ---------- Teacher Flow: Select 3–5 Words from a Reading Check (with Auto Pyramid Sentences!) ----------

const REASON_LABELS = { word: 'שגיאת מילה', vowel: 'שגיאת תנועה/אות', phrase: 'צירוף' };

export async function openWordPickerModal({
  student, readings = [], initialReading = null, initialText = null,
  existingWords = [], api, openModal, closeModal, toast, onSaved,
}) {
  const markedReadings = readings.filter((r) => r.text_id && r.reading_marks);
  const textCache = new Map();
  if (initialText) textCache.set(initialText.id, initialText);

  let currentReading = initialReading || markedReadings[0] || null;
  let candidates = [];
  const selected = new Map(); // plain -> { word, focus_cluster, teacher_tip, context_sentence, reasons }
  let replaceActive = existingWords.some((w) => w.status === 'active');
  const errBox = h('p', { class: 'error', hidden: true, role: 'alert' });

  const container = h('div', { class: 'grid pw-picker' });
  openModal(container);

  async function loadCandidatesFor(reading) {
    currentReading = reading;
    candidates = [];
    if (!reading?.text_id || !reading?.reading_marks) { render(); return; }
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
      candidates = extractMarkedWords(text.content, reading.reading_marks);
      if (!selected.size) {
        for (const c of candidates.slice(0, 5)) {
          selected.set(c.plain, {
            word: c.word, focus_cluster: c.focusCluster, teacher_tip: '',
            context_sentence: c.contextSentence || '', reasons: c.reasons,
          });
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
              h('span', { class: 'small muted' }, `${info.syllables.join(' · ')} · ${info.primaryRule.label}`)),
            h('button', { type: 'button', class: 'link danger', onclick: () => { selected.delete(plain); render(); } }, 'הסרה')),
          h('input', {
            class: 'pw-sentence-input', dir: 'rtl', maxLength: 260, value: item.context_sentence,
            placeholder: '🔺 משפט לפירמידה (אוטומטי מהטקסט – אפשר לערוך או להשאיר ריק ליצירה אוטומטית)',
            'aria-label': 'משפט לפירמידה',
            oninput: (e) => { item.context_sentence = e.target.value; },
          }),
          h('input', {
            class: 'pw-tip-input', maxLength: 240, value: item.teacher_tip,
            placeholder: '📝 טיפ קצר לתלמיד/ה (לא חובה) – לדוגמה: לשים לב לסיומת ־ִים',
            oninput: (e) => { item.teacher_tip = e.target.value; },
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

    container.replaceChildren(
      h('h2', {}, `✨ בחירת מילים לאימון – ${student.first_name}`),
      h('p', { class: 'muted small' }, 'המילים יוצגו בכרטיס התלמיד/ה עם כרטיסיות מנוקדות, משפטי פירמידה, משחקי תבניות ומוספיות ולוח שטף מהיר.'),
      readingSelect,
      candidatesBox,
      h('div', { class: 'row pw-manual-row' }, manualInput, addManualBtn),
      selectedList,
      replaceToggle,
      errBox,
      h('div', { class: 'row' }, saveBtn, h('button', { type: 'button', onclick: closeModal }, 'ביטול')));
  }

  await loadCandidatesFor(currentReading);
}
