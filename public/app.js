// בקצב הקריאה – single-page app (staff dashboard + parent link view).
// All user-supplied text is inserted with textContent (via h()) – never innerHTML.

const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
const $modal = document.getElementById('modal');
const $modalBody = document.getElementById('modal-body');

import {
  STAFF_LISTENERS, FAMILY_LISTENERS, LEGACY_LISTENERS, isStaffListener, listenerLabel,
  FLUENCY, COMPREHENSION, ENJOYMENT,
} from '/scales.js';
import { TIERS, computeAchievements, earnedIds, earnedCount, totalLevels, maxStreak } from '/achievements.js';
import { tokenizeText, letterClusters, summarizeMarks, countPriorWordErrors, computeWordErrorCounts } from '/text-tools.js';
import { ATTENTION_CATEGORIES, ATTENTION_PRIORITIES, ATTENTION_STATUSES } from '/attention.js';
import { createVisitReporter } from '/family-visits.js';
import { analyzeWord, cleanHebrewWord, extractSentenceForWord, extractSentences, rankForPoints, stripNikud } from '/hebrew-words.js';
import { practiceStationCard, openPracticeStudio, openWordPickerModal, openPyramidPickerModal, starsBar, rankBanner, availableGamesFor } from '/word-practice.js';
import { stickerMedallion, factEmblem } from '/sticker-art.js';
import {
  fourDimProfileSection, errorProfileSection, comprehensionQuestionsEditor,
  comprehensionAssessmentBox, attentionImpactBox, openParentReportModal, mappingView,
} from '/pedagogy-ui.js';
import { COMPREHENSION_QUESTION_TYPES } from '/pedagogy.js';
import { openStudentCertificateModal, studentCertificatesDockPanel, certificatesView } from '/certificates-ui.js';
import { evaluateStudentOpportunities, resolvePeriod } from '/certificates.js';

/** Gendered Hebrew: g(student, 'קרא', 'קראה') → by the student's gender, or 'קרא/ה' when unknown. */
const g = (st, m, f, both = `${m}/${f}`) => (st?.gender === 'f' ? f : st?.gender === 'm' ? m : both);

// ---------- utils ----------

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

const SVGNS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, v);
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'שגיאה');
    err.status = res.status;
    throw err;
  }
  return data;
}

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
}

function openModal(...content) {
  $modal.classList.remove('pw-studio-dialog');
  $modalBody.replaceChildren(...content);
  if (!$modal.open) $modal.showModal();
}
const closeModal = () => $modal.close();
$modal.addEventListener('click', (e) => { if (e.target === $modal) closeModal(); });
$modal.addEventListener('close', () => { $modal.classList.remove('pw-studio-dialog'); });

const pad = (n) => String(n).padStart(2, '0');
const isoOffset = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const todayIso = () => isoOffset(0);
const fmtDate = (iso) => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${+d}.${+m}.${y}`; };
const shortDate = (iso) => { const [, m, d] = iso.split('-'); return `${+d}.${+m}`; };
function daysAgo(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((t - new Date(y, m - 1, d)) / 86400000);
}
function daysAgoText(iso) {
  const n = daysAgo(iso);
  if (n === null) return 'עוד לא';
  if (n <= 0) return 'היום';
  if (n === 1) return 'אתמול';
  return `לפני ${n} ימים`;
}
const fullName = (st) => `${st.first_name} ${st.last_name}`;

function errorBox() { return h('p', { class: 'error', hidden: true, role: 'alert' }); }
function showError(box, err) { box.textContent = err.message || String(err); box.hidden = false; }

function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    out[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return out;
}

// ---------- charts (plain SVG, no libraries) ----------

function lineChart(series, goal) {
  if (!series.length) return h('p', { class: 'muted empty' }, 'עוד אין בדיקות קצב. אפשר להוסיף בדיקה בטופס הקריאה.');
  const W = 560, H = 220, P = { t: 18, r: 16, b: 28, l: 38 };
  const values = series.map((p) => p.wcpm);
  const max = Math.max(...values, goal || 0) * 1.12 || 10;
  const min = Math.max(0, Math.min(...values) * 0.8);
  // RTL: the oldest point is on the right, the newest on the left.
  const x = (i) => series.length === 1 ? W / 2 : W - P.r - (i / (series.length - 1)) * (W - P.l - P.r);
  const y = (v) => P.t + (1 - (v - min) / (max - min)) * (H - P.t - P.b);
  const ticks = 4;
  const grid = Array.from({ length: ticks + 1 }, (_, i) => {
    const v = min + ((max - min) * i) / ticks;
    return [s('line', { class: 'gridline', x1: P.l, x2: W - P.r, y1: y(v), y2: y(v) }),
      s('text', { x: P.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, Math.round(v))];
  });
  const pts = series.map((p, i) => `${x(i)},${y(p.wcpm)}`).join(' ');
  const every = Math.ceil(series.length / 8);
  return h('div', { class: 'chart' }, s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'גרף קצב קריאה' },
    grid,
    goal ? [s('line', { class: 'goal', x1: P.l, x2: W - P.r, y1: y(goal), y2: y(goal) }),
      s('text', { class: 'goal-label', x: W - P.r, y: y(goal) - 5, 'text-anchor': 'end' }, `יעד ${goal}`)] : null,
    s('polyline', { class: 'line', points: pts }),
    series.map((p, i) => s('circle', { class: 'dot', cx: x(i), cy: y(p.wcpm), r: 4 },
      s('title', {}, `${fmtDate(p.date)}: ${p.wcpm} מילים בדקה${p.accuracy != null ? ` (דיוק ${p.accuracy}%)` : ''}`))),
    series.map((p, i) => (i % every === 0 || i === series.length - 1)
      ? s('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }, shortDate(p.date)) : null),
  ));
}

function barChart(weeks, goal) {
  const W = 560, H = 200, P = { t: 22, r: 10, b: 28, l: 10 };
  const max = Math.max(...weeks.map((w) => w.minutes), goal || 0, 10) * 1.15;
  const slot = (W - P.l - P.r) / weeks.length;
  const bw = slot * 0.6;
  const y = (v) => P.t + (1 - v / max) * (H - P.t - P.b);
  return h('div', { class: 'chart' }, s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'דקות קריאה בשבוע' },
    s('line', { class: 'axis', x1: P.l, x2: W - P.r, y1: y(0), y2: y(0) }),
    goal ? [s('line', { class: 'goal', x1: P.l, x2: W - P.r, y1: y(goal), y2: y(goal) }),
      s('text', { class: 'goal-label', x: W - P.r, y: y(goal) - 5, 'text-anchor': 'end' }, `יעד ${goal} דק׳`)] : null,
    weeks.map((w, i) => {
      // RTL: oldest week on the right.
      const cx = W - P.r - slot * i - slot / 2;
      const top = y(w.minutes);
      return [
        s('rect', { class: `bar${goal && w.minutes >= goal ? ' met' : ''}`, x: cx - bw / 2, y: top, width: bw, height: y(0) - top, rx: 4 },
          s('title', {}, `שבוע מ-${fmtDate(w.week_start)}: ${w.minutes} דקות`)),
        w.minutes ? s('text', { class: 'value-label', x: cx, y: top - 5, 'text-anchor': 'middle' }, w.minutes) : null,
        s('text', { x: cx, y: H - 8, 'text-anchor': 'middle' }, i === weeks.length - 1 ? 'השבוע' : shortDate(w.week_start)),
      ];
    }),
  ));
}

// ---------- shared card pieces ----------

function statTiles(stats) {
  const weekPct = stats.weekly_goal ? Math.min(100, Math.round((stats.week_minutes / stats.weekly_goal) * 100)) : null;
  const change = stats.wcpm_change;
  return h('div', { class: 'stats' },
    h('div', { class: 'stat' },
      h('div', { class: 'label' }, 'דקות השבוע'),
      h('div', { class: 'value' }, stats.week_minutes, stats.weekly_goal ? h('span', { class: 'muted small' }, ` / ${stats.weekly_goal}`) : null),
      weekPct !== null ? h('div', { class: `progress${weekPct >= 100 ? ' done' : ''}` }, (() => { const b = h('span'); b.style.width = `${weekPct}%`; return b; })()) : null),
    h('div', { class: 'stat' },
      h('div', { class: 'label' }, 'קצב קריאה אחרון'),
      h('div', { class: 'value' }, stats.wcpm_latest ?? '—', stats.wcpm_latest != null ? h('span', { class: 'muted small' }, ' מילים/דקה') : null),
      h('div', { class: 'sub' },
        change != null && stats.wcpm_series.length > 1
          ? h('span', { class: change >= 0 ? 'up' : 'down' }, `${change >= 0 ? '▲' : '▼'} ${Math.abs(change)} מאז הבדיקה הראשונה`)
          : stats.wcpm_goal ? `יעד: ${stats.wcpm_goal}` : '')),
    h('div', { class: 'stat' },
      h('div', { class: 'label' }, 'רצף ימי קריאה'),
      h('div', { class: 'value' }, stats.streak, stats.streak >= 3 ? ' 🔥' : ''),
      h('div', { class: 'sub' }, `קריאה אחרונה: ${daysAgoText(stats.last_read_on)}`)),
    h('div', { class: 'stat' },
      h('div', { class: 'label' }, 'סה״כ'),
      h('div', { class: 'value' }, stats.total_minutes, h('span', { class: 'muted small' }, ' דקות')),
      h('div', { class: 'sub' }, `${stats.total_sessions} מפגשי קריאה · ממוצע ${stats.avg_minutes} דק׳`)),
  );
}

function chartsSection(stats) {
  return h('div', { class: 'grid grid-2' },
    h('section', { class: 'card' },
      h('h2', {}, 'התקדמות בקצב הקריאה'),
      h('p', { class: 'muted small' }, 'מילים נכונות בדקה (מתוך בדיקות קצב)'),
      lineChart(stats.wcpm_series, stats.wcpm_goal)),
    h('section', { class: 'card' },
      h('h2', {}, 'דקות קריאה בשבוע'),
      h('p', { class: 'muted small' }, '8 השבועות האחרונים'),
      barChart(stats.weeks, stats.weekly_goal)),
  );
}

/** opts.preview: show only the newest N rows, with a button to expand the rest (readings arrive newest first). */
function readingsTable(readings, { canEdit, onEdit, onDelete, onPickWords, showWho, preview }) {
  if (!readings.length) return h('p', { class: 'empty' }, 'עדיין אין רישומי קריאה. זה הזמן להתחיל! 📚');
  const table = h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {},
      h('th', {}, 'תאריך'), h('th', {}, 'למי הקריא/ה'), h('th', {}, 'דקות'), h('th', {}, 'ספר / טקסט'),
      h('th', {}, 'קצב'), h('th', { class: 'hide-sm' }, 'שטף'), h('th', { class: 'hide-sm' }, 'הבנה'),
      h('th', {}, 'הנאה'), h('th', { class: 'hide-sm' }, 'הערות'), showWho ? h('th', { class: 'hide-sm' }, 'נרשם ע״י') : null, h('th', {}))),
    h('tbody', {}, readings.map((r) => h('tr', {},
      h('td', {}, fmtDate(r.read_on)),
      h('td', {}, listenerLabel(r.listener_type), r.listener_name ? h('div', { class: 'muted small' }, r.listener_name) : null),
      h('td', {}, r.minutes),
      h('td', {}, r.book_title || '—', r.pages ? h('div', { class: 'muted small' }, `${r.pages} עמ׳`) : null,
        r.text_id && r.reading_marks ? h('div', { class: 'row' },
          h('button', { class: 'link small', onclick: () => reviewReading(r, { readings, onPickWords }).catch((e) => toast(e.message)) }, '📄 צפייה בסימונים'),
          onPickWords ? h('button', { class: 'link small', onclick: () => onPickWords(r) }, '✨ מילים לאימון') : null) : null),
      h('td', {}, r.wcpm != null
        ? [h('strong', {}, r.wcpm), h('div', { class: 'muted small' }, `${r.timed_words} מילים · ${r.errors ?? 0} שגיאות`)]
        : '—'),
      h('td', { class: 'hide-sm' }, FLUENCY[r.fluency]?.short || '—'),
      h('td', { class: 'hide-sm' }, COMPREHENSION[r.comprehension]?.short || '—'),
      h('td', {}, ENJOYMENT[r.enjoyment]?.icon || '—'),
      h('td', { class: 'hide-sm' }, r.notes || ''),
      showWho ? h('td', { class: 'hide-sm' },
        h('span', { class: `badge ${r.source}` }, r.source === 'parent' ? 'הורה' : (r.created_by_name || 'צוות'))) : null,
      h('td', {}, canEdit(r) ? h('span', { class: 'row' },
        onEdit ? h('button', { class: 'link', onclick: () => onEdit(r) }, 'עריכה') : null,
        h('button', { class: 'link danger', onclick: () => onDelete(r) }, 'מחיקה')) : null),
    ))),
  ));
  if (!preview || readings.length <= preview) return table;
  const extra = [...table.querySelectorAll('tbody tr')].slice(preview);
  let expanded = false;
  const toggle = h('button', { class: 'link log-toggle', 'aria-expanded': 'false' });
  const sync = () => {
    for (const tr of extra) tr.hidden = !expanded;
    toggle.textContent = expanded ? 'הצגת פחות ▴' : `הצגת כל הקריאות (${readings.length}) ▾`;
    toggle.setAttribute('aria-expanded', String(expanded));
  };
  toggle.addEventListener('click', () => { expanded = !expanded; sync(); });
  sync();
  return [table, toggle];
}

/**
 * Generic single-choice picker made of buttons. Returns an element with a hidden <input name>.
 * opts.toggle: clicking the selected option clears it. opts.onChange(value).
 */
function picker(name, options, value, { cls = 'chips', toggle = false, onChange } = {}) {
  const input = h('input', { type: 'hidden', name, value: value ?? '' });
  const wrap = h('div', { class: cls, role: 'radiogroup' });
  const sync = () => {
    for (const b of wrap.children) {
      const on = b.dataset.v === input.value;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
  };
  for (const o of options) {
    const b = h('button', { type: 'button', role: 'radio', 'data-v': String(o.value), title: o.title }, o.content);
    b.addEventListener('click', () => {
      input.value = toggle && input.value === String(o.value) ? '' : String(o.value);
      sync();
      onChange?.(input.value);
    });
    wrap.append(b);
  }
  sync();
  const el = h('div', { class: 'picker' }, input, wrap);
  el.set = (v) => { input.value = v ?? ''; sync(); };
  return el;
}

/** Graded scale (fluency / comprehension): numbered steps + the full description of the chosen level. */
function scalePicker(name, levels, value) {
  const desc = h('div', { class: 'scale-desc' });
  const show = (v) => { desc.textContent = levels[+v]?.text || 'בחרו דרגה (לחיצה נוספת מבטלת)'; };
  const p = picker(name, levels.slice(1).map((lv, i) => ({
    value: i + 1, title: lv.text, content: [h('span', { class: 'n' }, i + 1), h('span', { class: 'l' }, lv.short)],
  })), value, { cls: 'scale', toggle: true, onChange: show });
  const baseSet = p.set;
  p.set = (v) => { baseSet(v); show(v); };
  show(value);
  p.append(desc);
  return p;
}

function emojiPicker(name, value, { big = false } = {}) {
  return picker(name, ENJOYMENT.slice(1).map((e, i) => ({
    value: i + 1, content: [h('span', { class: 'e' }, e.icon), h('span', { class: 'l' }, e.short)],
  })), value, { cls: `emoji-pick${big ? ' big' : ''}`, toggle: true });
}

// ---------- stopwatch ----------

const fmtClock = (sec) => `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`;

/**
 * Reading stopwatch: start / pause / continue / reset. onStop(totalSeconds) runs every time it is paused.
 * onTick(seconds) runs while it is running (for live pace). Returns an element with .seconds() and .running().
 */
function stopwatch({ onStop, onTick, big = false, hint } = {}) {
  let acc = 0, startedAt = null, timer = null;
  const total = () => Math.round((acc + (startedAt ? Date.now() - startedAt : 0)) / 1000);
  const face = h('div', { class: 'sw-face', 'aria-live': 'off' }, '00:00');
  const main = h('button', { type: 'button', class: 'sw-main' }, '▶️ התחלה');
  const reset = h('button', { type: 'button', class: 'sw-reset', hidden: true, title: 'איפוס' }, '↺');
  const el = h('div', { class: `stopwatch${big ? ' big' : ''}` },
    h('div', { class: 'sw-row' }, h('span', { class: 'sw-icon' }, '⏱️'), face, main, reset),
    hint ? h('div', { class: 'sw-hint' }, hint) : null);
  const render = () => {
    face.textContent = fmtClock(total());
    el.classList.toggle('running', !!startedAt);
    main.textContent = startedAt ? '⏸️ עצירה' : acc ? '▶️ המשך' : '▶️ התחלה';
    reset.hidden = !!startedAt || !acc;
  };
  main.addEventListener('click', () => {
    if (startedAt) {
      acc += Date.now() - startedAt; startedAt = null; clearInterval(timer);
      render(); onStop?.(total());
    } else {
      startedAt = Date.now();
      timer = setInterval(() => { render(); onTick?.(total()); }, 250);
      render();
    }
  });
  reset.addEventListener('click', () => { acc = 0; render(); onStop?.(0); });
  el.seconds = total;
  el.running = () => !!startedAt;
  el.stop = () => { if (startedAt) main.click(); };
  // Don't keep ticking after the form closes.
  $modal.addEventListener('close', () => clearInterval(timer), { once: true });
  render();
  return el;
}

// ---------- reading a library text: teacher marks errors on the text ----------

const MARK_MODES = [
  { key: 'w', label: 'מילה', help: 'לוחצים על מילה שנקראה לא נכון' },
  { key: 'p', label: 'צירוף', help: 'לוחצים על המילה הראשונה ואז על האחרונה בצירוף' },
  { key: 'v', label: 'תנועה / אות', help: 'לוחצים על מילה ובוחרים את האות או התנועה השגויה' },
  { key: 'end', label: '✋ עד כאן קרא/ה', help: 'לוחצים על המילה האחרונה שנקראה (אם לא קרא/ה עד הסוף)' },
];

/**
 * Interactive text: shows the text large; the teacher marks errors by mode.
 * state = { end: number|null, marks: [] } is mutated; onChange() after each change. readOnly for review.
 * priorErrorCounts: Map<normalizedWord, number> from earlier readings of the same text by this student.
 */
function textMarker(text, state, { onChange, readOnly = false, priorErrorCounts = new Map() } = {}) {
  const tokens = tokenizeText(text);
  const wordEls = [];
  let mode = 'w', phraseStart = null;
  const help = h('div', { class: 'mark-help' });
  const modePicker = readOnly ? null : picker('_markmode', MARK_MODES.map((m) => ({ value: m.key, content: m.label })), 'w', {
    cls: 'mark-modes', onChange: (v) => { mode = v; phraseStart = null; paint(); },
  });

  const view = h('div', { class: `mark-text${readOnly ? ' readonly' : ''}`, dir: 'rtl' }, tokens.map((t) => {
    if (t.newline) return h('br');
    if (!t.word) return t.text;
    const el = h('span', { class: 'mw', role: readOnly ? null : 'button', tabIndex: readOnly ? null : 0 });
    el.dataset.i = t.index;
    el._text = t.text;
    wordEls[t.index] = el;
    if (!readOnly) {
      el.addEventListener('click', () => onWord(t.index));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onWord(t.index); } });
    }
    return el;
  }));

  const removeWhere = (fn) => { state.marks = state.marks.filter((m) => !fn(m)); };
  const phraseAt = (i) => state.marks.find((m) => m.t === 'p' && i >= m.i && i <= m.j);

  function onWord(i) {
    if (mode === 'end') {
      state.end = state.end === i ? null : i;
    } else if (mode === 'w') {
      if (state.marks.some((m) => m.t === 'w' && m.i === i)) removeWhere((m) => m.t === 'w' && m.i === i);
      else state.marks.push({ t: 'w', i });
    } else if (mode === 'p') {
      const existing = phraseAt(i);
      if (existing && phraseStart === null) removeWhere((m) => m === existing);
      else if (phraseStart === null) phraseStart = i;
      else { state.marks.push({ t: 'p', i: Math.min(phraseStart, i), j: Math.max(phraseStart, i) }); phraseStart = null; }
    } else if (mode === 'v') {
      return vowelPicker(i);
    }
    paint(); onChange?.();
  }

  // Letter/vowel picker for one word, shown right under the text.
  const vowelBox = h('div', { class: 'vowel-box', hidden: true });
  function vowelPicker(i) {
    const clusters = letterClusters(wordEls[i]._text);
    const isOn = (c) => state.marks.some((m) => m.t === 'v' && m.i === i && m.c === c);
    const draw = () => vowelBox.replaceChildren(
      h('div', { class: 'small' }, 'איזו אות / תנועה נקראה לא נכון?'),
      h('div', { class: 'vowel-letters', dir: 'rtl' }, clusters.map((cl, c) => (/[א-ת]/.test(cl)
        ? h('button', { type: 'button', class: isOn(c) ? 'on' : '', onclick: () => {
          if (isOn(c)) removeWhere((m) => m.t === 'v' && m.i === i && m.c === c); else state.marks.push({ t: 'v', i, c });
          draw(); paint(); onChange?.();
        } }, cl) : null))),
      h('button', { type: 'button', class: 'link', onclick: () => { vowelBox.hidden = true; } }, 'סגירה'));
    draw();
    vowelBox.hidden = false;
  }

  function paint() {
    const last = state.end ?? Infinity;
    const repeatCounts = computeWordErrorCounts(text, state, priorErrorCounts);
    wordEls.forEach((el, i) => {
      const wordErr = state.marks.some((m) => m.t === 'w' && m.i === i);
      const phrase = phraseAt(i);
      const vowels = state.marks.filter((m) => m.t === 'v' && m.i === i).map((m) => m.c);
      el.className = ['mw', wordErr && 'err-word', phrase && 'err-phrase', phrase?.i === i && 'p-start', phrase?.j === i && 'p-end',
        vowels.length && 'err-vowel', i > last && 'unread', i === state.end && 'end-here', i === phraseStart && 'p-pending']
        .filter(Boolean).join(' ');
      const errNum = repeatCounts.get(i) || 0;
      const badge = errNum >= 2
        ? h('sup', {
          class: 'err-repeat',
          title: `שגיאה ${errNum} במילה זו בטקסט הזה`,
          'aria-label': `שגיאה ${errNum} במילה זו`,
        }, String(errNum))
        : null;
      if (vowels.length) {
        el.replaceChildren(
          ...letterClusters(el._text).map((cl, c) => (vowels.includes(c) ? h('span', { class: 'bad-letter' }, cl) : cl)),
          ...(badge ? [badge] : []),
        );
      } else if (badge) {
        el.replaceChildren(el._text, badge);
      } else {
        el.textContent = el._text;
      }
    });
    help.textContent = MARK_MODES.find((m) => m.key === mode).help + (mode === 'p' && phraseStart !== null ? ' – עכשיו לוחצים על המילה האחרונה' : '');
  }
  paint();

  return h('div', { class: 'text-marker' },
    readOnly ? null : h('div', { class: 'mark-toolbar' }, h('span', { class: 'small' }, 'סימון:'), modePicker), readOnly ? null : help,
    view, vowelBox);
}

/** Returns reading_marks from earlier readings of the same text by this student (excluding the reading being edited/viewed). */
function priorMarksForText(readings = [], textId, currentReading = null) {
  if (!textId || !Array.isArray(readings)) return [];
  return readings
    .filter((r) => {
      if (String(r.text_id) !== String(textId) || !r.reading_marks) return false;
      if (!currentReading?.id) return true;
      if (r.id === currentReading.id) return false;
      return String(r.read_on) < String(currentReading.read_on)
        || (String(r.read_on) === String(currentReading.read_on) && r.id < currentReading.id);
    })
    .map((r) => r.reading_marks);
}

/** Modal to review the marks saved on a reading (staff). */
async function reviewReading(r, { readings = [], onPickWords } = {}) {
  const { text } = await api('GET', `/api/texts/${r.text_id}`);
  let state = { end: null, marks: [] };
  try { state = JSON.parse(r.reading_marks) || state; } catch { /* ignore */ }
  const sum = summarizeMarks(text.word_count, state);
  const priorErrorCounts = countPriorWordErrors(text.content, priorMarksForText(readings, r.text_id, r));
  openModal(h('div', { class: 'grid' },
    h('h2', {}, `📄 ${text.title}`),
    h('p', { class: 'muted' }, `${fmtDate(r.read_on)} · ${sum.words} מילים נקראו · ${sum.errors} שגיאות` +
      (r.wcpm != null ? ` · ${r.wcpm} מילים נכונות בדקה` : '')),
    marksLegend(sum.counts),
    textMarker(text.content, state, { readOnly: true, priorErrorCounts }),
    h('div', { class: 'row spread' },
      onPickWords && sum.errors > 0
        ? h('button', { class: 'primary', onclick: () => onPickWords(r, text) }, '✨ בחירת מילים לאימון מהבדיקה')
        : h('span'),
      h('button', { onclick: closeModal }, 'סגירה'))));
}

function marksLegend(counts) {
  return h('div', { class: 'marks-legend small' },
    h('span', { class: 'mw err-word' }, 'מילה'), ` ${counts.word} · `,
    h('span', { class: 'mw err-phrase p-start p-end' }, 'צירוף'), ` ${counts.phrase} · `,
    h('span', { class: 'mw' }, h('span', { class: 'bad-letter' }, 'א'), 'ות/תנועה'), ` ${counts.vowel}`);
}

/** Staff reading form: school staff (full assessment) or family member (minutes + how it was). */
function readingForm({ initial = {}, readings = [], title, onSave }) {
  const err = errorBox();
  const v = (k, d = '') => initial[k] ?? d;
  const initType = v('listener_type', 'homeroom');
  let group = isStaffListener(initType) ? 'school' : 'family';

  const familyOptions = Object.entries(FAMILY_LISTENERS).map(([k, o]) => [k, `${o.icon} ${o.label}`]);
  if (LEGACY_LISTENERS[initType]) familyOptions.push([initType, `${LEGACY_LISTENERS[initType]} (רישום ישן)`]);
  const select = h('select', { name: 'listener_type', required: true, 'aria-label': 'תפקיד' });
  const fillSelect = () => {
    const opts = group === 'school' ? Object.entries(STAFF_LISTENERS) : familyOptions;
    select.replaceChildren(...opts.map(([k, label]) => h('option', { value: k, selected: k === initType }, label)));
  };
  fillSelect();

  // --- fields filled by the stopwatch / text reader ---
  const minutesInput = h('input', { type: 'number', name: 'minutes', min: 1, max: 600, required: true, inputMode: 'numeric', value: v('minutes') });
  const bookInput = h('input', { name: 'book_title', maxLength: 150, value: v('book_title') });
  const textIdInput = h('input', { type: 'hidden', name: 'text_id', value: initial.text_id || '' });
  const marksInput = h('input', { type: 'hidden', name: 'reading_marks', value: initial.reading_marks || '' });
  const wordsInput = h('input', { type: 'number', name: 'timed_words', min: 1, max: 2000, inputMode: 'numeric', value: v('timed_words') });
  const secondsInput = h('input', { type: 'number', name: 'timed_seconds', min: 5, max: 3600, inputMode: 'numeric', value: v('timed_seconds', 60) });
  const errorsInput = h('input', { type: 'number', name: 'errors', min: 0, max: 2000, inputMode: 'numeric', value: v('errors') });
  const wcpmOut = h('strong', { class: 'wcpm-out' }, '—');
  const updateWcpm = () => {
    const words = +wordsInput.value, secs = +secondsInput.value || 60, errs = +errorsInput.value || 0;
    wcpmOut.textContent = words ? String(Math.max(0, Math.round(((words - errs) * 60) / secs))) : '—';
  };

  // --- library text reading (school staff) ---
  let currentText = null;
  let markState = { end: null, marks: [] };
  try { if (initial.reading_marks) markState = JSON.parse(initial.reading_marks); } catch { /* ignore */ }
  const readerBox = h('div', { class: 'reader-box' });
  const liveSummary = h('div', { class: 'live-summary' });
  const applyMarks = () => {
    if (!currentText) return;
    const sum = summarizeMarks(currentText.word_count, markState);
    wordsInput.value = sum.words;
    errorsInput.value = sum.errors;
    marksInput.value = JSON.stringify(markState);
    liveSummary.replaceChildren(
      h('span', {}, `📖 ${sum.words} מילים`), h('span', {}, `❌ ${sum.errors} שגיאות`),
      h('span', {}, `✅ ${sum.correct} נכונות`), marksLegend(sum.counts));
    updateWcpm();
  };

  const sw = stopwatch({
    hint: 'לוחצים "התחלה" כשהקריאה מתחילה ו"עצירה" כשהיא נגמרת. משך הקריאה יתעדכן אוטומטית.',
    onStop: (sec) => {
      if (!sec) return;
      minutesInput.value = Math.max(1, Math.round(sec / 60));
      if (group === 'school') { secondsInput.value = Math.max(5, sec); updateWcpm(); }
      toast(`משך הקריאה עודכן: ${fmtClock(sec)}`);
    },
  });

  const compQuestionsMount = h('div');
  const compPicker = scalePicker('comprehension', COMPREHENSION, initial.comprehension);

  async function chooseText(id) {
    currentText = null;
    textIdInput.value = id || '';
    compQuestionsMount.replaceChildren();
    if (!id) { readerBox.replaceChildren(); marksInput.value = ''; return; }
    readerBox.replaceChildren(h('p', { class: 'muted' }, 'טוען טקסט…'));
    try {
      currentText = (await api('GET', `/api/texts/${id}`)).text;
      if (String(id) !== String(initial.text_id)) markState = { end: null, marks: [] };
      if (!bookInput.value || bookInput.dataset.auto) { bookInput.value = currentText.title; bookInput.dataset.auto = '1'; }
      const priorErrorCounts = countPriorWordErrors(currentText.content, priorMarksForText(readings, currentText.id, initial));
      readerBox.replaceChildren(
        h('p', { class: 'small muted' }, 'התלמיד/ה קוראים מהמסך. תוך כדי הקריאה מסמנים שגיאות. מספר המילים והשגיאות מתעדכנים לבד.'),
        textMarker(currentText.content, markState, { onChange: applyMarks, priorErrorCounts }),
        liveSummary);
      if (currentText.comprehension_questions?.length) {
        const qBox = comprehensionAssessmentBox(currentText.comprehension_questions, {
          onApplyLevel: (lv) => { compPicker.set(String(lv)); toast(`דירוג הבנת הנקרא הוחל: ${lv} / 6`); },
        });
        if (qBox) compQuestionsMount.replaceChildren(qBox);
      } else {
        compQuestionsMount.replaceChildren(h('div', { class: 'ped-assess-box small muted' },
          '❓ לטקסט זה עדיין לא הוגדרו שאלות הבנת הנקרא. אפשר להוסיף 3–4 שאלות במסך "טקסטים" ← "שאלות הבנה", והן יופיעו כאן אוטומטית בסיום הקריאה.'));
      }
      applyMarks();
    } catch (e) { readerBox.replaceChildren(h('p', { class: 'error' }, e.message)); }
  }

  const textSelect = h('select', { 'aria-label': 'טקסט מהאפליקציה', onchange: (e) => chooseText(e.target.value) },
    h('option', { value: '' }, 'בחירת טקסט…'));
  const textChoice = picker('_textsrc', [
    { value: 'app', content: '📄 טקסט מהאפליקציה' }, { value: 'other', content: '📖 טקסט אחר' },
  ], initial.text_id ? 'app' : 'other', { cls: 'segmented', onChange: (val) => {
    appTextRow.hidden = val !== 'app';
    if (val === 'other') { textSelect.value = ''; chooseText(''); if (bookInput.dataset.auto) { bookInput.value = ''; delete bookInput.dataset.auto; } }
  } });
  const appTextRow = h('div', { class: 'grid' }, textSelect, readerBox);
  appTextRow.hidden = !initial.text_id;
  api('GET', '/api/texts').then(({ texts }) => {
    const usable = texts.filter((t) => t.active || t.id === initial.text_id);
    textSelect.append(...usable.map((t) => h('option', { value: t.id, selected: t.id === initial.text_id },
      `${t.title}${t.level ? ` · ${t.level}` : ''} · ${t.word_count} מילים`)));
    if (!usable.length) textSelect.replaceChildren(h('option', { value: '' }, 'עוד אין טקסטים. מוסיפים במסך "טקסטים"'));
    if (initial.text_id) chooseText(initial.text_id);
  }).catch(() => {});

  const schoolOnly = h('div', { class: 'grid' },
    h('fieldset', {},
      h('legend', {}, '📄 מה קרא/ה?'),
      textChoice, appTextRow,
      h('div', { class: 'form-grid pace-fields' },
        h('label', {}, 'מילים שנקראו', wordsInput),
        h('label', {}, 'זמן הבדיקה (שניות)', secondsInput),
        h('label', {}, 'מספר שגיאות', errorsInput),
        h('div', {}, h('div', { class: 'muted small' }, 'קצב (מילים נכונות בדקה)'), wcpmOut))),
    h('div', {}, h('div', { class: 'field-title' }, 'שטף והבעה'), scalePicker('fluency', FLUENCY, initial.fluency)),
    compQuestionsMount,
    h('div', {}, h('div', { class: 'field-title' }, 'הבנת הנקרא'), compPicker),
  );
  schoolOnly.hidden = group !== 'school';

  const groupPicker = picker('_group', [
    { value: 'school', content: '🏫 צוות בית הספר' },
    { value: 'family', content: '👨‍👩‍👧 בני משפחה' },
  ], group, { cls: 'segmented', onChange: (gv) => {
    group = gv; fillSelect(); schoolOnly.hidden = gv !== 'school';
    if (gv !== 'school') { textSelect.value = ''; chooseText(''); }
  } });

  const form = h('form', { class: 'grid' },
    h('div', { class: 'form-sticky' }, h('h2', {}, title), sw),
    h('div', {}, h('div', { class: 'field-title' }, 'מי הקשיב/ה לקריאה?'), groupPicker),
    h('div', { class: 'form-grid' },
      h('label', {}, 'תפקיד / קרבה', select),
      h('label', {}, 'שם (לא חובה)', h('input', { name: 'listener_name', maxLength: 80, value: v('listener_name'), placeholder: 'לדוגמה: רותי, סבתא רחל' })),
      h('label', {}, 'תאריך', h('input', { type: 'date', name: 'read_on', required: true, value: v('read_on', todayIso()), max: todayIso() })),
      h('label', {}, 'כמה דקות', minutesInput),
      h('label', {}, 'ספר / טקסט', bookInput),
      h('label', {}, 'מספר עמודים', h('input', { type: 'number', name: 'pages', min: 0, max: 2000, inputMode: 'numeric', value: v('pages') })),
    ),
    textIdInput, marksInput,
    schoolOnly,
    h('div', {}, h('div', { class: 'field-title' }, 'איך היה?'), emojiPicker('enjoyment', initial.enjoyment)),
    h('label', {}, 'הערות', h('textarea', { name: 'notes', maxLength: 1000 }, v('notes'))),
    err,
    h('div', { class: 'row' },
      h('button', { class: 'primary', type: 'submit' }, 'שמירה'),
      h('button', { type: 'button', onclick: closeModal }, 'ביטול')),
  );
  bookInput.addEventListener('input', () => { delete bookInput.dataset.auto; });
  form.addEventListener('input', updateWcpm);
  updateWcpm();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    sw.stop();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try { await onSave(formData(form)); closeModal(); }
    catch (ex) { showError(err, ex); }
    finally { btn.disabled = false; }
  });
  openModal(form);
}

/** Family reading form (parent link): big, simple, step by step. */
function familyReadingForm({ st, onSave }) {
  const err = errorBox();
  const name = st.first_name;
  const dateInput = h('input', { type: 'date', name: 'read_on', value: todayIso(), max: todayIso(), hidden: true, 'aria-label': 'תאריך' });
  const when = picker('_when', [
    { value: 'today', content: 'היום' }, { value: 'yesterday', content: 'אתמול' }, { value: 'other', content: '📅 תאריך אחר' },
  ], 'today', { cls: 'chips big', onChange: (w) => {
    if (w === 'today') dateInput.value = todayIso();
    if (w === 'yesterday') dateInput.value = isoOffset(-1);
    dateInput.hidden = w !== 'other';
  } });
  const who = picker('listener_type', Object.entries(FAMILY_LISTENERS).map(([k, o]) => ({
    value: k, content: [h('span', { class: 'e' }, o.icon), h('span', { class: 'l' }, o.label)],
  })), '', { cls: 'who-cards' });
  const minutesInput = h('input', { type: 'number', name: 'minutes', min: 1, max: 600, inputMode: 'numeric', placeholder: 'או מספר אחר', class: 'minutes-input', 'aria-label': 'מספר דקות' });
  const quick = picker('_m', [5, 10, 15, 20, 30].map((m) => ({ value: m, content: `${m} דק׳` })), '', {
    cls: 'chips big', onChange: (m) => { minutesInput.value = m; },
  });
  minutesInput.addEventListener('input', () => quick.set(minutesInput.value));
  const step = (title, ...content) => h('div', { class: 'step' }, h('div', { class: 'step-title' }, title), ...content);
  let famSw = null;

  const form = h('form', { class: 'family-form' },
    h('h2', {}, `📖 רישום קריאה של ${name}`),
    step('מתי?', when, dateInput),
    step(`למי ${name} ${g(st, 'הקריא', 'הקריאה', 'הקריא/ה')}?`, who,
      h('input', { name: 'listener_name', maxLength: 80, placeholder: 'מי בדיוק? (לא חובה) – למשל: אמא, סבתא רחל' })),
    step('כמה דקות?',
      famSw = stopwatch({
        big: true,
        hint: 'אפשר להפעיל שעון כשמתחילים לקרוא, ולעצור בסוף. הדקות יתעדכנו לבד.',
        onStop: (sec) => { if (!sec) return; minutesInput.value = Math.max(1, Math.round(sec / 60)); quick.set(minutesInput.value); },
      }),
      h('div', { class: 'or-sep' }, 'או בוחרים:'),
      quick, minutesInput),
    step('איך היה?', emojiPicker('enjoyment', null, { big: true })),
    step('מה קראתם? (לא חובה)', h('input', { name: 'book_title', maxLength: 150, placeholder: 'שם הספר או הסיפור' })),
    step('רוצים להוסיף משהו? (לא חובה)', h('textarea', { name: 'notes', maxLength: 1000, rows: 2 })),
    err,
    h('div', { class: 'row' },
      h('button', { class: 'primary big', type: 'submit' }, 'שמירה ⭐'),
      h('button', { type: 'button', onclick: closeModal }, 'ביטול')),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    famSw?.stop(); // a running stopwatch fills in the minutes first
    const d = formData(form);
    if (!d.listener_type) return showError(err, { message: `נא לבחור למי ${name} ${g(st, 'הקריא', 'הקריאה', 'הקריא/ה')}` });
    if (!(+d.minutes > 0)) return showError(err, { message: 'נא לבחור כמה דקות' });
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try { await onSave(d); }
    catch (ex) { showError(err, ex); btn.disabled = false; }
  });
  openModal(form);
}

function confirmDialog(message, okLabel = 'אישור') {
  return new Promise((resolve) => {
    const done = (v) => { $modal.removeEventListener('close', onClose); closeModal(); resolve(v); };
    const onClose = () => resolve(false);
    $modal.addEventListener('close', onClose, { once: true });
    openModal(h('div', { class: 'grid' }, h('p', {}, message), h('div', { class: 'row' },
      h('button', { class: 'primary', onclick: () => done(true) }, okLabel),
      h('button', { onclick: () => done(false) }, 'ביטול'))));
  });
}

// ---------- achievements: stickers by levels + sharing ----------

function tierClass(level) { return level ? `tier-${TIERS[level - 1].key}` : 'tier-none'; }

function levelDots(level, total) {
  return h('div', { class: 'dots', 'aria-label': `רמה ${level} מתוך ${total}` },
    Array.from({ length: total }, (_, i) => h('span', { class: i < level ? `on ${TIERS[i].key}` : '' })));
}

function progressBar(fraction) {
  const bar = h('span');
  bar.style.setProperty('width', `${Math.round(fraction * 100)}%`);
  return h('div', { class: 'mini-progress' }, bar);
}

function nextHint(a) {
  if (!a.next) return '👑 כל הרמות הושגו!';
  if (a.next.remaining == null || a.next.remaining <= 0) return a.next.desc;
  return `עוד ${a.next.remaining} ${a.unit} ל${a.next.tier.name} ${a.next.tier.medal}`;
}

function stickerCard(a, { isNew, onOpen }) {
  return h('button', { type: 'button', class: `ach ${tierClass(a.level)}${isNew ? ' new' : ''}`, onclick: () => onOpen(a) },
    isNew ? h('span', { class: 'new-tag' }, 'חדש!') : null,
    h('div', { class: 'ach-medallion' }, stickerMedallion(a.key, a.level, { size: 96, tierName: a.tier?.name || '' })),
    h('div', { class: 'ach-name' }, a.name),
    !a.level ? h('div', { class: 'ach-tier locked' }, 'ממתינה לפתיחה') : null,
    levelDots(a.level, a.levels.length),
    a.next ? progressBar(a.next.progress) : null,
    h('div', { class: 'ach-hint' }, nextHint(a)));
}

/** Detail modal for one sticker category: every level, what it takes, and a share button. */
function stickerDetail(st, a, { canShare, onBack } = {}) {
  openModal(h('div', { class: 'ach-detail' },
    h('div', { class: `ach-hero ${tierClass(a.level)}` },
      h('div', { class: 'ach-hero-medallion' }, stickerMedallion(a.key, a.level, { size: 152, tierName: a.tier?.name || '' })),
      h('h2', {}, a.name),
      h('div', { class: 'ach-hero-sub' }, a.level ? `דרגת ${a.tier.name}` : 'עוד לא נפתחה — ממשיכים לקרוא כדי לפתוח!')),
    h('ul', { class: 'ach-levels' }, a.levels.map((lv) => h('li', { class: lv.got ? 'got' : '' },
      h('span', { class: 'lv-medal' }, lv.got ? lv.tier.medal : '🔒'),
      h('span', { class: 'lv-name' }, lv.tier.name),
      h('span', { class: 'lv-desc' }, lv.desc),
      h('span', { class: 'lv-check' }, lv.got ? '✓' : '')))),
    a.next ? h('p', { class: 'center muted' }, nextHint(a)) : h('p', { class: 'center big-win' }, '👑 כל הרמות הושגו!'),
    h('div', { class: 'row center-row' },
      canShare && a.level ? h('button', { class: 'primary big', onclick: () => shareSticker(st, a) }, '📤 שיתוף ההישג') : null,
      onBack ? h('button', { onclick: onBack }, '→ חזרה לאלבום') : null,
      h('button', { onclick: closeModal }, 'סגירה'))));
}

function openStickerAlbumModal({ st, achievements, newIds = new Set(), canShare = false, stats, readings = [] }) {
  const earned = earnedCount(achievements), total = totalLevels(achievements);
  const pct = total ? Math.round((earned / total) * 100) : 0;
  const sorted = [...achievements].sort((x, y) => (y.level > 0) - (x.level > 0) || y.level - x.level || (y.next?.progress ?? 1) - (x.next?.progress ?? 1));
  const fill = h('span');
  fill.style.setProperty('width', `${pct}%`);
  const reopen = () => openStickerAlbumModal({ st, achievements, newIds, canShare, stats, readings });

  const root = h('div', { class: 'album-modal' },
    h('div', { class: 'pw-studio-head pw-stage-banner' },
      h('div', { class: 'pw-studio-bar' },
        h('div', { class: 'pw-studio-title' },
          h('strong', {}, `אלבום המדבקות של ${st.first_name}`)),
        h('div', { class: 'pw-studio-actions' },
          h('span', { class: 'pw-live-pts' }, `${earned} / ${total} מדבקות`),
          canShare ? h('button', { type: 'button', class: 'pw-close', onclick: () => shareProgress(st, stats, achievements, readings) }, '📤 שיתוף') : null,
          h('button', { type: 'button', class: 'pw-close', 'aria-label': 'סגירה', onclick: closeModal }, 'חזרה ✕'))),
      h('div', { class: 'pw-hub-sub' }, '5 דרגות לאיסוף לכל מדבקה: ארד · כסף · זהב · יהלום · אגדה — לחצו על מדבקה לפרטים'),
      h('div', { class: 'pw-step-bar' }, fill)),
    h('div', { class: 'album-modal-body' },
      h('div', { class: 'achs' }, sorted.map((a) => stickerCard(a, {
        isNew: [...newIds].some((id) => id.startsWith(`${a.key}:`)),
        onOpen: (x) => stickerDetail(st, x, { canShare, onBack: reopen }),
      })))));

  openModal(root);
  $modal.classList.add('pw-studio-dialog');
}

/** opts.inline: render expanded inside a staff panel; opts.collapsed: closed <details>; otherwise a compact preview card opening the full album modal. */
function stickersSection(st, achievements, { newIds = new Set(), canShare = false, stats, readings = [], collapsed = false, inline = false } = {}) {
  const earned = earnedCount(achievements), total = totalLevels(achievements);
  const pct = total ? Math.round((earned / total) * 100) : 0;
  const sorted = [...achievements].sort((x, y) => (y.level > 0) - (x.level > 0) || y.level - x.level || (y.next?.progress ?? 1) - (x.next?.progress ?? 1));
  const title = h('h2', {}, `אלבום המדבקות של ${st.first_name}`);
  const count = h('span', { class: 'pill album-count' }, `${earned} / ${total} מדבקות`);
  const albumFill = h('span');
  albumFill.style.setProperty('width', `${pct}%`);
  const openAlbum = () => openStickerAlbumModal({ st, achievements, newIds, canShare, stats, readings });

  if (inline) {
    return h('section', { class: 'card stickers-album' },
      h('div', { class: 'row spread' }, title, count),
      h('div', { class: 'album-meter' },
        h('div', { class: 'album-bar' }, albumFill),
        h('div', { class: 'album-tiers small muted' }, '5 דרגות לאיסוף: ארד · כסף · זהב · יהלום · אגדה — לחצו על מדבקה לפרטים')),
      h('div', { class: 'achs' }, sorted.map((a) => stickerCard(a, {
        isNew: [...newIds].some((id) => id.startsWith(`${a.key}:`)),
        onOpen: (x) => stickerDetail(st, x, { canShare }),
      }))));
  }

  if (collapsed) {
    return h('details', { class: 'fam-card fold-card stickers-album' },
      h('summary', {}, title, h('span', { class: 'row' }, count, h('span', { class: 'fold-arrow', 'aria-hidden': 'true' }, '▾'))),
      h('div', { class: 'album-meter' },
        h('div', { class: 'album-bar' }, albumFill),
        h('div', { class: 'album-tiers small muted' }, '5 דרגות לאיסוף: ארד · כסף · זהב · יהלום · אגדה — לחצו על מדבקה לפרטים')),
      h('div', { class: 'achs' }, sorted.map((a) => stickerCard(a, {
        isNew: [...newIds].some((id) => id.startsWith(`${a.key}:`)),
        onOpen: (x) => stickerDetail(st, x, { canShare }),
      }))));
  }

  const previewItems = sorted.slice(0, 4);
  const restCount = Math.max(0, sorted.length - previewItems.length);
  const hasNew = newIds.size > 0;

  return h('section', { class: 'fam-card stickers-album album-preview-card' },
    h('div', { class: 'row spread' },
      h('div', { class: 'row' }, title, hasNew ? h('span', { class: 'badge warn' }, 'חדש!') : null),
      count),
    h('div', { class: 'album-meter' }, h('div', { class: 'album-bar' }, albumFill)),
    h('div', { class: 'album-preview-strip' },
      previewItems.map((a) => h('button', {
        type: 'button',
        class: `album-mini-slot ${tierClass(a.level)}`,
        title: a.name,
        onclick: () => stickerDetail(st, a, { canShare, onBack: openAlbum }),
      },
      stickerMedallion(a.key, a.level, { size: 64, tierName: a.tier?.name || '' }),
      h('span', { class: 'album-mini-name' }, a.name))),
      restCount > 0 ? h('button', {
        type: 'button',
        class: 'album-mini-more',
        onclick: openAlbum,
      }, h('strong', {}, `+${restCount}`), h('span', {}, 'נוספות')) : null),
    h('button', { type: 'button', class: 'pw-enter-bar album-enter-bar', onclick: openAlbum },
      h('span', { class: 'pw-enter-text' },
        h('strong', {}, `פתיחת אלבום המדבקות (${sorted.length} מדבקות)`),
        h('span', { class: 'small muted' }, 'צפייה בכל הדרגות, ההתקדמות ושיתוף הישגים')),
      h('span', { class: 'pw-enter-arrow', 'aria-hidden': 'true' }, '←')));
}

// ----- share images (drawn on a canvas; never include the private link or last name) -----

function roundRect(ctx, x, y, w, hgt, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + hgt, r); ctx.arcTo(x + w, y + hgt, x, y + hgt, r);
  ctx.arcTo(x, y + hgt, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

const FONT = '"Rubik", "Assistant", "Segoe UI", "Arial Hebrew", Arial, sans-serif';

/** Draws a 1080×1080 share card. `lines` = [{ text, size, weight, color }] drawn centered under the big icon. */
function drawShareCard({ icon, badge, lines }) {
  const S = 1080, c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, '#f59e0b'); bg.addColorStop(1, '#ec4899');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = 'rgba(255,255,255,.18)';
  for (const [x, y, r] of [[140, 150, 90], [960, 220, 60], [900, 900, 120], [170, 930, 70]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
  ctx.fillStyle = '#fff'; roundRect(ctx, 90, 90, S - 180, S - 180, 56); ctx.fill();
  ctx.textAlign = 'center'; ctx.direction = 'rtl'; ctx.textBaseline = 'middle';
  ctx.font = `220px ${FONT}`; ctx.fillText(icon, S / 2, 330);
  if (badge) { ctx.font = `120px ${FONT}`; ctx.fillText(badge, S / 2 + 140, 420); }
  // Center the text block between the icon (ends ~y=450) and the footer (~y=880), whatever the number of lines.
  const block = lines.reduce((sum, l) => sum + l.size * 1.45, 0);
  let y = 450 + Math.max(0, (430 - block) / 2) + lines[0].size * 0.6;
  for (const l of lines) {
    ctx.font = `${l.weight || 600} ${l.size}px ${FONT}`;
    ctx.fillStyle = l.color || '#1f2933';
    ctx.fillText(l.text, S / 2, y, S - 260);
    y += l.size * 1.45;
  }
  ctx.font = `600 34px ${FONT}`; ctx.fillStyle = '#b45309';
  ctx.fillText('📚 בקצב הקריאה · המגינים', S / 2, S - 150);
  return c;
}

let familyToken = null; // set by familyView; sharing is available on the parent link only
const shareUrlCache = new Map();

/** Share window: the image is uploaded once and gets its own link; options are copy-link and WhatsApp. */
async function shareCanvas(canvas, { title, text }) {
  const image = canvas.toDataURL('image/jpeg', 0.9);
  const err = errorBox();
  const status = h('p', { class: 'muted small center' }, '⏳ מכינים קישור לתמונה…');
  const copyBtn = h('button', { class: 'share-opt copy', disabled: true }, '🔗 העתקת קישור לתמונה');
  const waBtn = h('a', { class: 'share-opt wa disabled', target: '_blank', rel: 'noopener noreferrer', 'aria-disabled': 'true' }, '💬 שיתוף בוואטסאפ');
  openModal(h('div', { class: 'grid share-sheet' },
    h('h2', {}, '📤 שיתוף'),
    h('img', { src: image, alt: title, class: 'share-preview' }),
    status,
    h('div', { class: 'share-opts' }, waBtn, copyBtn),
    err,
    h('p', { class: 'muted small center' }, '🔒 בקישור רואים רק את התמונה. הוא לא פותח את כרטיס הקריאה.'),
    h('button', { onclick: closeModal }, 'סגירה')));

  let url = shareUrlCache.get(image);
  try {
    if (!url) {
      url = (await api('POST', `/api/family/${encodeURIComponent(familyToken)}/share`, { image, title })).url;
      shareUrlCache.set(image, url);
    }
  } catch (e) { status.remove(); showError(err, e); return; }

  status.textContent = 'הקישור מוכן!';
  waBtn.href = `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`;
  waBtn.classList.remove('disabled'); waBtn.removeAttribute('aria-disabled');
  copyBtn.disabled = false;
  copyBtn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(url); toast('הקישור לתמונה הועתק 🔗'); }
    catch { status.replaceChildren(h('input', { readOnly: true, dir: 'ltr', value: url, class: 'share-link', onfocus: (e) => e.target.select() })); }
  });
}

function shareSticker(st, a) {
  const name = st.first_name;
  const verb = g(st, 'השיג', 'השיגה', 'השיג/ה');
  const reached = a.levels[a.level - 1];
  const canvas = drawShareCard({
    icon: a.icon, badge: a.tier.medal,
    lines: [
      { text: `${name} ${verb} מדבקה! 🎉`, size: 72, weight: 800 },
      { text: `${a.name} · רמת ${a.tier.name}`, size: 54, weight: 700, color: '#be185d' },
      { text: reached.desc, size: 44, weight: 500, color: '#6b7280' },
    ],
  });
  shareCanvas(canvas, {
    title: `${name} ${verb} מדבקה`,
    text: `${a.icon} ${name} ${verb} את מדבקת "${a.name}" ברמת ${a.tier.name} ${a.tier.medal} – ${reached.desc}! 📚`,
  });
}

function shareProgress(st, stats, achievements, readings) {
  const name = st.first_name;
  const lines = [{ text: `ההתקדמות של ${name} 🌟`, size: 70, weight: 800 }];
  const facts = [];
  if (stats.wcpm_series.length > 1 && stats.wcpm_change > 0) facts.push(`🚀 +${stats.wcpm_change} מילים בדקה מההתחלה`);
  facts.push(`⏱️ ${stats.total_minutes} דקות קריאה`);
  const best = maxStreak(readings);
  if (best >= 2) facts.push(`🔥 שיא: ${best} ימים ברצף`);
  facts.push(`🏅 ${earnedCount(achievements)} מדבקות`);
  for (const f of facts) lines.push({ text: f, size: 48, weight: 600, color: '#374151' });
  shareCanvas(drawShareCard({ icon: '📖', lines }), {
    title: `ההתקדמות של ${name}`,
    text: `📖 ההתקדמות של ${name} בקריאה:\n${facts.join('\n')}`,
  });
}

/** Remember which levels this device has already seen, so new ones get a "חדש!" tag once. */
function takeNewIds(st, ids) {
  const key = `rc_seen_${st.id}`;
  let seen = null;
  try { seen = JSON.parse(localStorage.getItem(key) || 'null'); } catch { /* ignore */ }
  try { localStorage.setItem(key, JSON.stringify(ids)); } catch { /* private mode */ }
  if (!seen) return new Set(); // first visit: nothing is "new"
  return new Set(ids.filter((id) => !seen.includes(id)));
}

// ---------- parent (family) view: /p/<token> ----------

const WEEKDAY_LETTERS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const WEEKDAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

function friendlyDate(iso) {
  const n = daysAgo(iso);
  if (n === 0) return 'היום';
  if (n === 1) return 'אתמול';
  const [y, m, d] = iso.split('-').map(Number);
  return `יום ${WEEKDAY_NAMES[new Date(y, m - 1, d).getDay()]} ${d}.${m}`;
}

function encouragement(st, stats) {
  const name = st.first_name;
  const left = stats.weekly_goal ? stats.weekly_goal - stats.week_minutes : null;
  if (!stats.total_sessions) return `ברוכים הבאים! כאן רושמים כל פעם ש${name} ${g(st, 'קורא', 'קוראת')} בקול, ורואים איך ${g(st, 'הוא מתקדם', 'היא מתקדמת', 'הוא/היא מתקדמ/ת')} 📖`;
  if (left !== null && left <= 0) return `יש! ${name} ${g(st, 'עמד', 'עמדה')} ביעד הקריאה של השבוע 🏆`;
  if (stats.streak >= 3) return `${stats.streak} ימים ברצף! ${name} ${g(st, 'קורא', 'קוראת')} כמו ${g(st, 'אלוף', 'אלופה')} 🔥`;
  if (stats.wcpm_change > 0) return `${name} ${g(st, 'קורא', 'קוראת')} היום ${stats.wcpm_change} מילים בדקה יותר מאשר בהתחלה ⭐`;
  if (left !== null && left > 0) return `עוד ${left} דקות קריאה ליעד של השבוע. ${g(st, 'הוא יכול', 'היא יכולה', 'אפשר')} 💪`;
  return `כל דקת קריאה עוזרת ל${name} להתקדם 🌱`;
}

function progressRing(value, goal) {
  const R = 48, C = 2 * Math.PI * R;
  const pct = goal ? Math.min(1, value / goal) : 0;
  const gid = `ring-grad-${Math.round(Math.random() * 1e6)}`;
  return s('svg', { viewBox: '0 0 120 120', class: `ring${pct >= 1 ? ' done' : ''}`, role: 'img', 'aria-label': `${value} מתוך ${goal} דקות` },
    s('defs', {},
      s('linearGradient', { id: gid, x1: '0%', y1: '0%', x2: '100%', y2: '100%' },
        s('stop', { offset: '0%', 'stop-color': '#e59a17' }),
        s('stop', { offset: '100%', 'stop-color': '#1f7a5a' }))),
    s('circle', { class: 'ring-bg', cx: 60, cy: 60, r: R }),
    s('circle', { class: 'ring-fg', cx: 60, cy: 60, r: R, stroke: `url(#${gid})`, 'stroke-dasharray': `${C * pct} ${C}`, transform: 'rotate(-90 60 60)' }),
    s('text', { class: 'ring-value', x: 60, y: 60, 'text-anchor': 'middle' }, value),
    s('text', { class: 'ring-label', x: 60, y: 80, 'text-anchor': 'middle' }, goal ? `מתוך ${goal} דק׳` : 'דקות'),
  );
}

function weekCard(st, stats, readings) {
  const weekStart = stats.weeks.at(-1).week_start;
  const [y, m, d] = weekStart.split('-').map(Number);
  const readDays = new Set(readings.map((r) => r.read_on));
  const today = todayIso();
  const days = WEEKDAY_LETTERS.map((letter, i) => {
    const date = new Date(y, m - 1, d + i);
    const iso = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    const read = readDays.has(iso);
    return h('div', { class: `day${read ? ' read' : ''}${iso === today ? ' today' : ''}${iso > today ? ' future' : ''}` },
      h('div', { class: 'star', 'aria-hidden': 'true' }, read ? '✓' : ''),
      h('div', { class: 'letter' }, letter));
  });
  const goal = stats.weekly_goal;
  const left = goal ? goal - stats.week_minutes : null;
  const pct = goal ? Math.min(100, Math.round((stats.week_minutes / goal) * 100)) : null;
  return h('section', { class: 'fam-card week' },
    h('div', { class: 'row spread' },
      h('h2', {}, `השבוע של ${st.first_name}`),
      pct !== null ? h('span', { class: 'pill' }, `${pct}% מהיעד`) : null),
    h('div', { class: 'week-body' },
      progressRing(stats.week_minutes, goal),
      h('div', { class: 'week-side' },
        h('div', { class: 'days' }, days),
        h('p', { class: 'week-msg' }, left === null ? `${stats.week_minutes} דקות קריאה השבוע`
          : left <= 0 ? `🏆 ${g(st, 'עמד', 'עמדה', 'עמד/ה')} ביעד השבועי!` : `עוד ${left} דקות ליעד השבועי`))));
}

function funFacts(st, stats, readings) {
  const joys = readings.map((r) => r.enjoyment).filter(Boolean);
  const avgJoy = joys.length ? Math.round(joys.reduce((a, b) => a + b, 0) / joys.length) : null;
  const tile = (kind, value, label) => h('div', { class: 'fact' },
    h('div', { class: 'fact-icon' }, factEmblem(kind)),
    h('div', { class: 'fact-value' }, value),
    h('div', { class: 'fact-label' }, label));
  return h('div', { class: 'facts' },
    stats.streak > 0 || !readings.length ? tile('streak', stats.streak, 'ימים ברצף') : tile('streak', maxStreak(readings), 'השיא: ימים ברצף'),
    tile('sessions', stats.total_sessions, 'מפגשי קריאה'),
    tile('minutes', stats.total_minutes, 'דקות קריאה'),
    tile('joy', avgJoy ? ENJOYMENT[avgJoy].short : '—', 'חוויית הקריאה'));
}

function paceJourney(st, stats) {
  const series = stats.wcpm_series;
  const card = h('section', { class: 'fam-card journey-card' }, h('h2', {}, 'המסע לקריאה שוטפת'));
  if (!series.length) {
    card.append(h('p', { class: 'muted' }, `בבית הספר בודקים מדי פעם כמה מילים בדקה ${st.first_name} ${g(st, 'קורא', 'קוראת')}. התוצאות יופיעו כאן.`));
    return card;
  }
  const first = series[0].wcpm, now = series.at(-1).wcpm, goal = stats.wcpm_goal;
  const max = Math.max(goal || 0, now, first) * 1.08;
  const pos = (v) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  const place = (el, v) => { el.style.setProperty('inset-inline-start', pos(v)); return el; };
  const fill = h('div', { class: 'track-fill' });
  fill.style.setProperty('width', pos(now));
  const change = now - first;
  card.append(...[
    h('p', { class: 'journey-headline' }, series.length > 1 && change > 0
      ? [`${g(st, 'הוא קורא', 'היא קוראת', 'קורא/ת')} עכשיו `, h('strong', {}, `${change} מילים בדקה יותר`), ' מאשר בהתחלה! 🎉']
      : `קצב הקריאה עכשיו: ${now} מילים בדקה`),
    h('div', { class: 'track' }, fill,
      place(h('div', { class: 'marker start' }, h('span', { class: 'pin' }, '🚩'), h('span', { class: 'cap' }, `התחלה ${first}`)), first),
      goal ? place(h('div', { class: 'marker goal' }, h('span', { class: 'pin' }, '🏁'), h('span', { class: 'cap' }, `יעד ${goal}`)), goal) : null,
      place(h('div', { class: 'marker now' }, h('span', { class: 'pin' }, '🚀'), h('span', { class: 'cap' }, `עכשיו ${now}`)), now)),
    goal && now < goal ? h('p', { class: 'muted small center' }, `עוד ${goal - now} מילים בדקה עד היעד`) : null,
    goal && now >= goal ? h('p', { class: 'center big-win' }, `🏁 ${g(st, 'הגיע', 'הגיעה', 'הגיע/ה')} ליעד הקצב!`) : null,
    series.length > 1 ? h('details', { class: 'chart-details' }, h('summary', {}, 'הגרף המלא'), lineChart(series, goal)) : null,
  ].filter(Boolean));
  return card;
}

function readingItem(r, { onDelete }) {
  const school = r.source === 'staff' || isStaffListener(r.listener_type);
  const icon = school ? '🏫' : (FAMILY_LISTENERS[r.listener_type]?.icon || '📖');
  const who = school ? `בבית הספר · ${listenerLabel(r.listener_type)}` : (r.listener_name || listenerLabel(r.listener_type));
  return h('li', { class: `log-item${school ? ' school' : ''}` },
    h('div', { class: 'log-icon' }, icon),
    h('div', { class: 'log-main' },
      h('div', { class: 'log-title' }, who),
      h('div', { class: 'log-meta' }, [friendlyDate(r.read_on), `${r.minutes} דק׳`, r.book_title].filter(Boolean).join(' · ')),
      r.wcpm != null ? h('div', { class: 'log-pace' }, `⏱️ בדיקת קצב: ${r.wcpm} מילים בדקה`) : null,
      r.notes ? h('div', { class: 'log-note' }, `“${r.notes}”`) : null),
    h('div', { class: 'log-side' },
      r.enjoyment ? h('div', { class: 'log-joy', title: ENJOYMENT[r.enjoyment].short }, ENJOYMENT[r.enjoyment].icon) : null,
      onDelete && r.source === 'parent' ? h('button', { class: 'link danger small', onclick: () => onDelete(r) }, 'מחיקה') : null));
}

function celebrate(st, stats, unlocked = []) {
  const left = stats.weekly_goal ? stats.weekly_goal - stats.week_minutes : null;
  const msg = left !== null && left <= 0 ? `${g(st, 'עמדת', 'עמדת')} ביעד הקריאה של השבוע! 🏆`
    : stats.streak >= 2 ? `${stats.streak} ימים ברצף, ממשיכים כך! 🔥`
      : left !== null ? `עוד ${left} דקות ליעד השבועי` : 'עוד צעד בדרך לקריאה שוטפת';
  const confetti = h('div', { class: 'confetti', 'aria-hidden': 'true' }, Array.from({ length: 28 }, (_, i) => {
    const piece = h('i');
    piece.style.setProperty('--x', `${(i * 37) % 100}%`);
    piece.style.setProperty('--d', `${(i % 7) * 0.12}s`);
    return piece;
  }));
  openModal(h('div', { class: 'celebrate' }, confetti,
    h('div', { class: 'big-emoji' }, '🎉'),
    h('h2', {}, `כל הכבוד ${st.first_name}!`),
    h('p', {}, msg),
    unlocked.length ? h('div', { class: 'unlocked' },
      h('div', { class: 'unlocked-title' }, unlocked.length === 1 ? '🎁 נפתחה מדבקה חדשה!' : `🎁 נפתחו ${unlocked.length} מדבקות חדשות!`),
      unlocked.map((a) => h('div', { class: `unlocked-item ${tierClass(a.level)}` },
        stickerMedallion(a.key, a.level, { size: 54, tierName: a.tier.name }),
        h('span', {}, `${a.name} · רמת ${a.tier.name}`)))) : null,
    h('div', { class: 'row center-row' },
      unlocked.length ? h('button', { class: 'share-btn', onclick: () => shareSticker(st, unlocked[0]) }, '📤 שיתוף ההישג') : null,
      h('button', { class: 'primary big', onclick: closeModal }, 'יופי! 😊'))));
}

/** Achievements whose current level was not yet earned according to `beforeIds` (ids like "key:level"). */
function newlyUnlocked(achievements, newIds) {
  return achievements.filter((a) => [...newIds].some((id) => id.startsWith(`${a.key}:`)));
}

/** Pop-up announcing new stickers / levels. canShare: parent link only (sharing uploads via the family token). */
function newStickersModal(st, unlocked, { canShare = false } = {}) {
  if (!unlocked.length) return;
  const confetti = h('div', { class: 'confetti', 'aria-hidden': 'true' }, Array.from({ length: 22 }, (_, i) => {
    const piece = h('i');
    piece.style.setProperty('--x', `${(i * 41) % 100}%`);
    piece.style.setProperty('--d', `${(i % 6) * 0.12}s`);
    return piece;
  }));
  const one = unlocked.length === 1;
  openModal(h('div', { class: 'celebrate' }, confetti,
    h('div', { class: 'big-emoji' }, '🎁'),
    h('h2', {}, one ? `${st.first_name} ${g(st, 'קיבל', 'קיבלה', 'קיבל/ה')} מדבקה חדשה!`
      : `${st.first_name} ${g(st, 'קיבל', 'קיבלה', 'קיבל/ה')} ${unlocked.length} מדבקות חדשות!`),
    h('div', { class: 'unlocked' },
      unlocked.map((a) => h('div', { class: `unlocked-item ${tierClass(a.level)}` },
        stickerMedallion(a.key, a.level, { size: 58, tierName: a.tier.name }),
        h('span', {}, `${a.name} · רמת ${a.tier.name}`),
        canShare && !one ? h('button', { class: 'link small', 'aria-label': `שיתוף ${a.name}`, onclick: () => shareSticker(st, a) }, '📤 שיתוף') : null))),
    h('div', { class: 'row center-row' },
      canShare && one ? h('button', { class: 'share-btn', onclick: () => shareSticker(st, unlocked[0]) }, '📤 שיתוף ההישג') : null,
      h('button', { class: 'primary big', onclick: closeModal }, 'יופי! 😊'))));
}

// ----- evening reminder (Web Push) on the parent link -----

const b64urlToBytes = (s) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

async function currentPushSubscription() {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Compact clickable card for evening reminder that opens a dedicated full-stage modal on click. */
function reminderCard(st, apiBase) {
  const card = h('section', { class: 'fam-card compact-launcher-card reminder-card', hidden: true });
  const busy = (btn, on) => { btn.disabled = on; };
  let lastStatus = null;
  let modalBodyEl = null;

  const bellIcon = () => s('svg', {
    viewBox: '0 0 24 24', width: '20', height: '20', 'aria-hidden': 'true',
    fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  },
  s('path', { d: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9' }),
  s('path', { d: 'M13.73 21a2 2 0 0 1-3.46 0' }));

  function buildModalContent(status) {
    const explain = h('div', { class: 'muted small' },
      h('p', {}, `אם עוד לא נרשמה היום קריאה בבית, תגיע התראה למכשיר הזה: "עוד לא שמעתם את ${st.first_name} ${g(st, 'קורא', 'קוראת', 'קורא/ת')}". כל בן משפחה יכול להפעיל בטלפון שלו.`),
      h('p', { class: 'reminder-when' }, `⏰ ${status.schedule}.`));

    let actionPart;
    if (!pushSupported()) {
      actionPart = isIOS() && !isStandalone()
        ? h('div', { class: 'ios-steps' },
          h('strong', {}, 'באייפון מפעילים כך:'),
          h('ol', {},
            h('li', {}, 'פותחים את הקישור הזה בספארי.'),
            h('li', {}, 'לוחצים על כפתור השיתוף ', h('span', { class: 'kbd' }, '⬆️'), ' ובוחרים "הוספה למסך הבית".'),
            h('li', {}, 'פותחים את "בקצב הקריאה" מהמסך הבית ולוחצים כאן על "הפעלת תזכורת".')),
          h('p', { class: 'muted small' }, 'נדרש iOS 16.4 ומעלה.'))
        : h('p', { class: 'small' }, 'הדפדפן הזה לא תומך בהתראות. נסו לפתוח את הקישור בכרום או בספארי מעודכן.');
    } else if (Notification.permission === 'denied') {
      actionPart = h('p', { class: 'small warn-text' }, 'ההתראות חסומות במכשיר הזה. כדי להפעיל, מאשרים התראות לאתר בהגדרות הדפדפן ומרעננים את העמוד.');
    } else if (status.subscribed) {
      const testBtn = h('button', {}, '🔔 שליחת התראת ניסיון');
      const offBtn = h('button', { class: 'link danger' }, 'ביטול התזכורת');
      testBtn.addEventListener('click', async () => {
        busy(testBtn, true);
        try { const sub = await currentPushSubscription(); await api('POST', `${apiBase}/push/test`, { endpoint: sub?.endpoint || '' }); toast('נשלחה התראת ניסיון 📬'); }
        catch (e) { toast(e.message); if (e.status === 410 || e.status === 404) render(); }
        finally { busy(testBtn, false); }
      });
      offBtn.addEventListener('click', async () => {
        busy(offBtn, true);
        try {
          const sub = await currentPushSubscription();
          // The browser subscription is kept: the same phone may get reminders for a sibling's link too.
          await api('POST', `${apiBase}/push/unsubscribe`, { endpoint: sub?.endpoint || '' });
          toast('התזכורת בוטלה במכשיר הזה');
        } catch (e) { toast(e.message); }
        render();
      });
      actionPart = h('div', { class: 'grid' },
        h('p', { class: 'reminder-on' }, '✅ התזכורת פעילה במכשיר הזה'),
        h('div', { class: 'row' }, testBtn, offBtn));
    } else {
      const onBtn = h('button', { class: 'primary big' }, '🔔 הפעלת תזכורת במכשיר הזה');
      onBtn.addEventListener('click', async () => {
        busy(onBtn, true);
        try {
          const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
          await navigator.serviceWorker.ready;
          if (await Notification.requestPermission() !== 'granted') { toast('לא אושרו התראות'); return render(); }
          const key = b64urlToBytes(status.publicKey);
          let sub;
          try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); }
          catch (e) {
            // An old subscription made with a different key: replace it.
            const old = await reg.pushManager.getSubscription();
            if (!old) throw e;
            await old.unsubscribe();
            sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
          }
          await api('POST', `${apiBase}/push/subscribe`, { subscription: sub.toJSON() });
          toast('מעולה! התזכורת הופעלה 🔔');
        } catch (e) { toast(e.message || 'ההפעלה נכשלה'); }
        finally { busy(onBtn, false); }
        render();
      });
      actionPart = h('div', { class: 'row' }, onBtn);
    }

    const statusText = !pushSupported()
      ? (isIOS() && !isStandalone() ? 'נדרשת הוספה למסך הבית' : 'לא נתמך בדפדפן')
      : Notification.permission === 'denied' ? 'התראות חסומות'
        : status.subscribed ? 'פעילה במכשיר זה ✓' : 'כבויה כרגע';

    return [
      h('div', { class: 'pw-studio-head pw-stage-banner' },
        h('div', { class: 'pw-studio-bar' },
          h('div', { class: 'pw-studio-title' },
            h('span', { class: 'pw-stage-ic', 'aria-hidden': 'true' }, bellIcon()),
            h('strong', {}, 'תזכורת ערב לקריאה')),
          h('div', { class: 'pw-studio-actions' },
            h('span', { class: 'pw-live-pts' }, statusText),
            h('button', { type: 'button', class: 'pw-close', 'aria-label': 'סגירה', onclick: closeModal }, 'חזרה ✕'))),
        h('div', { class: 'pw-hub-sub' }, `התראה עדינה למכשיר זה בימים שעוד לא נרשמה קריאה ל${st.first_name}`)),
      h('div', { class: 'pw-hub-body' },
        h('div', { class: 'card' }, explain, actionPart)),
    ];
  }

  function openReminderModal() {
    if (!lastStatus) return;
    modalBodyEl = h('div', { class: 'pw-studio' }, ...buildModalContent(lastStatus));
    openModal(modalBodyEl);
    $modal.classList.add('pw-studio-dialog');
    $modal.addEventListener('close', () => { modalBodyEl = null; }, { once: true });
  }

  async function render() {
    let status;
    try {
      const sub = pushSupported() ? await currentPushSubscription() : null;
      status = await api('POST', `${apiBase}/push/status`, { endpoint: sub?.endpoint || '' });
    } catch { return; }
    if (!status.enabled) { card.hidden = true; return; }
    lastStatus = status;
    card.hidden = false;

    const isOn = pushSupported() && Notification.permission !== 'denied' && status.subscribed;
    const isDenied = pushSupported() && Notification.permission === 'denied';
    const badgeCls = isOn ? 'badge ok' : isDenied ? 'badge warn' : 'badge';
    const badgeText = isOn ? 'פעילה ✓' : isDenied ? 'חסומה' : 'להפעלה';
    const subText = isOn
      ? `פעילה במכשיר זה · ${status.schedule}`
      : `תזכורת עדינה בערב אם עוד לא קראנו היום · ${status.schedule}`;

    card.replaceChildren(
      h('button', { type: 'button', class: 'pw-enter-bar compact-card-btn', onclick: openReminderModal },
        h('span', { class: 'pw-enter-main' },
          h('span', { class: `pw-mini-ic compact-ic${isOn ? ' tone-olive' : ''}`, 'aria-hidden': 'true' }, bellIcon()),
          h('span', { class: 'pw-enter-text' },
            h('span', { class: 'row' }, h('strong', {}, 'תזכורת ערב'), h('span', { class: badgeCls }, badgeText)),
            h('span', { class: 'small muted' }, subText))),
        h('span', { class: 'pw-enter-arrow', 'aria-hidden': 'true' }, '←')));

    if (modalBodyEl && $modal.open) {
      modalBodyEl.replaceChildren(...buildModalContent(status));
    }
  }
  render();
  return card;
}

/** Compact clickable card for weekly reading minutes that opens a dedicated full-stage chart modal. */
function weeklyMinutesCard(st, stats) {
  const weeks = stats.weeks || [];
  const goal = stats.weekly_goal;
  const nonZero = weeks.filter((w) => w.minutes > 0);
  const avgWeek = nonZero.length ? Math.round(nonZero.reduce((sum, w) => sum + w.minutes, 0) / nonZero.length) : 0;
  const bestWeek = weeks.reduce((m, w) => Math.max(m, w.minutes), 0);
  const metWeeks = goal ? weeks.filter((w) => w.minutes >= goal).length : 0;
  const recent = weeks.slice(-6);
  const maxRecent = Math.max(...recent.map((w) => w.minutes), goal || 0, 1);

  const chartIcon = () => s('svg', {
    viewBox: '0 0 24 24', width: '20', height: '20', 'aria-hidden': 'true',
    fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  },
  s('path', { d: 'M18 20V10M12 20V4M6 20v-6' }));

  const openChartModal = () => {
    const root = h('div', { class: 'pw-studio' },
      h('div', { class: 'pw-studio-head pw-stage-banner' },
        h('div', { class: 'pw-studio-bar' },
          h('div', { class: 'pw-studio-title' },
            h('span', { class: 'pw-stage-ic', 'aria-hidden': 'true' }, chartIcon()),
            h('strong', {}, `דקות קריאה בכל שבוע · ${st.first_name}`)),
          h('div', { class: 'pw-studio-actions' },
            goal ? h('span', { class: 'pw-live-pts' }, `יעד: ${goal} דק׳ לשבוע`) : null,
            h('button', { type: 'button', class: 'pw-close', 'aria-label': 'סגירה', onclick: closeModal }, 'חזרה ✕'))),
        h('div', { class: 'pw-hub-sub' }, 'מעקב שבועי אחר סך דקות הקריאה — עמודות ירוקות מציינות עמידה ביעד')),
      h('div', { class: 'pw-hub-body' },
        h('div', { class: 'stats weekly-modal-stats' },
          h('div', { class: 'stat' }, h('div', { class: 'label' }, 'השבוע'), h('div', { class: 'value' }, `${stats.week_minutes} דק׳`)),
          h('div', { class: 'stat' }, h('div', { class: 'label' }, 'ממוצע שבועי'), h('div', { class: 'value' }, `${avgWeek} דק׳`)),
          h('div', { class: 'stat' }, h('div', { class: 'label' }, 'שיא שבועי'), h('div', { class: 'value' }, `${bestWeek} דק׳`)),
          goal ? h('div', { class: 'stat' }, h('div', { class: 'label' }, 'שבועות ביעד'), h('div', { class: 'value up' }, metWeeks)) : null),
        h('div', { class: 'card' }, barChart(weeks, goal))));
    openModal(root);
    $modal.classList.add('pw-studio-dialog');
  };

  const sparkline = h('div', { class: 'mini-spark', 'aria-hidden': 'true' },
    recent.map((w) => {
      const bar = h('span', { class: goal && w.minutes >= goal ? 'met' : '' });
      bar.style.setProperty('height', `${Math.max(14, Math.round((w.minutes / maxRecent) * 100))}%`);
      return bar;
    }));

  return h('section', { class: 'fam-card compact-launcher-card' },
    h('button', { type: 'button', class: 'pw-enter-bar compact-card-btn', onclick: openChartModal },
      h('span', { class: 'pw-enter-main' },
        h('span', { class: 'pw-mini-ic compact-ic tone-navy', 'aria-hidden': 'true' }, chartIcon()),
        h('span', { class: 'pw-enter-text' },
          h('span', { class: 'row' },
            h('strong', {}, 'דקות קריאה בכל שבוע'),
            h('span', { class: 'badge ok' }, `השבוע: ${stats.week_minutes} דק׳`)),
          h('span', { class: 'small muted' }, bestWeek
            ? `ממוצע ${avgWeek} דק׳ · שיא ${bestWeek} דק׳${goal ? ` · ${metWeeks} שבועות ביעד` : ''}`
            : 'לחיצה לפתיחת הגרף השבועי המלא'))),
      h('span', { class: 'row compact-end' },
        sparkline,
        h('span', { class: 'pw-enter-arrow', 'aria-hidden': 'true' }, '←'))));
}

const reportFamilyVisit = createVisitReporter((token, visit_id) =>
  api('POST', `/api/family/${encodeURIComponent(token)}/visits`, { visit_id }));
let visibleFamilyToken = null;
function recordVisibleFamilyVisit(attempt = 0) {
  if (!visibleFamilyToken || document.visibilityState !== 'visible') return;
  reportFamilyVisit(visibleFamilyToken).catch(() => {
    if (attempt < 2) setTimeout(() => recordVisibleFamilyVisit(attempt + 1), 5000);
  });
}
window.addEventListener('online', () => recordVisibleFamilyVisit());
document.addEventListener('visibilitychange', () => recordVisibleFamilyVisit());

async function familyView(token, { celebrateAfter = false } = {}) {
  $nav.replaceChildren();
  document.body.classList.add('family');
  let data;
  try { data = await api('GET', `/api/family/${encodeURIComponent(token)}`); }
  catch (e) {
    $app.replaceChildren(h('div', { class: 'card login' }, h('h1', {}, 'הקישור אינו זמין'), h('p', {}, e.message)));
    return;
  }
  const { student: st, readings, stats, practice } = data;
  familyToken = token;
  document.title = `הכרטיס של ${st.first_name} – בקצב הקריאה`;
  const achievements = computeAchievements(readings, st, stats);
  const newIds = takeNewIds(st, earnedIds(achievements));
  const api$ = `/api/family/${encodeURIComponent(token)}`;
  const add = () => familyReadingForm({
    st, onSave: async (d) => { await api('POST', `${api$}/readings`, d); closeModal(); await familyView(token, { celebrateAfter: true }); },
  });
  const onDelete = async (r) => {
    if (!(await confirmDialog('למחוק את הרישום?', 'מחיקה'))) return;
    try { await api('DELETE', `${api$}/readings/${r.id}`); toast('נמחק'); familyView(token); }
    catch (e) { toast(e.message); }
  };

  let currentPractice = practice;
  const practiceMount = h('div', { id: 'practice-station' });
  const heroRankBadgeMount = h('div', { class: 'fam-rank-badge-wrap' });
  const heroRankMeterMount = h('div');
  const heroActionMount = h('div', { class: 'fam-hero-actions' });
  const openStudentStudio = (game = 'builder', wordId = null, difficulty = 'normal') => openPracticeStudio({
    student: st,
    practice: currentPractice,
    initialGame: game,
    initialWordId: wordId,
    difficulty,
    submitPractice: (body) => api('POST', `${api$}/practice`, body),
    onUpdated: (nextPractice) => { currentPractice = nextPractice; renderPractice(); },
    openModal, closeModal, toast,
  });
  const renderPractice = () => {
    const activeCount = (currentPractice?.words || []).filter((w) => w.status === 'active').length;
    const pyramidCount = (currentPractice?.pyramid_sentences || []).length;
    const pts = currentPractice?.stats?.points || 0;
    const hasGames = activeCount > 0 || pyramidCount > 0;
    const rank = rankForPoints(pts, st.gender);

    $nav.replaceChildren(h('span', { class: 'bar-pts-pill' }, `⭐ ${rank.points} נק׳`));
    heroRankBadgeMount.replaceChildren(
      h('span', { class: 'staff-rank-pill fam-banner-rank-pill' }, `${rank.icon} דרגה ${rank.level} · ${rank.title}`));

    const fill = h('span');
    fill.style.setProperty('width', `${Math.round((rank.next ? rank.next.progress : 1) * 100)}%`);
    heroRankMeterMount.replaceChildren(
      h('div', { class: 'fam-banner-meter' },
        h('div', { class: 'fam-banner-meter-top' },
          h('span', { class: 'fam-banner-pts' }, `⭐ ${rank.points} נקודות`),
          h('span', { class: 'fam-banner-next' }, rank.next
            ? `עוד ${rank.next.remaining} נק׳ לדרגת ${rank.next.title}`
            : '👑 הגעת לדרגה הגבוהה ביותר!')),
        h('div', { class: 'fam-banner-bar' }, fill)));

    const playLabel = activeCount
      ? `▶ מתחילים לתרגל (${activeCount} מילים${pyramidCount ? ' · פירמידה' : ''})`
      : '▶ פירמידת המשפט';
    heroActionMount.replaceChildren(...[
      hasGames ? h('button', {
        type: 'button',
        class: 'cta pw-hero-btn',
        onclick: () => openStudentStudio('hub'),
      }, playLabel) : null,
      h('button', {
        type: 'button',
        class: hasGames ? 'btn fam-banner-add' : 'cta',
        onclick: add,
      }, '+ הוספת קריאה'),
    ].filter(Boolean));

    const card = practiceStationCard({
      student: st,
      practice: currentPractice,
      onStart: (game, wordId, difficulty) => openStudentStudio(game, wordId, difficulty),
      showRank: false,
    });
    practiceMount.replaceChildren(...(card ? [card] : []));
  };
  renderPractice();

  const LOG_PREVIEW = 6;
  const logList = h('ul', { class: 'log' }, readings.slice(0, LOG_PREVIEW).map((r) => readingItem(r, { onDelete })));
  const showAll = readings.length > LOG_PREVIEW ? h('button', { class: 'link', onclick: () => {
    logList.replaceChildren(...readings.map((r) => readingItem(r, { onDelete }))); showAll.remove();
  } }, `הצגת כל ${readings.length} הרישומים`) : null;

  $app.replaceChildren(
    h('section', { class: 'staff-banner-card fam-banner-hero' },
      h('div', { class: 'staff-student-hero fam-banner-stage' },
        h('img', {
          class: 'staff-student-img fam-banner-img',
          src: '/student-staff-banner.jpg',
          alt: 'תלמידי בית ספר המגינים חולון קוראים ספר יחד',
          width: 2000,
          height: 476,
        }),
        h('div', { class: 'staff-student-overlay fam-banner-overlay' },
          heroRankBadgeMount,
          h('h1', {}, `ספר הקריאה של ${st.first_name}`),
          h('p', { class: 'fam-banner-encourage' }, encouragement(st, stats)))),
      h('div', { class: 'fam-banner-panel' },
        heroRankMeterMount,
        heroActionMount)),
    practiceMount,
    weekCard(st, stats, readings),
    funFacts(st, stats, readings),
    paceJourney(st, stats),
    stickersSection(st, achievements, { newIds, canShare: true, stats, readings }),
    weeklyMinutesCard(st, stats),
    reminderCard(st, api$),
    h('section', { class: 'fam-card' },
      h('div', { class: 'row spread' }, h('h2', {}, 'יומן הקריאה'), h('button', { onclick: add }, '+ הוספה')),
      readings.length ? [logList, showAll] : h('p', { class: 'empty' }, 'עוד אין רישומים. לוחצים על "+ הוספת קריאה" ומתחילים!')),
    h('p', { class: 'muted small center fam-privacy-note' }, '🔒 הקישור הזה אישי ומיועד למשפחה בלבד. אין להעביר אותו לאחרים.'),
    h('button', { type: 'button', class: 'fab-add-reading', onclick: add },
      h('span', { class: 'fab-plus', 'aria-hidden': 'true' }, '+'),
      h('span', {}, 'הוספת קריאה')),
  );
  visibleFamilyToken = token;
  recordVisibleFamilyVisit();
  const unlocked = newlyUnlocked(achievements, newIds);
  // Tapping the evening reminder opens /p/<token>#add: go straight to the add-reading form.
  if (location.hash === '#add') { history.replaceState(null, '', location.pathname); add(); return; }
  if (celebrateAfter) celebrate(st, stats, unlocked);
  // Stickers earned since this device last opened the link (e.g. from a reading logged at school).
  else newStickersModal(st, unlocked, { canShare: true });
}

// ---------- staff ----------

let me = null;
const isAdmin = () => me && (me.role === 'owner' || me.role === 'admin');
const ROLE_LABELS = { owner: 'בעלים', admin: 'מנהל/ת מערכת', teacher: 'צוות חינוכי' };

function renderNav() {
  if (!me) { $nav.replaceChildren(); return; }
  const here = location.hash || '#/';
  const link = (href, label) => h('a', { class: `btn${here === href || (href === '#/' && here.startsWith('#/student/')) ? ' active' : ''}`, href }, label);
  const items = h('div', { class: 'nav-items', id: 'nav-items' },
    h('span', { class: 'who' }, me.display_name || me.email),
    link('#/', 'תלמידים'),
    link('#/certificates', 'תעודות'),
    link('#/attention', 'תשומת לב השבוע'),
    link('#/mapping', 'מיפוי כיתתי'),
    link('#/texts', 'טקסטים'),
    isAdmin() ? link('#/users', 'הרשאות') : null,
    me.open_access ? null : h('button', { onclick: async () => { await api('POST', '/api/logout'); me = null; location.hash = '#/'; route(); } }, 'יציאה'));
  // On mobile the items collapse into a menu opened by this button (hidden on wide screens via CSS).
  const toggle = h('button', { class: 'nav-toggle', 'aria-label': 'תפריט', 'aria-expanded': 'false', 'aria-controls': 'nav-items' },
    h('span', { class: 'burger', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')));
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !$nav.classList.contains('open');
    $nav.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
  });
  items.addEventListener('click', (e) => { if (e.target.closest('a, button')) closeNav(); });
  $nav.replaceChildren(toggle, items);
}

function closeNav() {
  $nav.classList.remove('open');
  $nav.querySelector('.nav-toggle')?.setAttribute('aria-expanded', 'false');
}
document.addEventListener('click', (e) => { if (!$nav.contains(e.target)) closeNav(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNav(); });

const LOGIN_ERRORS = {
  not_allowed: 'לחשבון Google הזה אין הרשאת גישה. פנו לבעלים או למנהל/ת המערכת כדי לקבל הרשאה.',
  account_mismatch: 'כתובת המייל מורשית, אבל חשבון Google לא תואם לחשבון שקושר להרשאה בעבר. פנו לבעלים לבדיקת קישור החשבון.',
  cancelled: 'הכניסה בוטלה.',
  failed: 'הכניסה נכשלה. נסו שוב.',
  not_configured: 'הכניסה עם Google עדיין לא הוגדרה בשרת.',
};

function googleLogo() {
  return s('svg', { viewBox: '0 0 48 48', width: 20, height: 20, 'aria-hidden': 'true' },
    s('path', { fill: '#EA4335', d: 'M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z' }),
    s('path', { fill: '#4285F4', d: 'M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z' }),
    s('path', { fill: '#FBBC05', d: 'M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z' }),
    s('path', { fill: '#34A853', d: 'M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z' }));
}

async function loginView() {
  const params = new URLSearchParams(location.search);
  const errorCode = params.get('login_error');
  let loginError = LOGIN_ERRORS[errorCode];
  if (params.has('login_error')) history.replaceState(null, '', location.pathname + location.hash);
  const config = await api('GET', '/api/auth/config').catch(() => ({}));
  if (loginError && config.loginFailure?.code === errorCode) {
    const email = config.loginFailure.email;
    loginError = errorCode === 'not_allowed'
      ? `Google זיהה את החשבון ${email}, אך לכתובת הזו לא נמצאה הרשאה באפליקציה. יש להשוות את הכתובת במדויק לרשימת ההרשאות, כולל נקודות ואיות. אפשר ללחוץ שוב על כניסה ולבחור חשבון אחר.`
      : `Google זיהה את החשבון ${email}. ${loginError}`;
  }

  const err = errorBox();
  if (loginError) showError(err, { message: loginError });
  const card = h('div', { class: 'card login grid' },
    h('h1', {}, 'כניסת צוות'),
    h('p', { class: 'muted small' }, 'הורים נכנסים דרך הקישור האישי שקיבלו מבית הספר.'),
    err,
    config.google
      ? h('a', { class: 'btn google', href: '/api/auth/google' }, googleLogo(), h('span', {}, 'היכנס באמצעות Google'))
      : h('p', { class: 'muted small' }, 'הכניסה עם Google עדיין לא הוגדרה.'));

  if (config.devLogin) {
    const devErr = errorBox();
    const form = h('form', { class: 'grid dev-login' },
      h('p', { class: 'small muted' }, 'מצב פיתוח מקומי: כניסה לפי מייל, בלי Google.'),
      h('input', { name: 'email', type: 'email', required: true, dir: 'ltr', placeholder: 'email@example.com', 'aria-label': 'מייל' }),
      devErr, h('button', { type: 'submit' }, 'כניסה (פיתוח)'));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api('POST', '/api/auth/dev', formData(form)); me = null; route(); }
      catch (ex) { showError(devErr, ex); }
    });
    card.append(form);
  }
  $app.replaceChildren(card);
}

function studentForm(initial, onSaved) {
  const err = errorBox();
  const v = (k, d = '') => initial?.[k] ?? d;
  const form = h('form', { class: 'grid' },
    h('h2', {}, initial ? 'עריכת פרטי תלמיד/ה' : 'תלמיד/ה חדש/ה'),
    h('div', { class: 'form-grid' },
      h('label', {}, 'שם פרטי', h('input', { name: 'first_name', required: true, maxLength: 60, value: v('first_name') })),
      h('label', {}, 'שם משפחה', h('input', { name: 'last_name', required: true, maxLength: 60, value: v('last_name') })),
      h('label', {}, 'בן / בת (לניסוח הפנייה להורים)', h('select', { name: 'gender' },
        h('option', { value: '' }, '—'),
        h('option', { value: 'f', selected: v('gender') === 'f' }, 'בת'),
        h('option', { value: 'm', selected: v('gender') === 'm' }, 'בן'))),
      h('label', {}, 'שכבה', h('input', { name: 'grade', maxLength: 20, value: v('grade'), placeholder: 'לדוגמה: ב' })),
      h('label', {}, 'כיתה', h('input', { name: 'class_name', maxLength: 40, value: v('class_name'), placeholder: 'לדוגמה: ב2' })),
      h('label', {}, 'יעד קצב (מילים בדקה)', h('input', { type: 'number', name: 'wcpm_goal', min: 0, max: 400, value: v('wcpm_goal') })),
      h('label', {}, 'יעד דקות שבועי', h('input', { type: 'number', name: 'weekly_minutes_goal', min: 0, max: 3000, value: v('weekly_minutes_goal', 60) })),
      h('label', { class: 'wide' }, 'הערות צוות (לא מוצגות להורים)', h('textarea', { name: 'notes', maxLength: 2000 }, v('notes'))),
      initial ? h('label', { class: 'wide row' }, h('input', { type: 'checkbox', name: 'active', checked: !!initial.active }), 'תלמיד/ה פעיל/ה (כשלא פעיל/ה – קישור ההורים מושבת)') : null,
    ),
    err,
    h('div', { class: 'row spread' },
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'שמירה'), h('button', { type: 'button', onclick: closeModal }, 'ביטול')),
      initial && isAdmin() ? h('button', { type: 'button', class: 'danger', onclick: async () => {
        if (!(await confirmDialog(`למחוק לצמיתות את ${fullName(initial)} ואת כל רישומי הקריאה?`, 'מחיקה לצמיתות'))) return;
        await api('DELETE', `/api/students/${initial.id}`); toast('נמחק'); location.hash = '#/';
      } }, 'מחיקת תלמיד/ה') : null));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const d = formData(form);
      const res = initial ? await api('PUT', `/api/students/${initial.id}`, d) : await api('POST', '/api/students', d);
      closeModal(); onSaved(res);
    } catch (ex) { showError(err, ex); }
  });
  openModal(form);
}

async function dashboard() {
  const { students } = await api('GET', '/api/students');
  // By class, then alphabetically by first name (Hebrew order; ג2 before ג10). Students without a class last.
  const he = (x, y) => (x || '').localeCompare(y || '', 'he', { numeric: true });
  students.sort((x, y) => (y.active - x.active) || (!x.class_name - !y.class_name) || he(x.class_name, y.class_name)
    || he(x.first_name, y.first_name) || he(x.last_name, y.last_name));
  const classes = [...new Set(students.map((s) => s.class_name).filter(Boolean))].sort(he);
  const search = h('input', { type: 'search', placeholder: 'חיפוש לפי שם…', 'aria-label': 'חיפוש' });
  const classSel = h('select', { 'aria-label': 'סינון לפי כיתה' }, h('option', { value: '' }, 'כל הכיתות'),
    classes.map((c) => h('option', { value: c }, c)));
  const tbody = h('tbody');

  const draw = () => {
    const q = search.value.trim();
    const list = students.filter((st) => (!q || fullName(st).includes(q)) && (!classSel.value || st.class_name === classSel.value));
    tbody.replaceChildren(...list.map((st) => {
      const t = st.stats;
      const ago = daysAgo(t.last_read_on);
      const pct = t.weekly_goal ? Math.round((t.week_minutes / t.weekly_goal) * 100) : null;
      const initial = (st.first_name || '?').trim().charAt(0);
      const tone = `av-${st.id % 4}`;
      return h('tr', { class: `clickable${st.active ? '' : ' inactive'}`, onclick: () => { location.hash = `#/student/${st.id}`; } },
        h('td', {}, h('div', { class: 'st-name-cell' },
          h('span', { class: `st-avatar ${tone}`, 'aria-hidden': 'true' }, initial),
          h('strong', {}, fullName(st)))),
        h('td', {}, st.class_name || '—'),
        h('td', {}, `${t.week_minutes}${t.weekly_goal ? ` / ${t.weekly_goal}` : ''}`,
          pct !== null ? h('span', { class: `badge ${pct >= 100 ? 'ok' : ''}` }, ` ${pct}%`) : null),
        h('td', {}, t.wcpm_latest ?? '—', t.wcpm_goal ? h('span', { class: 'muted small' }, ` / ${t.wcpm_goal}`) : null),
        h('td', { class: 'hide-sm' }, t.wcpm_change != null && t.wcpm_series.length > 1
          ? h('span', { class: t.wcpm_change >= 0 ? 'up' : 'down' }, `${t.wcpm_change >= 0 ? '+' : ''}${t.wcpm_change}`) : '—'),
        h('td', { class: 'hide-sm' }, t.streak || '—'),
        h('td', {}, h('span', { class: `badge ${ago === null || ago > 4 ? 'warn' : ''}` }, daysAgoText(t.last_read_on))),
      );
    }));
    if (!list.length) tbody.append(h('tr', {}, h('td', { colSpan: 7, class: 'empty' }, students.length ? 'אין תוצאות' : 'עוד אין תלמידים. הוסיפו את הראשון/ה!')));
  };
  for (const el of [search, classSel]) el.addEventListener('input', draw);

  const active = students.filter((st) => st.active);
  const readThisWeek = active.filter((st) => st.stats.week_minutes > 0).length;
  const metGoal = active.filter((st) => st.stats.weekly_goal && st.stats.week_minutes >= st.stats.weekly_goal).length;
  const quiet = active.filter((st) => { const a = daysAgo(st.stats.last_read_on); return a === null || a > 4; }).length;

  $app.replaceChildren(
    h('section', { class: 'staff-banner-card' },
      h('div', { class: 'staff-banner-media' },
        h('img', {
          class: 'staff-banner-img',
          src: '/staff-banner.jpg',
          alt: 'תלמידי בית ספר המגינים חולון קוראים יחד',
          width: 2000,
          height: 476,
        })),
      h('div', { class: 'staff-banner-bar' },
        h('div', { class: 'staff-banner-meta' },
          h('h1', {}, 'כרטיסי קריאה'),
          h('p', { class: 'staff-banner-sub' }, `${active.length} תלמידים פעילים · ${readThisWeek} קראו השבוע · ${metGoal} עמדו ביעד`)),
        h('div', { class: 'staff-banner-actions' },
          h('a', { class: 'btn', href: '#/certificates' }, '🏆 הנפקת תעודות'),
          h('a', { class: 'btn', href: '#/attention' }, '♡ למי כדאי לשים לב השבוע?'),
          h('a', { class: 'btn', href: '#/mapping' }, '📊 מיפוי כיתתי'),
          h('button', { class: 'cta', onclick: () => studentForm(null, (r) => { location.hash = `#/student/${r.id}`; }) }, '+ תלמיד/ה חדש/ה')))),
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'תלמידים פעילים'), h('div', { class: 'value' }, active.length)),
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'קראו השבוע'), h('div', { class: 'value' }, readThisWeek)),
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'עמדו ביעד השבועי'), h('div', { class: 'value' }, metGoal)),
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'לא קראו 5+ ימים'), h('div', { class: `value ${quiet ? 'down' : ''}` }, quiet))),
    h('section', { class: 'card' },
      h('div', { class: 'row' }, search, classSel),
      h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'שם'), h('th', {}, 'כיתה'), h('th', {}, 'דקות השבוע'), h('th', {}, 'קצב אחרון'),
          h('th', { class: 'hide-sm' }, 'שינוי בקצב'), h('th', { class: 'hide-sm' }, 'רצף'), h('th', {}, 'קריאה אחרונה'))),
        tbody))),
  );
  draw();
}

function parentLinkSection(st) {
  const body = h('div', { class: 'grid' });
  const showLink = (token) => {
    const url = `${location.origin}/p/${token}`;
    const input = h('input', { readOnly: true, value: url, 'aria-label': 'קישור להורים', onfocus: (e) => e.target.select() });
    const message = `שלום, זה הקישור האישי לכרטיס הקריאה של ${st.first_name}. כאן אפשר לרשום כל פעם ש${st.first_name} קורא/ת בקול ולעקוב אחרי ההתקדמות:\n${url}`;
    body.replaceChildren(
      h('div', { class: 'linkbox' }, input,
        h('a', { class: 'btn primary-link', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'פתיחת כרטיס התלמיד ↗'),
        h('button', { onclick: async () => { await navigator.clipboard.writeText(url); toast('הקישור הועתק'); } }, 'העתקה'),
        h('a', { class: 'btn', href: `https://wa.me/?text=${encodeURIComponent(message)}`, target: '_blank', rel: 'noopener noreferrer' }, 'שליחה בוואטסאפ')),
      h('div', { class: 'row' },
        h('span', { class: 'muted small' }, 'קישור דלף או נשלח בטעות? יצירת קישור חדש מבטלת מיד את הקודם.'),
        h('button', { class: 'danger', onclick: async () => {
          if (!(await confirmDialog('ליצור קישור חדש? הקישור הקודם יפסיק לעבוד ויהיה צריך לשלוח להורים את החדש.', 'יצירת קישור חדש'))) return;
          const { token: t } = await api('POST', `/api/students/${st.id}/parent-link`);
          showLink(t); toast('נוצר קישור חדש');
        } }, 'יצירת קישור חדש')));
  };
  body.append(
    h('p', { class: 'muted small' }, 'הקישור מאפשר להורים לצפות ולרשום קריאה בכרטיס הזה בלבד, ללא סיסמה. הקישור מוצפן ואינו כולל את שם התלמיד/ה.'),
    h('button', { onclick: async () => showLink((await api('GET', `/api/students/${st.id}/parent-link`)).token) }, '🔗 הצגת הקישור להורים'));
  if (!st.active) body.prepend(h('p', { class: 'error' }, 'התלמיד/ה מסומן/ת כלא פעיל/ה – הקישור מושבת כרגע.'));
  return h('section', { class: 'card' }, h('h2', {}, 'קישור אישי להורים'), body);
}

function studentPracticeSection(st, readings, practice, { onOpenPicker, onOpenPyramidPicker, onStartPractice, onReload }) {
  const words = practice?.words || [];
  const active = words.filter((w) => w.status === 'active');
  const mastered = words.filter((w) => w.status === 'mastered');
  const pyramidSentences = practice?.pyramid_sentences || [];
  const stats = practice?.stats || { points: 0, sessions: 0 };

  const wordRow = (w) => {
    const info = analyzeWord(w.word, { customSyllables: w.syllables, focusCluster: w.focus_cluster, teacherTip: w.teacher_tip });
    return h('div', { class: `pw-staff-word${w.status === 'mastered' ? ' is-mastered' : ''}` },
      h('div', { class: 'pw-staff-word-main' },
        h('div', { class: 'row' },
          h('span', { class: 'pw-staff-word-text', dir: 'rtl' }, w.word),
          starsBar(w.mastery),
          w.status === 'mastered' ? h('span', { class: 'badge ok' }, 'נלמד') : null),
        h('div', { class: 'small muted' }, info.syllables.join(' · ')),
        w.context_sentence ? h('div', { class: 'small muted', dir: 'rtl' }, `📖 ${w.context_sentence}`) : null,
        w.teacher_tip ? h('div', { class: 'small pw-staff-tip' }, `📝 ${w.teacher_tip}`) : null,
        h('div', { class: 'small muted' }, w.practice_count ? `תורגל ${w.practice_count} פעמים` : 'עוד לא תורגל')),
      h('div', { class: 'row' },
        w.status === 'active'
          ? h('button', {
            class: 'link',
            onclick: async () => { await api('PUT', `/api/practice-words/${w.id}`, { status: 'mastered' }); toast('סומן כשליטה 🏆'); onReload(); },
          }, '✓ שליטה')
          : h('button', {
            class: 'link',
            onclick: async () => { await api('PUT', `/api/practice-words/${w.id}`, { status: 'active' }); toast('הוחזר לאימון'); onReload(); },
          }, 'החזרה לאימון'),
        h('button', {
          class: 'link danger',
          onclick: async () => {
            if (!(await confirmDialog(`להסיר את "${w.word}" ממילות האימון?`, 'הסרה'))) return;
            await api('DELETE', `/api/practice-words/${w.id}`); toast('הוסר'); onReload();
          },
        }, 'הסרה')));
  };

  let staffDifficulty = 'normal';
  const launcher = h('div', { class: 'pw-staff-launcher' });
  const renderLauncher = () => {
    const games = availableGamesFor(active, pyramidSentences);
    if (!games.length) { launcher.replaceChildren(); return; }
    const isCh = staffDifficulty === 'challenge';
    launcher.replaceChildren(
      h('div', { class: 'pw-diff-bar' },
        h('span', { class: 'small muted' }, 'רמת קושי לתרגול:'),
        h('div', { class: 'pw-diff-switch', role: 'radiogroup', 'aria-label': 'רמת קושי' },
          h('button', { type: 'button', role: 'radio', 'aria-checked': String(!isCh), class: !isCh ? 'on' : '', onclick: () => { staffDifficulty = 'normal'; renderLauncher(); } }, '⭐ רגיל'),
          h('button', { type: 'button', role: 'radio', 'aria-checked': String(isCh), class: isCh ? 'on challenge' : 'challenge', onclick: () => { staffDifficulty = 'challenge'; renderLauncher(); } }, '🔥 מאתגר (×2 נקודות!)'))),
      h('div', { class: 'pw-staff-games' },
        games.map((gm) => h('button', {
          type: 'button',
          class: `pw-staff-game-btn${gm.key === 'fluency_grid' || gm.key === 'sentences' || gm.key === 'pyramid' ? ' highlight' : ''}`,
          onclick: () => onStartPractice(gm.key, staffDifficulty),
        }, `${gm.icon} ${gm.title}`))));
  };
  renderLauncher();

  const primaryPyr = pyramidSentences[0] || null;
  const pyramidBox = h('div', { class: 'pw-staff-pyramid' },
    h('div', { class: 'row spread' },
      h('div', {},
        h('strong', { class: 'small' }, '🔺 משפט מרכזי לפירמידה'),
        primaryPyr
          ? h('div', { class: 'pw-staff-pyr-text', dir: 'rtl' }, primaryPyr.sentence,
            primaryPyr.title ? h('span', { class: 'small muted' }, ` · (${primaryPyr.title})`) : null)
          : h('div', { class: 'small muted' }, 'עוד לא נבחר משפט לפירמידה. בחרו משפט מרכזי מאחד הטקסטים.')),
      h('button', { type: 'button', class: 'link', onclick: () => onOpenPyramidPicker() },
        primaryPyr ? 'החלפת משפט' : '+ בחירת משפט לפירמידה')));

  return h('section', { class: 'card pw-staff-card' },
    h('div', { class: 'row spread' },
      h('div', {},
        h('h2', {}, '✨ אימון מילים ומשפטי פירמידה'),
        h('p', { class: 'muted small' }, 'בוחרים 3–5 מילים מאתגרות ומשפט מרכזי מהטקסט ושולחים לכרטיס התלמיד/ה עם משחקי דיוק, פירמידה, זיכרון ושטף מהיר.')),
      h('div', { class: 'row' },
        h('button', { onclick: () => onOpenPyramidPicker() }, '🔺 משפט לפירמידה'),
        h('button', { class: 'primary', onclick: () => onOpenPicker(null, null) }, '+ בחירת מילים לאימון'))),
    pyramidBox,
    launcher,
    (stats.points > 0 || stats.sessions > 0) ? h('div', { class: 'pw-staff-rank' },
      rankBanner(stats.points, st.gender),
      h('div', { class: 'small muted' }, [
        `${stats.sessions} סבבי תרגול הושלמו`,
        stats.last_played_on && `אימון אחרון: ${fmtDate(stats.last_played_on)}`,
        stats.best_grid_ms && `⏱️ שיא לוח שטף: ${(stats.best_grid_ms / 1000).toFixed(1)} שנ׳`,
        stats.best_pyramid_ms && `🔺 שיא פירמידה: ${(stats.best_pyramid_ms / 1000).toFixed(1)} שנ׳`,
      ].filter(Boolean).join(' · '))) : null,
    active.length
      ? h('div', { class: 'pw-staff-list' }, active.map(wordRow))
      : h('p', { class: 'muted small empty-inline' }, 'עוד לא נשלחו מילים לאימון. לחצו "+ בחירת מילים לאימון" כדי לבחור מילים מבדיקת קריאה או להוסיף ידנית.'),
    mastered.length ? h('details', { class: 'pw-mastered-shelf' },
      h('summary', {}, `🏆 מילים שסומנו בשליטה (${mastered.length})`),
      h('div', { class: 'pw-staff-list' }, mastered.map(wordRow))) : null);
}

async function studentView(id, { prevEarned = null, promptReading = null, openPanel = null } = {}) {
  const [{ student: st, readings, stats, practice, error_profile, profile_4d, instructional_group }, attention, certData] = await Promise.all([
    api('GET', `/api/students/${id}`),
    api('GET', `/api/students/${id}/attention`),
    api('GET', `/api/students/${id}/certificates`),
  ]);
  const achievements = computeAchievements(readings, st, stats);
  const earned = earnedIds(achievements);
  let activePanel = openPanel;
  const todayStrIso = todayIso();
  const certWeekEval = evaluateStudentOpportunities({
    student: st,
    readings,
    stats,
    practiceSessions: certData?.practice_sessions || [],
    practiceWordsSummary: {
      active_count: practice?.stats?.active_count || 0,
      mastered_count: practice?.stats?.mastered_count || 0,
    },
    issuedCertificates: certData?.items || [],
    period: resolvePeriod('this_week', todayStrIso),
    todayIso: todayStrIso,
  });
  const openCertStudio = (initialOpportunityKey = null) => openStudentCertificateModal({
    student: st,
    readings,
    stats,
    practiceSessions: certData?.practice_sessions || [],
    practiceWordsSummary: {
      active_count: practice?.stats?.active_count || 0,
      mastered_count: practice?.stats?.mastered_count || 0,
    },
    issuedCertificates: certData?.items || [],
    initialOpportunityKey,
    todayIso: todayStrIso,
    api,
    openModal,
    closeModal,
    toast,
    onIssued: (updated) => { certData.items = updated; },
  });
  // After saving a reading: reload and announce any sticker/level it unlocked.
  const reload = (extra = {}) => studentView(id, { prevEarned: earned, openPanel: activePanel, ...extra });
  const openPicker = (reading = null, text = null) => openWordPickerModal({
    student: st,
    readings,
    initialReading: reading,
    initialText: text,
    existingWords: practice?.words || [],
    api, openModal, closeModal, toast,
    onSaved: () => studentView(id, { openPanel: activePanel }),
  });
  const sendTopErrorWords = async (topWords) => {
    const words = (topWords || []).map((w) => ({ word: w.word, focus_cluster: w.focus_cluster ?? null })).slice(0, 5);
    if (!words.length) return;
    try {
      const res = await api('POST', `/api/students/${st.id}/practice-words`, { words });
      toast(res.added_count ? `נוספו ${res.added_count} מילים מאתגרות לאימון של ${st.first_name} ✨` : 'המילים האלה כבר נמצאות באימון הפעיל');
      studentView(id, { openPanel: activePanel });
    } catch (e) { toast(e.message); }
  };
  const openPyramidPicker = () => openPyramidPickerModal({
    student: st,
    readings,
    currentSentence: practice?.student_pyramid_sentence || practice?.pyramid_sentences?.[0]?.sentence || '',
    api, openModal, closeModal, toast,
    onSaved: () => studentView(id, { openPanel: activePanel }),
  });
  const startPractice = (game = 'builder', difficulty = 'normal') => openPracticeStudio({
    student: st,
    practice,
    initialGame: game,
    difficulty,
    submitPractice: (body) => api('POST', `/api/students/${id}/practice`, body),
    onUpdated: () => studentView(id, { openPanel: activePanel }),
    openModal, closeModal, toast,
  });
  const add = () => readingForm({
    title: `רישום קריאה – ${fullName(st)}`,
    readings,
    onSave: async (d) => {
      const { reading: saved } = await api('POST', `/api/students/${id}/readings`, d);
      toast(saved?.auto_practice_added
        ? `נשמר! נוספו ${saved.auto_practice_added} מילות אימון קבועות מהטקסט ✨`
        : 'נשמר');
      let hasMarks = false;
      if (saved?.text_id && saved?.reading_marks) {
        try { hasMarks = (JSON.parse(saved.reading_marks)?.marks?.length || 0) > 0; } catch { /* ignore */ }
      }
      reload(hasMarks ? { promptReading: saved } : {});
    },
  });
  const stRank = rankForPoints(practice?.stats?.points || 0, st.gender);
  const openFamilyCard = async () => {
    try {
      const { token } = await api('GET', `/api/students/${st.id}/parent-link`);
      window.open(`${location.origin}/p/${token}`, '_blank', 'noopener,noreferrer');
    } catch (e) { toast(e.message || 'לא ניתן לפתוח את כרטיס התלמיד'); }
  };

  // Dedicated collapsible tool buttons (all collapsed by default so the teacher card stays clean and scannable).
  const activeWordsCount = (practice?.words || []).filter((w) => w.status === 'active').length;
  const openAttentionCount = (attention?.items || []).filter((a) => a.status !== 'resolved').length;
  const latest4d = profile_4d?.latest || {};
  const errTotal = error_profile?.counts?.total || 0;
  const earnedTotal = earnedCount(achievements);
  const allLevelsTotal = totalLevels(achievements);

  const panels = [
    {
      key: 'profile4d',
      icon: '🧭',
      title: 'פרופיל 4־ממדי וגרף קצב־דיוק',
      meta: latest4d.wcpm != null
        ? `${latest4d.wcpm} מ״ד${latest4d.accuracy != null ? ` · ${latest4d.accuracy}% דיוק` : ''}`
        : 'טרם נמדד',
      tone: latest4d.accuracy != null && latest4d.accuracy < 90 ? 'warn' : '',
      render: () => fourDimProfileSection(st, profile_4d, instructional_group),
    },
    {
      key: 'errors',
      icon: '🔍',
      title: 'ניתוח פדגוגי ודפוסי שגיאות',
      meta: errTotal ? `${errTotal} סימונים${error_profile.recurring_vowels?.[0] ? ` · ${error_profile.recurring_vowels[0].label.split(' ')[0]}` : ''}` : 'ללא סימונים עדיין',
      tone: errTotal >= 5 ? 'warn' : '',
      render: () => errorProfileSection(st, error_profile, { onSendTopWords: sendTopErrorWords }),
    },
    {
      key: 'practice',
      icon: '✨',
      title: 'אימון מילים ופירמידה',
      meta: `${activeWordsCount} מילים פעילות · ${practice?.stats?.points || 0} נק׳`,
      tone: activeWordsCount ? 'ok' : '',
      render: () => studentPracticeSection(st, readings, practice, {
        onOpenPicker: openPicker,
        onOpenPyramidPicker: openPyramidPicker,
        onStartPractice: startPractice,
        onReload: () => studentView(id, { openPanel: activePanel }),
      }),
    },
    {
      key: 'charts',
      icon: '📊',
      title: 'גרפי קצב ודקות שבועיות',
      meta: `השבוע ${stats.week_minutes} דק׳ · ${stats.wcpm_series.length} בדיקות`,
      tone: '',
      render: () => chartsSection(stats),
    },
    {
      key: 'attention',
      icon: '♡',
      title: 'תשומת לב ומעקב',
      meta: openAttentionCount ? `${openAttentionCount} מעקבים פתוחים` : 'אין מעקב פתוח',
      tone: openAttentionCount ? 'warn' : '',
      render: () => studentAttention(st, attention, () => studentView(id, { openPanel: activePanel })),
    },
    {
      key: 'certificates',
      icon: '🏆',
      title: 'תעודות הוקרה תקופתיות',
      meta: `${certWeekEval.opportunities.length} הזדמנויות · ${(certData?.items || []).length} הונפקו`,
      tone: certWeekEval.eligibleRecommended ? 'ok' : '',
      render: () => studentCertificatesDockPanel({
        student: st,
        readings,
        stats,
        practice,
        certData,
        todayIso: todayStrIso,
        onOpenStudio: openCertStudio,
      }),
    },
    {
      key: 'stickers',
      icon: '🏅',
      title: 'אלבום המדבקות',
      meta: `${earnedTotal} / ${allLevelsTotal} מדבקות`,
      tone: '',
      render: () => stickersSection(st, achievements, { inline: true }),
    },
    {
      key: 'parentLink',
      icon: '🔗',
      title: 'קישור אישי להורים',
      meta: st.active ? 'פעיל' : 'מושבת',
      tone: st.active ? '' : 'warn',
      render: () => parentLinkSection(st),
    },
  ];

  const dockButtons = new Map();
  const stage = h('div', { class: 'staff-tool-stage', hidden: true });

  const renderPanelStage = (scrollToStage = false) => {
    for (const [k, btn] of dockButtons.entries()) {
      const isOpen = k === activePanel;
      btn.classList.toggle('active', isOpen);
      btn.setAttribute('aria-expanded', String(isOpen));
      const arrow = btn.querySelector('.staff-tool-arrow');
      if (arrow) arrow.textContent = isOpen ? '▴' : '▾';
    }
    const def = panels.find((p) => p.key === activePanel);
    if (!def) {
      stage.hidden = true;
      stage.replaceChildren();
      return;
    }
    stage.hidden = false;
    stage.replaceChildren(
      h('div', { class: 'staff-stage-bar row spread' },
        h('span', { class: 'small muted' }, `${def.icon} ${def.title}`),
        h('button', {
          type: 'button',
          class: 'link small',
          onclick: () => { activePanel = null; renderPanelStage(false); },
        }, 'סגירה ✕')),
      def.render());
    if (scrollToStage) {
      requestAnimationFrame(() => stage.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    }
  };

  const toolsDock = h('section', { class: 'staff-tools-dock', 'aria-label': 'כלי מעקב וניתוח פדגוגי' },
    h('div', { class: 'staff-tools-grid' }, panels.map((p) => {
      const btn = h('button', {
        type: 'button',
        class: `staff-tool-btn${p.tone ? ` tone-${p.tone}` : ''}`,
        'aria-expanded': 'false',
        onclick: () => {
          activePanel = activePanel === p.key ? null : p.key;
          renderPanelStage(!!activePanel);
        },
      },
      h('span', { class: 'staff-tool-ic', 'aria-hidden': 'true' }, p.icon),
      h('span', { class: 'staff-tool-text' },
        h('strong', {}, p.title),
        h('span', { class: 'staff-tool-meta' }, p.meta)),
      h('span', { class: 'staff-tool-arrow', 'aria-hidden': 'true' }, '▾'));
      dockButtons.set(p.key, btn);
      return btn;
    })),
    stage);
  renderPanelStage(false);

  $app.replaceChildren(
    h('p', {}, h('a', { href: '#/' }, '→ חזרה לכל התלמידים')),
    h('section', { class: 'staff-banner-card staff-student-banner' },
      h('div', { class: 'staff-student-hero' },
        h('img', {
          class: 'staff-student-img',
          src: '/student-staff-banner.jpg',
          alt: 'תלמידי בית ספר המגינים חולון קוראים ספר יחד',
          width: 2000,
          height: 476,
        }),
        h('div', { class: 'staff-student-overlay' },
          h('span', { class: 'staff-rank-pill' }, `${stRank.icon} דרגה ${stRank.level} · ${stRank.title}`),
          h('h1', {}, fullName(st), st.active ? null : h('span', { class: 'badge warn' }, ' לא פעיל/ה')),
          h('p', { class: 'staff-banner-sub' }, [st.grade && `שכבה ${st.grade}`, st.class_name && `כיתה ${st.class_name}`,
            st.wcpm_goal && `יעד קצב ${st.wcpm_goal}`, st.weekly_minutes_goal && `יעד שבועי ${st.weekly_minutes_goal} דק׳`].filter(Boolean).join(' · ')),
          st.notes ? h('p', { class: 'staff-banner-note' }, '📝 ', st.notes) : null)),
      h('div', { class: 'staff-banner-bar staff-student-bar' },
        h('div', { class: 'staff-banner-actions' },
          h('button', {
            type: 'button',
            class: 'btn',
            onclick: () => openCertStudio(null),
          }, '🏆 הנפקת תעודה'),
          h('button', {
            type: 'button',
            class: 'btn',
            onclick: () => openParentReportModal({ student: st, readings, stats, profile4d: profile_4d, practice, achievements, openModal, closeModal }),
          }, '📄 דוח לאסיפת הורים'),
          st.active ? h('button', { type: 'button', class: 'btn', onclick: openFamilyCard }, 'כרטיס התלמיד ↗') : null,
          h('button', { type: 'button', class: 'btn', onclick: () => studentForm(st, reload) }, 'עריכת פרטים'),
          h('button', { type: 'button', class: 'cta', onclick: add }, '+ רישום קריאה')))),
    statTiles(stats),
    toolsDock,
    h('section', { class: 'card' },
      h('div', { class: 'row spread' }, h('h2', {}, 'יומן קריאה'),
        h('span', { class: 'muted small' }, Object.entries(stats.listeners).map(([k, n]) => `${listenerLabel(k)}: ${n}`).join(' · '))),
      readingsTable(readings, {
        showWho: true,
        preview: 2,
        canEdit: () => true,
        onPickWords: (r, text) => openPicker(r, text),
        onEdit: (r) => readingForm({
          title: 'עריכת רישום', initial: r, readings,
          onSave: async (d) => { await api('PUT', `/api/readings/${r.id}`, d); toast('עודכן'); reload(); },
        }),
        onDelete: async (r) => {
          if (!(await confirmDialog('למחוק את הרישום?', 'מחיקה'))) return;
          await api('DELETE', `/api/readings/${r.id}`); toast('נמחק'); reload();
        },
      })),
  );
  const unlocked = prevEarned ? newlyUnlocked(achievements, earned.filter((x) => !prevEarned.includes(x))) : [];
  if (unlocked.length) newStickersModal(st, unlocked);
  else if (promptReading) {
    openModal(h('div', { class: 'grid' },
      h('h2', {}, '✨ לשלוח מילים לאימון מהבדיקה?'),
      h('p', {}, `בבדיקת הקריאה של ${st.first_name} סומנו מילים או תנועות מאתגרות. רוצה לבחור עכשיו 3–5 מילים לאימון לכרטיס של ${st.first_name}?`),
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: () => openPicker(promptReading) }, '✨ בחירת מילים לאימון'),
        h('button', { onclick: closeModal }, 'לא עכשיו'))));
  }
}

// ---------- internal staff follow-up ----------

function attentionSelect(name, labels, value) {
  const select = h('select', { name }, Object.entries(labels).map(([key, label]) => h('option', { value: key }, label)));
  select.value = value;
  return select;
}

function attentionForm({ students, studentId, initial = {}, onSaved }) {
  const err = errorBox();
  const editing = !!initial.id;
  const student = attentionSelect('student_id', Object.fromEntries(students.map((st) => [st.id, `${fullName(st)}${st.class_name ? ` · ${st.class_name}` : ''}`])), String(studentId || students[0]?.id || ''));
  student.required = true;
  student.disabled = editing || !!studentId;
  const status = attentionSelect('status', ATTENTION_STATUSES, initial.status || 'open');
  const outcome = h('textarea', { name: 'outcome', maxLength: 2000, rows: 2 }, initial.outcome || '');
  const syncStatus = () => { outcome.required = status.value === 'resolved'; };
  status.addEventListener('change', syncStatus); syncStatus();
  const save = h('button', { class: 'primary', type: 'submit' }, 'שמירת מעקב');
  const form = h('form', { class: 'grid' },
    h('h2', {}, editing ? 'עדכון מעקב' : 'הוספת תשומת לב אישית'),
    h('p', { class: 'muted small' }, 'פנימי לצוות בלבד. תארו מה נצפה, מה מעורר דאגה ומה הצעד הבא.'),
    h('label', {}, 'תלמיד/ה', student),
    h('div', { class: 'form-grid' },
      h('label', {}, 'תחום', attentionSelect('category', ATTENTION_CATEGORIES, initial.category || 'reading')),
      h('label', {}, 'עדיפות', attentionSelect('priority', ATTENTION_PRIORITIES, initial.priority || 'normal')),
      h('label', {}, 'מצב המעקב', status)),
    h('label', {}, 'מה מעורר דאגה או דורש תשומת לב?', h('textarea', { name: 'reason', required: true, maxLength: 2000, rows: 3 }, initial.reason || '')),
    h('label', {}, 'הצעד הבא המתוכנן', h('textarea', { name: 'action', maxLength: 2000, rows: 2, placeholder: 'לדוגמה: שיחה אישית עם התלמיד/ה' }, initial.action || '')),
    h('div', { class: 'form-grid' },
      h('label', {}, 'אחראי/ת למעקב', h('input', { name: 'assignee', maxLength: 100, value: initial.assignee || '' })),
      h('label', {}, 'מועד לבדיקה חוזרת', h('input', { name: 'review_on', type: 'date', value: initial.review_on || '' }))),
    h('label', {}, 'מה נעשה / סיכום המעקב (חובה בסגירה)', outcome),
    err,
    h('div', { class: 'row' }, save, h('button', { type: 'button', onclick: closeModal }, 'ביטול')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); save.disabled = true;
    try {
      const body = { ...formData(form), version: initial.version };
      await api(editing ? 'PUT' : 'POST', editing ? `/api/attention/${initial.id}` : `/api/students/${student.value}/attention`, body);
    } catch (ex) { showError(err, ex); save.disabled = false; return; }
    closeModal(); toast('המעקב נשמר לצוות');
    try { await onSaved(); } catch { toast('המעקב נשמר. יש לרענן כדי לראות את העדכון'); }
  });
  openModal(form);
}

function attentionItem(st, item, onSaved) {
  return h('article', { class: `attention-item${item.priority === 'high' && item.status !== 'resolved' ? ' attention-high' : ''}` },
    h('div', { class: 'row spread' },
      h('div', { class: 'row' }, h('strong', {}, ATTENTION_CATEGORIES[item.category]),
        h('span', { class: 'badge' }, ATTENTION_STATUSES[item.status]),
        item.priority === 'high' ? h('span', { class: 'badge warn' }, ATTENTION_PRIORITIES.high) : null),
      h('button', { class: 'link', onclick: () => attentionForm({ students: [st], studentId: st.id, initial: item, onSaved }) }, 'עדכון / סגירה')),
    h('p', { class: 'attention-text' }, item.reason),
    item.action ? h('p', { class: 'attention-text' }, h('strong', {}, 'הצעד הבא: '), item.action) : null,
    h('div', { class: 'row small muted' },
      h('span', {}, `אחראי/ת: ${item.assignee || 'טרם נקבע/ה'}`),
      h('span', {}, `בדיקה חוזרת: ${fmtDate(item.review_on)}`)),
    item.outcome ? h('p', { class: 'attention-text small' }, h('strong', {}, 'מה נעשה / סיכום: '), item.outcome) : null,
    item.status === 'resolved' && item.impact ? attentionImpactBox(item.impact) : null,
    h('p', { class: 'small muted' }, `עודכן ${new Date(item.updated_at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })} · ${item.updated_by_name || 'צוות'}`));
}

function studentAttention(st, { items, history }, onSaved) {
  const open = items.filter((a) => a.status !== 'resolved');
  const closed = items.filter((a) => a.status === 'resolved');
  return h('section', { class: 'card' },
    h('div', { class: 'row spread' }, h('h2', {}, '♡ תשומת לב ומעקב'),
      st.active ? h('button', { onclick: () => attentionForm({ students: [st], studentId: st.id, onSaved }) }, '+ מעקב אישי') : null),
    h('p', { class: 'muted small' }, 'פנימי לצוות בלבד · אינו מוצג בקישור ההורים'),
    open.length ? open.map((a) => attentionItem(st, a, onSaved)) : h('p', { class: 'muted' }, 'אין כרגע מעקבים פתוחים.'),
    closed.length ? h('details', {}, h('summary', {}, `מעקבים שנסגרו (${closed.length})`), closed.map((a) => attentionItem(st, a, onSaved))) : null,
    history.length ? h('details', { class: 'attention-history' }, h('summary', {}, `היסטוריית עדכונים (${history.length})`),
      history.map((event) => h('div', { class: 'attention-item small' },
        h('strong', {}, `${new Date(event.changed_at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })} · ${event.changed_by_name || 'צוות'}`),
        h('p', {}, `${ATTENTION_CATEGORIES[event.snapshot.category]} · ${ATTENTION_STATUSES[event.snapshot.status]} · ${ATTENTION_PRIORITIES[event.snapshot.priority]}`),
        h('p', { class: 'attention-text' }, event.snapshot.reason),
        h('p', { class: 'attention-text' }, `צעד מתוכנן: ${event.snapshot.action || '—'}`),
        h('p', {}, `אחראי/ת: ${event.snapshot.assignee || '—'} · בדיקה חוזרת: ${fmtDate(event.snapshot.review_on)}`),
        event.snapshot.outcome ? h('p', { class: 'attention-text' }, `מה נעשה / סיכום: ${event.snapshot.outcome}`) : null))) : null);
}

async function attentionView() {
  const { students, items, week } = await api('GET', '/api/attention');
  students.sort((a, b) => (a.class_name || '').localeCompare(b.class_name || '', 'he', { numeric: true }) || fullName(a).localeCompare(fullName(b), 'he'));
  const search = h('input', { type: 'search', placeholder: 'חיפוש תלמיד/ה או תוכן מעקב…', 'aria-label': 'חיפוש במעקבים' });
  const classes = [...new Set(students.map((st) => st.class_name).filter(Boolean))];
  const classFilter = attentionSelect('', { '': 'כל הכיתות', ...Object.fromEntries(classes.map((c) => [c, c])) }, '');
  classFilter.setAttribute('aria-label', 'סינון לפי כיתה');
  const category = attentionSelect('', { '': 'כל התחומים', ...ATTENTION_CATEGORIES }, '');
  category.setAttribute('aria-label', 'סינון לפי תחום');
  const scope = attentionSelect('', { week: 'לטיפול השבוע', all: 'כל המעקבים הפתוחים', resolved: 'מעקבים שנסגרו' }, 'week');
  scope.setAttribute('aria-label', 'תקופת המעקב');
  const list = h('div', { class: 'attention-list', 'aria-live': 'polite' });
  const open = items.filter((a) => a.status !== 'resolved');
  const due = (a) => !a.review_on || a.review_on <= week.to || a.priority === 'high';
  const count = (label, n) => h('div', { class: 'stat' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, n));
  const draw = () => {
    const q = search.value.trim().toLocaleLowerCase('he');
    const cards = [];
    for (const st of students) {
      if (classFilter.value && st.class_name !== classFilter.value) continue;
      const own = items.filter((a) => a.student_id === st.id
        && (scope.value === 'resolved' ? a.status === 'resolved' : a.status !== 'resolved')
        && (scope.value !== 'week' || due(a)) && (!category.value || a.category === category.value));
      const signals = scope.value === 'resolved' ? [] : st.signals.filter((a) => !category.value || a.category === category.value);
      if (!own.length && !signals.length) continue;
      if (q && !`${fullName(st)} ${own.map((a) => `${a.reason} ${a.action} ${a.assignee} ${a.outcome}`).join(' ')}`.toLocaleLowerCase('he').includes(q)) continue;
      const high = own.some((a) => a.priority === 'high' && a.status !== 'resolved');
      const overdue = own.some((a) => a.status !== 'resolved' && a.review_on && a.review_on < week.today);
      const card = h('section', { class: `card attention-pupil${high ? ' attention-high' : ''}` },
        h('div', { class: 'row spread' },
          h('div', {}, h('h2', {}, h('a', { href: `#/student/${st.id}` }, fullName(st))), h('span', { class: 'muted small' }, st.class_name || 'ללא כיתה'),
            overdue ? h('span', { class: 'badge warn' }, 'מועד הבדיקה החוזרת עבר') : null),
          h('button', { onclick: () => attentionForm({ students, studentId: st.id, onSaved: attentionView }) }, '+ מעקב אישי')),
        own.map((a) => attentionItem(st, a, attentionView)),
        signals.length ? h('div', { class: 'attention-signals' }, h('h3', {}, 'סימנים מנתוני הקריאה · לבדיקה של הצוות'),
          signals.map((signal) => h('div', { class: 'attention-signal' },
            h('div', {}, h('strong', {}, signal.label), h('p', { class: 'small muted' }, signal.detail)),
            h('button', { class: 'link', onclick: () => attentionForm({ students, studentId: st.id,
              initial: { category: signal.category, reason: `${signal.label}. ${signal.detail}` }, onSaved: attentionView }) }, 'פתיחת מעקב')))) : null);
      cards.push({ card, rank: high ? 0 : overdue ? 1 : own.length ? 2 : 3 });
    }
    cards.sort((a, b) => a.rank - b.rank);
    list.replaceChildren(...cards.map((c) => c.card));
    if (!cards.length) list.append(h('section', { class: 'card empty' }, 'אין תלמידים להצגה בסינון הנוכחי. אפשר להוסיף מעקב אישי לכל תלמיד/ה פעיל/ה.'));
  };
  for (const el of [search, classFilter, category, scope]) el.addEventListener('input', draw);
  $app.replaceChildren(
    h('div', { class: 'row spread dash-head' }, h('div', {}, h('h1', {}, 'למי כדאי לשים לב השבוע?'),
      h('p', { class: 'muted small' }, `${fmtDate(week.from)}–${fmtDate(week.to)} · פנימי לצוות בלבד`)),
      h('button', { class: 'primary', disabled: !students.length, onclick: () => attentionForm({ students, onSaved: attentionView }) }, '+ הוספת מעקב אישי')),
    h('p', { class: 'attention-intro' }, 'מקום לרכז ילדים שמעוררים דאגה או זקוקים לתמיכה: בקריאה, בלמידה, ברגש, בחברה ובתחומים נוספים. סימנים מנתוני הקריאה הם הזמנה לבדיקה; היעדר דיווח אינו מעיד בהכרח שלא הייתה קריאה.'),
    h('div', { class: 'stats' },
      count('ילדים עם מעקב פתוח', new Set(open.map((a) => a.student_id)).size),
      count('מעקבים בעדיפות גבוהה', open.filter((a) => a.priority === 'high').length),
      count('מועד הבדיקה החוזרת עבר', open.filter((a) => a.review_on && a.review_on < week.today).length),
      count('ילדים עם סימן מנתוני הקריאה', students.filter((st) => st.signals.length).length)),
    h('section', { class: 'card attention-filters' }, search, classFilter, category, scope), list);
  draw();
}

// ---------- text library (school staff) ----------

/** Reads a .txt file; falls back to Windows-1255 (common for Hebrew files from Word/Notepad) if UTF-8 fails. */
async function readTextFile(file) {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buf);
  if (!utf8.includes('�')) return utf8.replace(/^\uFEFF/, '');
  try { return new TextDecoder('windows-1255').decode(buf); } catch { return utf8; }
}

function textForm(initial, onSaved, { focusQuestions = false } = {}) {
  const err = errorBox();
  const used = initial?.times_read > 0;
  const content = h('textarea', { name: 'content', class: 'text-content-input', rows: 10, required: true, readOnly: used,
    placeholder: 'מדביקים כאן את הטקסט (אפשר עם ניקוד). ירידות שורה נשמרות.' }, initial?.content || '');
  const count = h('span', { class: 'muted small' });

  // Standard practice words defined on the text itself (auto-assigned to every student who reads this text!).
  const selectedStd = new Map(); // plain -> { word, context_sentence }
  for (const item of initial?.practice_words || []) {
    const w = cleanHebrewWord(typeof item === 'string' ? item : item?.word);
    if (w) selectedStd.set(stripNikud(w), { word: w, context_sentence: item?.context_sentence || '' });
  }
  let syncToReaders = used;
  let pyramidSentence = initial?.pyramid_sentence || '';

  const pickerPreview = h('div', { class: 'mark-text pw-text-picker', dir: 'rtl' });
  const selectedBar = h('div', { class: 'pw-std-selected' });
  const stdCount = h('span', { class: 'badge' });
  const pyramidOptions = h('div', { class: 'pw-pyr-pick-list', dir: 'rtl' });
  const pyramidInput = h('input', {
    type: 'text', class: 'pw-sentence-input', dir: 'rtl', maxLength: 260, value: pyramidSentence,
    placeholder: 'לחצו על משפט למעלה או הדביקו משפט מרכזי מנוקד מהטקסט…',
    'aria-label': 'משפט מרכזי לפירמידה',
    oninput: (e) => { pyramidSentence = e.target.value; renderPyramidPicker(); },
  });
  const manualStdInput = h('input', {
    type: 'text', dir: 'rtl', maxLength: 60,
    placeholder: 'או הוספת מילה ידנית עם ניקוד…',
    'aria-label': 'הוספת מילת אימון קבועה ידנית',
  });

  const renderPyramidPicker = () => {
    const sentences = extractSentences(content.value);
    if (!sentences.length) {
      pyramidOptions.replaceChildren(h('span', { class: 'muted small' }, 'הדביקו טקסט למעלה כדי לבחור ממנו משפט מרכזי לפירמידה.'));
      return;
    }
    pyramidOptions.replaceChildren(...sentences.map((item) => {
      const isOn = pyramidSentence.trim() === item.sentence;
      return h('button', {
        type: 'button',
        class: `pw-pyr-pick-item${isOn ? ' on' : ''}`,
        onclick: () => {
          pyramidSentence = isOn ? '' : item.sentence;
          pyramidInput.value = pyramidSentence;
          renderPyramidPicker();
        },
      },
      h('span', { class: 'pw-pyr-pick-text' }, item.sentence),
      h('span', { class: 'pw-cand-tag' }, `${item.wordCount} מילים`));
    }));
  };

  const renderStdWords = () => {
    renderPyramidPicker();
    const tokens = tokenizeText(content.value);
    const wordTotal = tokens.filter((t) => t.word).length;
    count.textContent = `${wordTotal} מילים`;
    stdCount.textContent = `${selectedStd.size} מילות אימון קבועות`;
    stdCount.className = `badge ${selectedStd.size ? 'ok' : ''}`;

    if (!wordTotal) {
      pickerPreview.replaceChildren(h('span', { class: 'muted small' }, 'הדביקו טקסט למעלה ואז לחצו כאן על מילים כדי לסמן אותן כמילות אימון קבועות.'));
    } else {
      pickerPreview.replaceChildren(...tokens.map((t) => {
        if (t.newline) return h('br');
        if (!t.word) return t.text;
        const cleaned = cleanHebrewWord(t.text);
        const plain = stripNikud(cleaned);
        const isOn = cleaned && selectedStd.has(plain);
        return h('span', {
          class: `mw pw-pickable${isOn ? ' pw-picked' : ''}`,
          role: 'button',
          tabIndex: 0,
          onclick: () => {
            if (!cleaned) return;
            if (selectedStd.has(plain)) selectedStd.delete(plain);
            else if (selectedStd.size < 15) {
              selectedStd.set(plain, {
                word: cleaned,
                context_sentence: extractSentenceForWord(content.value, t.index),
              });
            } else {
              toast('אפשר לסמן עד 15 מילות אימון קבועות לטקסט');
            }
            renderStdWords();
          },
        }, t.text);
      }));
    }

    selectedBar.replaceChildren(...(selectedStd.size
      ? [...selectedStd.entries()].map(([plain, item]) => h('button', {
        type: 'button', class: 'pw-std-chip', dir: 'rtl',
        title: item.context_sentence || 'לחצו להסרה',
        onclick: () => { selectedStd.delete(plain); renderStdWords(); },
      }, `⭐ ${item.word} ×`))
      : [h('span', { class: 'muted small' }, 'עוד לא נבחרו מילים קבועות לטקסט הזה.')]));
  };

  const addManualStd = () => {
    const cleaned = cleanHebrewWord(manualStdInput.value);
    if (!cleaned) return;
    if (selectedStd.size >= 15 && !selectedStd.has(stripNikud(cleaned))) {
      toast('אפשר לסמן עד 15 מילות אימון קבועות לטקסט');
      return;
    }
    selectedStd.set(stripNikud(cleaned), { word: cleaned, context_sentence: '' });
    manualStdInput.value = '';
    renderStdWords();
  };
  manualStdInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addManualStd(); } });
  content.addEventListener('input', renderStdWords);

  const file = h('input', { type: 'file', accept: '.txt,text/plain', hidden: true, onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    content.value = (await readTextFile(f)).trim();
    if (!form.elements.title.value) form.elements.title.value = f.name.replace(/\.[^.]+$/, '');
    renderStdWords();
    qEditor.autoGenerateIfEmpty();
  } });

  const titleInput = h('input', { name: 'title', required: true, maxLength: 120, value: initial?.title || '' });
  const qEditor = comprehensionQuestionsEditor(initial?.comprehension_questions || [], {
    getTitle: () => titleInput.value,
    getContent: () => content.value,
    isAuto: !!initial?.questions_auto,
  });

  const form = h('form', { class: 'grid' },
    h('h2', {}, initial ? 'עריכת טקסט' : 'טקסט חדש'),
    h('div', { class: 'form-grid' },
      h('label', {}, 'שם הטקסט', titleInput),
      h('label', {}, 'רמה / שכבה (לא חובה)', h('input', { name: 'level', maxLength: 40, value: initial?.level || '', placeholder: 'לדוגמה: כיתה ב׳' }))),
    used ? h('p', { class: 'warn-note small' }, 'כבר הקריאו את הטקסט הזה, ולכן אי אפשר לשנות את התוכן שלו. אפשר לשנות שם, רמה, שאלות הבנה, משפט פירמידה ומילות אימון קבועות.')
      : h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => file.click() }, '📂 העלאת קובץ טקסט (.txt)'),
        h('span', { class: 'muted small' }, 'מקובץ Word: מעתיקים את הטקסט ומדביקים כאן.'), file),
    content, count,
    qEditor,
    h('fieldset', { class: 'grid pw-std-fieldset' },
      h('legend', {}, '🔺 משפט מרכזי לפירמידה מהטקסט (לא חובה)'),
      h('span', { class: 'small muted' }, 'לחצו על משפט אחד מרכזי מהטקסט – התלמידים שיקראו את הטקסט יוכלו לתרגל אותו מילה אחרי מילה בפירמידה.'),
      pyramidOptions,
      h('div', { class: 'row pw-manual-row' },
        pyramidInput,
        h('button', { type: 'button', onclick: () => { pyramidSentence = ''; pyramidInput.value = ''; renderPyramidPicker(); } }, 'ניקוי'))),
    h('fieldset', { class: 'grid pw-std-fieldset' },
      h('legend', {}, '⭐ מילות אימון קבועות של הטקסט (לא חובה)'),
      h('div', { class: 'row spread' },
        h('span', { class: 'small muted' }, 'לחצו על מילים בטקסט למטה – הן יישלחו אוטומטית לאימון לכל תלמיד/ה שיקראו את הטקסט, בנוסף למילות הטעות האישיות.'),
        stdCount),
      pickerPreview,
      selectedBar,
      h('div', { class: 'row pw-manual-row' },
        manualStdInput,
        h('button', { type: 'button', onclick: addManualStd }, '+ הוספה')),
      used ? h('label', { class: 'row small' },
        h('input', { type: 'checkbox', checked: syncToReaders, onchange: (e) => { syncToReaders = e.target.checked; } }),
        'להוסיף את מילות האימון האלו גם לכרטיסים של תלמידים שכבר קראו את הטקסט הזה') : null),
    err,
    h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'שמירה'), h('button', { type: 'button', onclick: closeModal }, 'ביטול')));
  renderStdWords();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const d = formData(form);
      const practice_words = [...selectedStd.values()];
      const pyramid_sentence = pyramidSentence.trim() || null;
      const comprehension_questions = qEditor.getQuestions();
      if (initial) {
        const res = await api('PUT', `/api/texts/${initial.id}`, { ...d, practice_words, pyramid_sentence, comprehension_questions, sync_to_readers: syncToReaders, active: true });
        closeModal();
        toast(res.synced_students ? `הטקסט נשמר ומילות האימון נוספו ל־${res.synced_students} תלמידים ✨` : 'הטקסט נשמר');
      } else {
        await api('POST', '/api/texts', { ...d, practice_words, pyramid_sentence, comprehension_questions });
        closeModal();
        toast('הטקסט נשמר');
      }
      onSaved();
    } catch (ex) { showError(err, ex); }
  });
  openModal(form);
  if (focusQuestions) {
    requestAnimationFrame(() => qEditor.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }
}

async function textsView() {
  const { texts } = await api('GET', '/api/texts');
  const reload = () => textsView();
  const open = async (t, opts = {}) => textForm({ ...t, ...(await api('GET', `/api/texts/${t.id}`)).text }, reload, opts);
  const preview = async (t) => {
    const { text } = await api('GET', `/api/texts/${t.id}`);
    openModal(h('div', { class: 'grid' }, h('h2', {}, text.title),
      text.practice_words?.length ? h('div', { class: 'pw-std-selected' },
        h('span', { class: 'small muted' }, '⭐ מילות אימון קבועות: '),
        text.practice_words.map((w) => h('span', { class: 'pw-std-chip static', dir: 'rtl' }, w.word))) : null,
      text.pyramid_sentence ? h('div', { class: 'pw-staff-pyramid' },
        h('span', { class: 'small muted' }, '🔺 משפט מרכזי לפירמידה: '),
        h('div', { class: 'pw-staff-pyr-text', dir: 'rtl' }, text.pyramid_sentence)) : null,
      text.comprehension_questions?.length ? h('div', { class: 'ped-preview-qs' },
        h('div', { class: 'small muted' }, `❓ שאלות הבנת הנקרא (${text.comprehension_questions.length}):`),
        h('ol', {}, text.comprehension_questions.map((q) => h('li', { class: 'small' },
          h('span', { class: `badge ped-q-type ${q.type}` }, COMPREHENSION_QUESTION_TYPES[q.type]?.short || 'גלוי'),
          ' ', q.question,
          q.answer ? h('span', { class: 'muted' }, ` (מפתח: ${q.answer})`) : null)))) : null,
      textMarker(text.content, { end: null, marks: [] }, { readOnly: true }), h('button', { onclick: closeModal }, 'סגירה')));
  };
  $app.replaceChildren(
    h('div', { class: 'row spread' }, h('h1', {}, '📄 טקסטים לקריאה'),
      h('button', { class: 'primary', onclick: () => textForm(null, reload) }, '+ טקסט חדש')),
    h('p', { class: 'muted' }, 'טקסטים שהועלו כאן אפשר לבחור ברישום קריאה של צוות בית הספר. לכל טקסט אפשר לצרף בנק שאלות הבנת הנקרא (שמופיע למורה מיד בסיום הקריאה), משפט פירמידה ומילות אימון קבועות.'),
    h('section', { class: 'card table-wrap' }, texts.length ? h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'שם'), h('th', {}, 'רמה'), h('th', {}, 'מילים'), h('th', {}, 'שאלות הבנה'), h('th', {}, 'אימון ופירמידה'), h('th', {}, 'הוקרא'), h('th', {}))),
      h('tbody', {}, texts.map((t) => h('tr', { class: t.active ? '' : 'inactive' },
        h('td', {}, h('button', { class: 'link', onclick: () => preview(t) }, t.title), t.active ? null : h('span', { class: 'badge' }, ' בארכיון')),
        h('td', {}, t.level || '—'),
        h('td', {}, t.word_count),
        h('td', {}, t.comprehension_questions?.length
          ? h('button', {
            class: 'link small',
            title: t.questions_auto ? 'נוצרו אוטומטית מהטקסט — לחצו לצפייה או עריכה' : 'שאלות שמורות — לחצו לעריכה',
            onclick: () => open(t, { focusQuestions: true }),
          }, `❓ ${t.comprehension_questions.length} שאלות${t.questions_auto ? ' ✨' : ''}`)
          : h('button', { class: 'link small', onclick: () => open(t, { focusQuestions: true }) }, '+ הוספת שאלות')),
        h('td', {},
          t.practice_words?.length || t.pyramid_sentence
            ? h('span', { class: 'row' },
              t.practice_words?.length ? h('span', { class: 'badge ok' }, `⭐ ${t.practice_words.length}`) : null,
              t.pyramid_sentence ? h('span', { class: 'badge ok', title: t.pyramid_sentence }, '🔺 פירמידה') : null)
            : '—'),
        h('td', {}, t.times_read ? `${t.times_read} פעמים` : '—'),
        h('td', {}, h('span', { class: 'row' },
          h('button', { class: 'link', onclick: () => open(t) }, 'עריכה'),
          t.active ? h('button', { class: 'link danger', onclick: async () => {
            const msg = t.times_read ? 'להעביר את הטקסט לארכיון? הוא לא יופיע יותר לבחירה, אבל הסימונים שנשמרו יישארו.' : 'למחוק את הטקסט?';
            if (!(await confirmDialog(msg, t.times_read ? 'העברה לארכיון' : 'מחיקה'))) return;
            await api('DELETE', `/api/texts/${t.id}`); toast('בוצע'); reload();
          } }, t.times_read ? 'לארכיון' : 'מחיקה')
            : h('button', { class: 'link', onclick: async () => { await api('PUT', `/api/texts/${t.id}`, { ...(await api('GET', `/api/texts/${t.id}`)).text, active: true }); reload(); } }, 'שחזור')))))))
      : h('p', { class: 'empty' }, 'עוד אין טקסטים. לוחצים "+ טקסט חדש" כדי להוסיף את הראשון.')),
  );
}

async function usersView() {
  const { users } = await api('GET', '/api/users');
  const isOwner = me.role === 'owner';
  const canManage = (role) => isOwner || role === 'teacher';
  const err = errorBox();
  const form = h('form', { class: 'form-grid' },
    h('label', {}, 'כתובת מייל (חשבון Google)', h('input', { name: 'email', type: 'email', required: true, dir: 'ltr', placeholder: 'name@gmail.com' })),
    h('label', {}, 'שם (לא חובה)', h('input', { name: 'display_name', maxLength: 80 })),
    h('label', {}, 'הרשאה', h('select', { name: 'role' },
      h('option', { value: 'teacher' }, ROLE_LABELS.teacher),
      isOwner ? h('option', { value: 'admin' }, ROLE_LABELS.admin) : null)),
    h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, '+ מתן הרשאה')),
    h('div', { class: 'wide' }, err));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/users', formData(form)); toast('ההרשאה נוספה'); usersView(); }
    catch (ex) { showError(err, ex); }
  });

  const roleCell = (u) => {
    if (!isOwner || u.role === 'owner' || u.id === me.id) return h('span', { class: `badge ${u.role === 'owner' ? 'staff' : ''}` }, ROLE_LABELS[u.role]);
    const sel = h('select', { 'aria-label': `הרשאה של ${u.email}` },
      ['teacher', 'admin'].map((r) => h('option', { value: r, selected: r === u.role }, ROLE_LABELS[r])));
    sel.addEventListener('change', async () => {
      try { await api('PUT', `/api/users/${u.id}`, { role: sel.value }); toast('ההרשאה עודכנה'); }
      catch (ex) { toast(ex.message); usersView(); }
    });
    return sel;
  };

  $app.replaceChildren(
    h('h1', {}, 'הרשאות צוות'),
    h('p', { class: 'muted' }, 'נותנים הרשאה לפי כתובת המייל, ואז האדם נכנס עם "היכנס באמצעות Google". לכל אנשי הצוות יש גישה לכל כרטיסי התלמידים. ',
      'מנהלי מערכת יכולים גם לתת הרשאות לצוות ולמחוק תלמידים. רק הבעלים יכול/ה למנות מנהלי מערכת.'),
    h('section', { class: 'card' }, h('h2', {}, 'מתן הרשאה חדשה'), form),
    h('section', { class: 'card table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'מייל'), h('th', {}, 'שם'), h('th', {}, 'הרשאה'), h('th', {}, 'כניסה אחרונה'), h('th', {}))),
      h('tbody', {}, users.map((u) => h('tr', {},
        h('td', { dir: 'ltr' }, u.email),
        h('td', {}, u.display_name || '—'),
        h('td', {}, roleCell(u)),
        h('td', {}, u.last_login_at ? new Date(u.last_login_at).toLocaleDateString('he-IL') : h('span', { class: 'muted small' }, 'עוד לא נכנס/ה')),
        h('td', {}, u.role !== 'owner' && u.id !== me.id && canManage(u.role)
          ? h('button', { class: 'link danger', onclick: async () => {
            if (!(await confirmDialog(`להסיר את ההרשאה של ${u.email}?`, 'הסרת הרשאה'))) return;
            await api('DELETE', `/api/users/${u.id}`); toast('ההרשאה הוסרה'); usersView();
          } }, 'הסרת הרשאה') : null)))))),
  );
}

async function renderMappingPage() {
  const onOpenParentReport = async (studentId) => {
    try {
      const { student, readings, stats, profile_4d, practice } = await api('GET', `/api/students/${studentId}`);
      const achievements = computeAchievements(readings, student, stats);
      openParentReportModal({ student, readings, stats, profile4d: profile_4d, practice, achievements, openModal, closeModal });
    } catch (e) { toast(e.message || 'שגיאה בטעינת הדוח'); }
  };
  const nodes = await mappingView({ api, toast, onOpenParentReport });
  $app.replaceChildren(...nodes);
}

async function renderCertificatesPage() {
  const nodes = await certificatesView({ api, openModal, closeModal, toast });
  $app.replaceChildren(...nodes);
}

// ---------- router ----------

async function route() {
  const familyMatch = location.pathname.match(/^\/p\/([A-Za-z0-9_-]+)$/);
  if (familyMatch) return familyView(familyMatch[1]);

  if (!me) {
    try { me = (await api('GET', '/api/me')).user; } catch { me = null; }
  }
  renderNav();
  if (!me) return loginView();

  const hash = location.hash || '#/';
  try {
    let m;
    if ((m = hash.match(/^#\/student\/(\d+)$/))) await studentView(m[1]);
    else if (hash === '#/users' && isAdmin()) await usersView();
    else if (hash === '#/texts') await textsView();
    else if (hash === '#/attention') await attentionView();
    else if (hash === '#/mapping') await renderMappingPage();
    else if (hash === '#/certificates') await renderCertificatesPage();
    else await dashboard();
    window.scrollTo(0, 0);
  } catch (e) {
    if (e.status === 401) { me = null; return route(); }
    $app.replaceChildren(h('div', { class: 'card' }, h('p', { class: 'error' }, e.message), h('a', { href: '#/' }, 'חזרה')));
  }
}

window.addEventListener('hashchange', () => { if ($modal.open) closeModal(); closeNav(); route(); });
route();
