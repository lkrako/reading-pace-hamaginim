// Personalized "Words for Practice" studio: large vocalized flashcards, 4 morphological/fluency games,
// points & rank motivation, and the teacher word-selection modal.

import {
  analyzeWord, extractMarkedWords, rankForPoints,
  buildWordPuzzles, buildPatternQuestions, generateLookalikes, shuffle, cleanHebrewWord,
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
  // mode === 'morph': color-coded prefix / base / suffix + optional tricky vowel cluster highlight.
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

const GAME_META = [
  { key: 'cards', icon: '🃏', title: 'כרטיסיות מנוקדות', sub: 'הברות, מוספיות וסוד המילה', reward: '+5 נק׳ למילה' },
  { key: 'builder', icon: '🧩', title: 'בנאי המילים', sub: 'מרכיבים את המילה מחלקים', reward: '+15 נק׳ למילה' },
  { key: 'patterns', icon: '🔍', title: 'בלש התבניות', sub: 'כללי מוספיות גם למילים חדשות', reward: '+20 נק׳ לשאלה' },
  { key: 'flash', icon: '⚡', title: 'קריאת בזק', sub: 'זיהוי מהיר ומדויק של המילה', reward: '+20 נק׳ למילה' },
];

// ---------- Student Card Section (/p/<token>) ----------

export function practiceStationCard({ student, practice, onStart }) {
  const words = practice?.words || [];
  const activeWords = words.filter((w) => w.status === 'active');
  const masteredWords = words.filter((w) => w.status === 'mastered');
  const stats = practice?.stats || { points: 0, sessions: 0 };

  if (!activeWords.length && !masteredWords.length) return null;

  const deck = h('div', { class: 'pw-deck', dir: 'rtl' },
    activeWords.map((w) => h('button', {
      type: 'button',
      class: `pw-word-pill${w.mastery >= 3 ? ' is-mastered' : ''}`,
      onclick: () => onStart('cards', w.id),
    },
    h('span', { class: 'pw-word-pill-text' }, w.word),
    starsBar(w.mastery))));

  const gamesGrid = activeWords.length ? h('div', { class: 'pw-games-grid' },
    GAME_META.map((gm) => h('button', {
      type: 'button',
      class: `pw-game-tile pw-game-${gm.key}`,
      onclick: () => onStart(gm.key),
    },
    h('span', { class: 'pw-game-icon', 'aria-hidden': 'true' }, gm.icon),
    h('span', { class: 'pw-game-body' },
      h('strong', {}, gm.title),
      h('span', { class: 'pw-game-sub' }, gm.sub),
      h('span', { class: 'pw-game-reward' }, gm.reward))))) : null;

  const masteredShelf = masteredWords.length ? h('details', { class: 'pw-mastered-shelf' },
    h('summary', {}, `🏆 מילים ש${student.first_name} כבר ${g(student, 'שלט', 'שלטה', 'שלט/ה')} בהן (${masteredWords.length})`),
    h('div', { class: 'pw-deck', dir: 'rtl' }, masteredWords.map((w) => h('span', { class: 'pw-word-pill is-mastered static' },
      h('span', { class: 'pw-word-pill-text' }, w.word), starsBar(3))))) : null;

  return h('section', { class: 'fam-card pw-station' },
    h('div', { class: 'row spread' },
      h('h2', {}, `✨ מילים לאימון של ${student.first_name}`),
      activeWords.length ? h('span', { class: 'pill' }, `${activeWords.length} מילים לאימון`) : null),
    rankBanner(stats.points, student.gender),
    activeWords.length ? [
      h('p', { class: 'muted small pw-intro' },
        `הצוות בחר עבור ${student.first_name} מילים מאתגרות מהקריאה. לוחצים על מילה או בוחרים משחק כדי להתאמן ולאסוף נקודות!`),
      deck,
      gamesGrid,
    ] : h('p', { class: 'muted small' }, 'כל המילים מהסבב האחרון הושלמו! כל הכבוד 🏆'),
    masteredShelf);
}

// ---------- Interactive Practice Studio Modal (4 Games) ----------

export function openPracticeStudio({
  student, practice, initialGame = 'cards', initialWordId = null,
  submitPractice, onUpdated, openModal, closeModal, toast,
}) {
  const activeWords = (practice?.words || []).filter((w) => w.status === 'active');
  if (!activeWords.length) {
    toast('אין כרגע מילים פעילות לאימון');
    return;
  }
  const prevPoints = practice?.stats?.points || 0;
  let activeTimer = null;
  const clearTimer = () => { if (activeTimer) { clearTimeout(activeTimer); activeTimer = null; } };

  const root = h('div', { class: 'pw-studio' });
  openModal(root);

  const modalEl = root.closest('dialog');
  if (modalEl) modalEl.addEventListener('close', clearTimer, { once: true });

  function launch(gameKey, startWordId = null) {
    clearTimer();
    if (gameKey === 'cards') renderCards(startWordId);
    else if (gameKey === 'builder') renderBuilder();
    else if (gameKey === 'patterns') renderPatterns();
    else if (gameKey === 'flash') renderFlash();
  }

  function studioHeader(gameKey, stepIndex, totalSteps, livePoints) {
    const meta = GAME_META.find((m) => m.key === gameKey);
    const bar = h('span');
    bar.style.setProperty('width', `${Math.round(((stepIndex + 1) / Math.max(1, totalSteps)) * 100)}%`);
    return h('div', { class: 'pw-studio-head' },
      h('div', { class: 'row spread' },
        h('div', { class: 'pw-studio-title' }, h('span', {}, meta.icon), h('strong', {}, meta.title)),
        h('div', { class: 'row' },
          h('span', { class: 'pw-live-pts' }, `⭐ +${livePoints}`),
          h('button', { type: 'button', class: 'pw-close', 'aria-label': 'סגירה', onclick: () => { clearTimer(); closeModal(); } }, '✕'))),
      h('div', { class: 'pw-step-meta' },
        h('span', { class: 'small muted' }, `שלב ${stepIndex + 1} מתוך ${totalSteps}`),
        h('div', { class: 'pw-step-bar' }, bar)));
  }

  async function finishRound(gameKey, results) {
    clearTimer();
    const correctCount = results.filter((r) => r.correct).length;
    root.replaceChildren(h('div', { class: 'pw-loading' }, '✨ שומר נקודות והתקדמות…'));
    let saved = null;
    try {
      saved = await submitPractice({ game_type: gameKey, results });
      onUpdated?.(saved.practice);
    } catch (e) {
      toast(e.message || 'לא הצלחנו לשמור את הנקודות');
    }
    const newPoints = saved?.practice?.stats?.points ?? prevPoints;
    const earned = saved?.points_earned ?? 0;
    const bonus = saved?.bonus ?? 0;
    const oldRank = rankForPoints(prevPoints, student.gender);
    const newRank = rankForPoints(newPoints, student.gender);
    const leveledUp = newRank.level > oldRank.level;

    const order = ['cards', 'builder', 'patterns', 'flash'];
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
      h('div', { class: 'big-emoji' }, leveledUp ? newRank.icon : '🎉'),
      h('h2', {}, `כל הכבוד ${student.first_name}!`),
      h('div', { class: 'pw-earned-banner' },
        h('span', { class: 'pw-earned-big' }, `+${earned} נקודות ⭐`),
        bonus ? h('span', { class: 'pw-bonus-tag' }, `כולל בונוס סיבוב מושלם (+${bonus}) 🔥`) : null),
      leveledUp ? h('div', { class: 'pw-levelup' }, `🎊 עלית לדרגה חדשה: ${newRank.icon} ${newRank.title}!`) : null,
      h('p', { class: 'muted' }, gameKey === 'cards'
        ? `תרגלת ${correctCount} כרטיסיות מנוקדות!`
        : `הצלחת ${correctCount} מתוך ${results.length} שלבים!`),
      rankBanner(newPoints, student.gender),
      h('div', { class: 'pw-summary-words', dir: 'rtl' },
        updatedWords.map((w) => h('span', { class: 'pw-word-pill static' },
          h('span', { class: 'pw-word-pill-text' }, w.word), starsBar(w.mastery)))),
      h('div', { class: 'row center-row pw-finish-actions' },
        h('button', {
          type: 'button', class: 'primary big',
          onclick: () => openPracticeStudio({
            student, practice: saved?.practice || practice, initialGame: nextGameKey,
            submitPractice, onUpdated, openModal, closeModal, toast,
          }),
        }, `${nextMeta.icon} למשחק הבא: ${nextMeta.title}`),
        h('button', { type: 'button', onclick: closeModal }, 'חזרה לכרטיס'))));
  }

  // ----- GAME 1: Smart Vocalized Flashcards -----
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

  // ----- GAME 2: Word Builder (Syllables & Morphemes Assembly) -----
  function renderBuilder() {
    const puzzles = buildWordPuzzles(shuffle(activeWords));
    let idx = 0;
    let livePoints = 0;
    const results = [];

    function runStep() {
      const puz = puzzles[idx];
      const chosen = [];
      let firstTry = true;
      let feedback = null; // { ok, msg }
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
            return h('button', {
              type: 'button', class: `pw-tile${used ? ' used' : ''}`, disabled: used || solved,
              onclick: () => {
                chosen.push(tile);
                feedback = null;
                if (chosen.length === puz.pieces.length) checkAnswer();
                else draw();
              },
            }, tile.text);
          }));

        const hintBtn = !solved ? h('button', {
          type: 'button', class: 'link',
          onclick: () => {
            firstTry = false;
            // Find the first mismatched slot and place the correct piece there.
            let prefixOk = 0;
            while (prefixOk < chosen.length && chosen[prefixOk].text === puz.pieces[prefixOk]) prefixOk++;
            chosen.length = prefixOk;
            const neededText = puz.pieces[prefixOk];
            const match = puz.scrambled.find((t) => t.text === neededText && !chosen.some((c) => c.id === t.id));
            if (match) chosen.push(match);
            feedback = { ok: false, msg: `💡 רמז: החלק הבא הוא "${neededText}"` };
            if (chosen.length === puz.pieces.length) checkAnswer();
            else draw();
          },
        }, '💡 רמז') : null;

        root.replaceChildren(
          studioHeader('builder', idx, puzzles.length, livePoints),
          h('div', { class: 'pw-game-card' },
            h('p', { class: 'pw-prompt' }, 'הרכיבו את המילה לפי הסדר הנכון (מימין לשמאל):'),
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
        if (built === puz.word) {
          solved = true;
          const pts = 15 + (firstTry ? 5 : 0);
          livePoints += pts;
          results.push({ word_id: puz.wordId, correct: true, first_try: firstTry });
          feedback = { ok: true, msg: firstTry ? `🎯 בול בפעם הראשונה! +${pts} נק׳` : `✅ מעולה! הרכבת נכון (+${pts} נק׳)` };
          speakHebrew(puz.word);
        } else {
          firstTry = false;
          feedback = { ok: false, msg: `כמעט! לחצו על חלק בשורה כדי להחזיר אותו, או נסו סדר אחר. המילה מתחילה ב"${puz.pieces[0]}".` };
        }
        draw();
      }
      draw();
    }
    runStep();
  }

  // ----- GAME 3: Pattern & Affix Detective (Generalization to New Words!) -----
  function renderPatterns() {
    const questions = buildPatternQuestions(shuffle(activeWords));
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
        root.replaceChildren(
          studioHeader('patterns', idx, questions.length, livePoints),
          h('div', { class: 'pw-game-card' },
            h('div', { class: 'pw-detective-word' },
              renderMorphWord(info, { mode: 'morph' }),
              morphLegend(info)),
            h('p', { class: 'pw-prompt' }, q.prompt),
            h('div', { class: 'pw-options' }, q.options.map((opt) => {
              const isCorrect = opt === q.answer;
              const isWrong = triedWrong.has(opt);
              const cls = ['pw-opt', q.kind === 'transfer' ? 'pw-opt-word' : '',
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
            solved ? h('div', { class: 'pw-feedback ok' }, `✨ ${q.explain} (+20 נק׳)`) : null,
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

  // ----- GAME 4: Rapid Fluency Flash Recognition -----
  function renderFlash() {
    const queue = shuffle(activeWords);
    const poolWords = activeWords.map((w) => w.word);
    let idx = 0;
    let livePoints = 0;
    let streak = 0;
    const results = [];

    function runStep() {
      const entry = queue[idx];
      const choices = generateLookalikes(entry.word, poolWords);
      let phase = 'show'; // 'show' -> 'pick' -> 'done'
      const triedWrong = new Set();
      let firstTry = true;

      function startFlash() {
        clearTimer();
        phase = 'show';
        draw();
        activeTimer = setTimeout(() => {
          phase = 'pick';
          draw();
        }, 1900);
      }

      function draw() {
        const header = studioHeader('flash', idx, queue.length, livePoints);
        if (phase === 'show') {
          root.replaceChildren(
            header,
            h('div', { class: 'pw-game-card pw-flash-stage' },
              h('p', { class: 'pw-prompt' }, '👀 הביטו טוב במילה וזכרו את הניקוד והמוספיות:'),
              h('div', { class: 'pw-flash-word', dir: 'rtl' }, entry.word),
              h('div', { class: 'pw-flash-timer' }, h('span')),
              h('button', {
                type: 'button', class: 'link',
                onclick: () => { clearTimer(); phase = 'pick'; draw(); },
              }, 'ראיתי! להמשיך לבחירה ←')));
          return;
        }
        const solved = phase === 'done';
        root.replaceChildren(
          header,
          h('div', { class: 'pw-game-card' },
            streak >= 2 ? h('div', { class: 'pw-streak-tag' }, `🔥 רצף של ${streak}!`) : null,
            h('p', { class: 'pw-prompt' }, 'איזו מילה בדיוק הופיעה עכשיו? שימו לב לניקוד ולסיומת!'),
            !solved ? h('div', { class: 'center' },
              h('button', { type: 'button', class: 'link', onclick: startFlash }, '👀 הצצה נוספת במילה')) : null,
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
            triedWrong.size && !solved ? h('div', { class: 'pw-feedback try' }, 'שימו לב היטב לאותיות, לניקוד ולמוספיות – אפשר גם להציץ שוב!') : null,
            solved ? h('div', { class: 'pw-feedback ok' }, `⚡ זיהוי מדויק! "${entry.word}" (+20 נק׳)`) : null,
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

  launch(initialGame, initialWordId);
}

// ---------- Teacher Flow: Select 3–5 Words from a Reading Check (or Manually) ----------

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
  const selected = new Map(); // plain -> { word, focus_cluster, teacher_tip, reasons }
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
      // Pre-select up to 5 marked words automatically if nothing is selected yet.
      if (!selected.size) {
        for (const c of candidates.slice(0, 5)) {
          selected.set(c.plain, { word: c.word, focus_cluster: c.focusCluster, teacher_tip: '', reasons: c.reasons });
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
    selected.set(info.plain, { word: info.word, focus_cluster: null, teacher_tip: '', reasons: [] });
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
            else if (selected.size < 10) selected.set(c.plain, { word: c.word, focus_cluster: c.focusCluster, teacher_tip: '', reasons: c.reasons });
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
            class: 'pw-tip-input', maxLength: 240, value: item.teacher_tip,
            placeholder: 'טיפ קצר לתלמיד/ה (לא חובה) – לדוגמה: לשים לב לסיומת ־ִים',
            oninput: (e) => { item.teacher_tip = e.target.value; },
          }));
      })) : null;

    const replaceToggle = existingWords.some((w) => w.status === 'active') ? h('label', { class: 'row small' },
      h('input', { type: 'checkbox', checked: replaceActive, onchange: (e) => { replaceActive = e.target.checked; } }),
      'להחליף את המילים הפעילות הקיימות (כדי שיישארו רק המילים מהסט החדש)') : null;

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
              word: w.word, focus_cluster: w.focus_cluster, teacher_tip: w.teacher_tip || null,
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
      h('p', { class: 'muted small' }, 'המילים יוצגו בכרטיס התלמיד/ה ככרטיסיות גדולות ומנוקדות עם פירוק להברות, זיהוי מוספיות ו-4 משחקי תרגול ואיסוף נקודות.'),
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
