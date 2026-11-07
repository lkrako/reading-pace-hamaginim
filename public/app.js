// בקצב הקריאה – single-page app (staff dashboard + parent link view).
// All user-supplied text is inserted with textContent (via h()) – never innerHTML.

const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
const $modal = document.getElementById('modal');
const $modalBody = document.getElementById('modal-body');

import {
  STAFF_LISTENERS, FAMILY_LISTENERS, LEGACY_LISTENERS, isStaffListener, isFamilyListener, listenerLabel,
  FLUENCY, COMPREHENSION, ENJOYMENT,
} from '/scales.js';
import { TIERS, computeAchievements, earnedIds, earnedCount, totalLevels, maxStreak } from '/achievements.js';
import { tokenizeText, wordsOf, alignReading, scoreReading } from '/reading-align.js';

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
  $modalBody.replaceChildren(...content);
  if (!$modal.open) $modal.showModal();
}
const closeModal = () => $modal.close();
$modal.addEventListener('click', (e) => { if (e.target === $modal) closeModal(); });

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
    h('section', { class: 'card' }, h('h2', {}, 'התקדמות בקצב הקריאה'),
      h('p', { class: 'muted small' }, 'מילים נכונות בדקה (מתוך בדיקות קצב)'),
      lineChart(stats.wcpm_series, stats.wcpm_goal)),
    h('section', { class: 'card' }, h('h2', {}, 'דקות קריאה בשבוע'),
      h('p', { class: 'muted small' }, '8 השבועות האחרונים'),
      barChart(stats.weeks, stats.weekly_goal)),
  );
}

function autoBadge(json) {
  let a = null;
  try { a = JSON.parse(json); } catch { return null; }
  const tip = `בדיקה אוטומטית (ניסיוני): ${a.auto.words} מילים, ${a.auto.errors} שגיאות` +
    (a.corrections ? ` · אחרי ${a.corrections} תיקוני מורה: ${a.final.words} מילים, ${a.final.errors} שגיאות` : ' · ללא תיקונים');
  return h('div', { class: 'auto-badge', title: tip }, a.corrections ? `🎙️ ✏️${a.corrections}` : '🎙️');
}

function readingsTable(readings, { canEdit, onEdit, onDelete, showWho }) {
  if (!readings.length) return h('p', { class: 'empty' }, 'עדיין אין רישומי קריאה. זה הזמן להתחיל! 📚');
  return h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {},
      h('th', {}, 'תאריך'), h('th', {}, 'למי הקריא/ה'), h('th', {}, 'דקות'), h('th', {}, 'ספר / טקסט'),
      h('th', {}, 'קצב'), h('th', { class: 'hide-sm' }, 'שטף'), h('th', { class: 'hide-sm' }, 'הבנה'),
      h('th', {}, 'הנאה'), h('th', { class: 'hide-sm' }, 'הערות'), showWho ? h('th', { class: 'hide-sm' }, 'נרשם ע״י') : null, h('th', {}))),
    h('tbody', {}, readings.map((r) => h('tr', {},
      h('td', {}, fmtDate(r.read_on)),
      h('td', {}, listenerLabel(r.listener_type), r.listener_name ? h('div', { class: 'muted small' }, r.listener_name) : null),
      h('td', {}, r.minutes),
      h('td', {}, r.book_title || '—', r.pages ? h('div', { class: 'muted small' }, `${r.pages} עמ׳`) : null),
      h('td', {}, r.wcpm != null
        ? [h('strong', {}, r.wcpm), h('div', { class: 'muted small' }, `${r.timed_words} מילים · ${r.errors ?? 0} שגיאות`),
          r.auto_assessment ? autoBadge(r.auto_assessment) : null]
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
  show(value);
  p.append(desc);
  return p;
}

function emojiPicker(name, value, { big = false } = {}) {
  return picker(name, ENJOYMENT.slice(1).map((e, i) => ({
    value: i + 1, content: [h('span', { class: 'e' }, e.icon), h('span', { class: 'l' }, e.short)],
  })), value, { cls: `emoji-pick${big ? ' big' : ''}`, toggle: true });
}

// ---------- prototype: automatic reading check with speech recognition (school staff only) ----------

const RECENT_TEXTS_KEY = 'rc_auto_texts';
const recentTexts = () => { try { return JSON.parse(localStorage.getItem(RECENT_TEXTS_KEY) || '[]'); } catch { return []; } };
function rememberText(text) {
  const list = [text, ...recentTexts().filter((t) => t !== text)].slice(0, 8);
  try { localStorage.setItem(RECENT_TEXTS_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}

/**
 * Panel: the teacher pastes a (vocalized) text, the child reads aloud, the browser's speech recognition
 * transcribes, and the transcript is aligned with the text. The teacher can then tap words to correct the result
 * (e.g. nikud errors, which speech recognition cannot hear). onApply({ words, errors, seconds, assessment }).
 */
function autoReadingCheck({ onApply }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const body = h('div', { class: 'auto-body', hidden: true });
  const toggle = h('button', { type: 'button', class: 'auto-toggle', onclick: () => { body.hidden = !body.hidden; } },
    '🎙️ בדיקה אוטומטית עם זיהוי דיבור ', h('span', { class: 'beta' }, 'ניסיוני'));
  const panel = h('div', { class: 'auto-check' }, toggle, body);

  if (!SR) {
    body.append(h('p', { class: 'error' }, 'הדפדפן הזה לא תומך בזיהוי דיבור. יש לפתוח את האפליקציה ב-Chrome (מחשב או אנדרואיד) או ב-Safari מעודכן.'));
    return panel;
  }

  // ----- stage 1: setup -----
  function setup(prefill = '') {
    const textArea = h('textarea', { class: 'auto-text-input', rows: 5, placeholder: 'מדביקים כאן את הטקסט שהתלמיד/ה יקרא/ו (אפשר עם ניקוד)' }, prefill);
    const recent = recentTexts();
    const recentSel = recent.length ? h('select', { 'aria-label': 'טקסטים אחרונים', onchange: (e) => { if (e.target.value !== '') textArea.value = recent[+e.target.value]; } },
      h('option', { value: '' }, 'טקסטים אחרונים…'),
      recent.map((t, i) => h('option', { value: i }, t.replace(/[֑-ׇ]/g, '').split(/\s+/).slice(0, 6).join(' ') + '…'))) : null;
    const duration = h('select', { 'aria-label': 'משך הבדיקה' },
      [30, 60, 90, 120].map((sec) => h('option', { value: sec, selected: sec === 60 }, `${sec} שניות`)));
    const err = errorBox();
    body.replaceChildren(
      h('p', { class: 'small muted' }, 'התלמיד/ה קוראים בקול מהמסך. האפליקציה מקשיבה, עוקבת אחרי הטקסט ומחשבת קצב ודיוק. בסוף אפשר לתקן ידנית.'),
      recentSel,
      textArea,
      h('div', { class: 'row' }, h('label', { class: 'row small' }, 'משך:', duration),
        h('button', { type: 'button', class: 'primary', onclick: () => {
          const text = textArea.value.trim();
          if (wordsOf(text).length < 5) return showError(err, { message: 'יש להדביק טקסט של 5 מילים לפחות' });
          rememberText(text);
          read(text, +duration.value);
        } }, '▶️ התחלת קריאה')),
      err,
      h('p', { class: 'tiny muted' }, '🔒 הקול מעובד על ידי שירות זיהוי הדיבור של הדפדפן (ב-Chrome: Google). האפליקציה לא שומרת הקלטה או תמלול, רק את המספרים.'));
  }

  // ----- stage 2: reading -----
  function read(text, limitSec) {
    const tokens = tokenizeText(text);
    const ref = wordsOf(text);
    const spans = [];
    const display = h('div', { class: 'auto-text', dir: 'rtl' }, tokens.map((t) => {
      if (!t.word) return t.text;
      const sp = h('span', { class: 'w' }, t.text); spans.push(sp); return sp;
    }));
    const clock = h('div', { class: 'auto-clock' }, `${limitSec}`);
    const status = h('div', { class: 'auto-status' }, '🎙️ מקשיבים… אפשר להתחיל לקרוא');
    const stopBtn = h('button', { type: 'button', class: 'danger' }, '⏹️ סיום');
    body.replaceChildren(h('div', { class: 'row spread' }, status, h('div', { class: 'row' }, clock, stopBtn)), display);

    let finals = [], interim = '', running = true, finished = false, endTime = null, rec = null, lastError = null;
    const startTime = Date.now();
    const heardWords = () => wordsOf(`${finals.join(' ')} ${interim}`);

    const paint = () => {
      const { status: st, extent } = alignReading(ref, heardWords());
      spans.forEach((sp, i) => { sp.className = `w ${i < extent ? (st[i] === 'ok' ? 'done' : 'miss') : ''}${i === extent ? ' here' : ''}`; });
      spans[extent]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      if (extent === ref.length && running) stop(); // the whole text was read
    };

    const startRec = () => {
      rec = new SR();
      rec.lang = 'he-IL'; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) finals.push(t); else interim += ` ${t}`;
        }
        paint();
      };
      rec.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          running = false; lastError = 'אין הרשאה למיקרופון. יש לאשר גישה למיקרופון בדפדפן ולנסות שוב.';
        } else if (e.error !== 'no-speech' && e.error !== 'aborted') lastError = `שגיאת זיהוי דיבור (${e.error})`;
      };
      // Mobile browsers end recognition after a pause – restart until time is up.
      rec.onend = () => { if (running) { try { rec.start(); } catch { startRec(); } } else finish(); };
      rec.start();
    };

    const timer = setInterval(() => {
      const left = limitSec - Math.floor((Date.now() - startTime) / 1000);
      clock.textContent = String(Math.max(0, left));
      if (left <= 0) stop();
    }, 250);

    function stop() {
      if (!running) return;
      running = false; endTime = Date.now();
      clearInterval(timer);
      status.textContent = '⏳ מסיימים…';
      try { rec.stop(); } catch { /* ignore */ }
      setTimeout(finish, 2500); // in case onend never fires
    }
    function finish() {
      if (finished) return;
      finished = true; clearInterval(timer);
      endTime ??= Date.now();
      if (lastError && !finals.length && !interim) { setup(text); body.prepend(h('p', { class: 'error' }, lastError)); return; }
      const seconds = Math.max(10, Math.round((endTime - startTime) / 1000));
      results(text, tokens, ref, alignReading(ref, heardWords()), seconds);
    }
    stopBtn.addEventListener('click', stop);
    try { startRec(); } catch (e) { running = false; finish(); }
  }

  // ----- stage 3: results + teacher corrections -----
  function results(text, tokens, ref, aligned, seconds) {
    const auto = aligned.status;
    const cur = [...auto];
    const autoScore = scoreReading(auto, seconds);
    const summary = h('div', { class: 'auto-summary' });
    const spans = [];
    const isErr = (s) => s === 'sub' || s === 'skip' || s === 'err';
    const display = h('div', { class: 'auto-text result', dir: 'rtl' }, tokens.map((t) => {
      if (!t.word) return t.text;
      const i = spans.length;
      const sp = h('span', { class: 'w', role: 'button', tabIndex: 0 }, t.text);
      const flip = () => {
        cur[i] = cur[i] === 'ok' ? 'err' : cur[i] === 'unread' ? 'ok' : (isErr(cur[i]) && auto[i] === 'unread') ? 'unread' : 'ok';
        draw();
      };
      sp.addEventListener('click', flip);
      sp.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
      spans.push(sp); return sp;
    }));

    const finalScore = () => scoreReading(cur.map((s) => (s === 'err' ? 'sub' : s)), seconds);
    const corrections = () => cur.filter((s, i) => (s === 'ok') !== (auto[i] === 'ok') || (s === 'unread') !== (auto[i] === 'unread')).length;

    function draw() {
      spans.forEach((sp, i) => {
        const s = cur[i];
        sp.className = `w ${s === 'ok' ? 'done' : s === 'unread' ? '' : 'miss'}${s !== auto[i] ? ' fixed' : ''}`;
        sp.title = s === 'unread' ? 'לא נקרא' : s === 'ok' ? 'נקרא נכון' : aligned.heard[i] && s === 'sub' ? `נשמע: ${aligned.heard[i]}` : 'שגיאה / דילוג';
      });
      const sc = finalScore();
      const stars = sc.accuracy >= 97 ? '⭐⭐⭐' : sc.accuracy >= 90 ? '⭐⭐' : sc.words ? '⭐' : '';
      summary.replaceChildren(
        h('div', { class: 'auto-stars' }, stars),
        h('div', { class: 'auto-nums' },
          h('div', {}, h('strong', {}, sc.wcpm), h('span', {}, 'מילים נכונות בדקה')),
          h('div', {}, h('strong', {}, `${sc.accuracy}%`), h('span', {}, 'דיוק')),
          h('div', {}, h('strong', {}, sc.words), h('span', {}, 'מילים נקראו')),
          h('div', {}, h('strong', {}, sc.errors), h('span', {}, 'שגיאות')),
          h('div', {}, h('strong', {}, seconds), h('span', {}, 'שניות'))),
        corrections() ? h('p', { class: 'tiny muted' }, `✏️ ${corrections()} תיקונים ידניים (לפני התיקון: ${autoScore.words} מילים, ${autoScore.errors} שגיאות)`) : null);
    }
    draw();

    body.replaceChildren(
      summary,
      h('p', { class: 'small auto-legend' }, h('span', { class: 'w done' }, 'נכון'), ' ', h('span', { class: 'w miss' }, 'שגיאה / דילוג'), ' ', h('span', { class: 'w' }, 'לא נקרא')),
      h('p', { class: 'small warn-note' }, '👂 זיהוי הדיבור לא שומע שגיאות ניקוד. אם שמעתם שגיאה, לחצו על המילה כדי לסמן אותה (לחיצה נוספת מבטלת). אפשר ללחוץ גם על מילה שלא זוהתה אבל נקראה נכון.'),
      display,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'primary', onclick: () => {
          const sc = finalScore();
          onApply({
            words: sc.words, errors: sc.errors, seconds,
            assessment: {
              engine: 'webspeech', text_words: ref.length, corrections: corrections(),
              auto: { words: autoScore.words, errors: autoScore.errors, seconds },
              final: { words: sc.words, errors: sc.errors, seconds },
            },
          });
          toast('התוצאות הועברו לבדיקת הקצב ✅');
        } }, '✅ העברת התוצאות לבדיקת הקצב'),
        h('button', { type: 'button', onclick: () => setup(text) }, '🔁 בדיקה חוזרת')));
  }

  setup();
  return panel;
}

/** Staff reading form: school staff (full assessment) or family member (minutes + how it was). */
function readingForm({ initial = {}, title, onSave }) {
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

  const wcpmOut = h('strong', { class: 'wcpm-out' }, '—');
  const autoInput = h('input', { type: 'hidden', name: 'auto_assessment', value: initial.auto_assessment || '' });
  const schoolOnly = h('div', { class: 'grid' },
    h('fieldset', {},
      h('legend', {}, '⏱️ בדיקת קצב (לא חובה)'),
      h('p', { class: 'muted small' }, 'מפעילים טיימר לדקה, התלמיד/ה קורא/ת בקול, וסופרים מילים ושגיאות.'),
      h('div', { class: 'form-grid' },
        h('label', {}, 'מילים שנקראו', h('input', { type: 'number', name: 'timed_words', min: 1, max: 2000, inputMode: 'numeric', value: v('timed_words') })),
        h('label', {}, 'זמן הבדיקה (שניות)', h('input', { type: 'number', name: 'timed_seconds', min: 10, max: 600, inputMode: 'numeric', value: v('timed_seconds', 60) })),
        h('label', {}, 'מספר שגיאות', h('input', { type: 'number', name: 'errors', min: 0, max: 2000, inputMode: 'numeric', value: v('errors') })),
        h('div', {}, h('div', { class: 'muted small' }, 'קצב (מילים נכונות בדקה)'), wcpmOut)),
      autoInput,
      autoReadingCheck({ onApply: ({ words, errors, seconds, assessment }) => {
        form.elements.timed_words.value = words;
        form.elements.timed_seconds.value = seconds;
        form.elements.errors.value = errors;
        autoInput.value = JSON.stringify(assessment);
        updateWcpm();
      } })),
    h('div', {}, h('div', { class: 'field-title' }, 'שטף והבעה'), scalePicker('fluency', FLUENCY, initial.fluency)),
    h('div', {}, h('div', { class: 'field-title' }, 'הבנת הנקרא'), scalePicker('comprehension', COMPREHENSION, initial.comprehension)),
  );
  schoolOnly.hidden = group !== 'school';

  const groupPicker = picker('_group', [
    { value: 'school', content: '🏫 צוות בית הספר' },
    { value: 'family', content: '👨‍👩‍👧 בני משפחה' },
  ], group, { cls: 'segmented', onChange: (gv) => { group = gv; fillSelect(); schoolOnly.hidden = gv !== 'school'; } });

  const form = h('form', { class: 'grid' },
    h('h2', {}, title),
    h('div', {}, h('div', { class: 'field-title' }, 'מי הקשיב/ה לקריאה?'), groupPicker),
    h('div', { class: 'form-grid' },
      h('label', {}, 'תפקיד / קרבה', select),
      h('label', {}, 'שם (לא חובה)', h('input', { name: 'listener_name', maxLength: 80, value: v('listener_name'), placeholder: 'לדוגמה: רותי, סבתא רחל' })),
      h('label', {}, 'תאריך', h('input', { type: 'date', name: 'read_on', required: true, value: v('read_on', todayIso()), max: todayIso() })),
      h('label', {}, 'כמה דקות', h('input', { type: 'number', name: 'minutes', min: 1, max: 600, required: true, inputMode: 'numeric', value: v('minutes') })),
      h('label', {}, 'ספר / טקסט', h('input', { name: 'book_title', maxLength: 150, value: v('book_title') })),
      h('label', {}, 'מספר עמודים', h('input', { type: 'number', name: 'pages', min: 0, max: 2000, inputMode: 'numeric', value: v('pages') })),
    ),
    schoolOnly,
    h('div', {}, h('div', { class: 'field-title' }, 'איך היה?'), emojiPicker('enjoyment', initial.enjoyment)),
    h('label', {}, 'הערות', h('textarea', { name: 'notes', maxLength: 1000 }, v('notes'))),
    err,
    h('div', { class: 'row' },
      h('button', { class: 'primary', type: 'submit' }, 'שמירה'),
      h('button', { type: 'button', onclick: closeModal }, 'ביטול')),
  );
  const updateWcpm = () => {
    const words = +form.elements.timed_words.value, secs = +form.elements.timed_seconds.value || 60, errs = +form.elements.errors.value || 0;
    wcpmOut.textContent = words ? String(Math.max(0, Math.round(((words - errs) * 60) / secs))) : '—';
  };
  form.addEventListener('input', updateWcpm);
  updateWcpm();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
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

  const form = h('form', { class: 'family-form' },
    h('h2', {}, `📖 רישום קריאה של ${name}`),
    step('מתי?', when, dateInput),
    step(`למי ${name} ${g(st, 'הקריא', 'הקריאה', 'הקריא/ה')}?`, who,
      h('input', { name: 'listener_name', maxLength: 80, placeholder: 'מי בדיוק? (לא חובה) – למשל: אמא, סבתא רחל' })),
    step('כמה דקות?', quick, minutesInput),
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
    h('div', { class: 'ach-icon' }, a.icon, a.level ? h('span', { class: 'ach-medal' }, a.tier.medal) : null),
    h('div', { class: 'ach-name' }, a.name),
    h('div', { class: 'ach-tier' }, a.level ? `רמת ${a.tier.name}` : 'עוד לא נפתחה'),
    levelDots(a.level, a.levels.length),
    a.next ? progressBar(a.next.progress) : null,
    h('div', { class: 'ach-hint' }, nextHint(a)));
}

/** Detail modal for one sticker category: every level, what it takes, and a share button. */
function stickerDetail(st, a, { canShare }) {
  openModal(h('div', { class: 'ach-detail' },
    h('div', { class: `ach-hero ${tierClass(a.level)}` },
      h('div', { class: 'ach-hero-icon' }, a.icon),
      h('h2', {}, a.name),
      h('div', {}, a.level ? `${a.tier.medal} רמת ${a.tier.name}` : '🔒 עוד לא נפתחה')),
    h('ul', { class: 'ach-levels' }, a.levels.map((lv) => h('li', { class: lv.got ? 'got' : '' },
      h('span', { class: 'lv-medal' }, lv.got ? lv.tier.medal : '🔒'),
      h('span', { class: 'lv-name' }, lv.tier.name),
      h('span', { class: 'lv-desc' }, lv.desc),
      h('span', { class: 'lv-check' }, lv.got ? '✓' : '')))),
    a.next ? h('p', { class: 'center muted' }, nextHint(a)) : h('p', { class: 'center big-win' }, '👑 כל הרמות הושגו!'),
    h('div', { class: 'row center-row' },
      canShare && a.level ? h('button', { class: 'primary big', onclick: () => shareSticker(st, a) }, '📤 שיתוף') : null,
      h('button', { onclick: closeModal }, 'סגירה'))));
}

function stickersSection(st, achievements, { newIds = new Set(), canShare = false, stats, readings = [] } = {}) {
  const earned = earnedCount(achievements), total = totalLevels(achievements);
  const sorted = [...achievements].sort((x, y) => (y.level > 0) - (x.level > 0) || (y.next?.progress ?? 1) - (x.next?.progress ?? 1));
  return h('section', { class: 'fam-card' },
    h('div', { class: 'row spread' },
      h('h2', {}, `🌟 המדבקות של ${st.first_name}`),
      h('span', { class: 'pill' }, `${earned} מתוך ${total}`)),
    h('p', { class: 'muted small' }, 'לכל מדבקה 5 רמות: 🥉 ארד · 🥈 כסף · 🥇 זהב · 💎 יהלום · 👑 אגדה. לוחצים על מדבקה כדי לראות מה צריך לרמה הבאה.'),
    h('div', { class: 'achs' }, sorted.map((a) => stickerCard(a, {
      isNew: [...newIds].some((id) => id.startsWith(`${a.key}:`)),
      onOpen: (x) => stickerDetail(st, x, { canShare }),
    }))),
    canShare ? h('div', { class: 'center' },
      h('button', { class: 'share-btn', onclick: () => shareProgress(st, stats, achievements, readings) }, '📤 שיתוף ההתקדמות')) : null);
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
  const R = 50, C = 2 * Math.PI * R;
  const pct = goal ? Math.min(1, value / goal) : 0;
  return s('svg', { viewBox: '0 0 120 120', class: `ring${pct >= 1 ? ' done' : ''}`, role: 'img', 'aria-label': `${value} מתוך ${goal} דקות` },
    s('circle', { class: 'ring-bg', cx: 60, cy: 60, r: R }),
    s('circle', { class: 'ring-fg', cx: 60, cy: 60, r: R, 'stroke-dasharray': `${C * pct} ${C}`, transform: 'rotate(-90 60 60)' }),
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
      h('div', { class: 'star' }, read ? '⭐' : iso > today ? '' : '·'),
      h('div', { class: 'letter' }, letter));
  });
  const goal = stats.weekly_goal;
  const left = goal ? goal - stats.week_minutes : null;
  return h('section', { class: 'fam-card week' },
    h('h2', {}, 'השבוע שלנו'),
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
  const tile = (icon, value, label) => h('div', { class: 'fact' }, h('div', { class: 'fact-icon' }, icon), h('div', { class: 'fact-value' }, value), h('div', { class: 'fact-label' }, label));
  return h('div', { class: 'facts' },
    stats.streak > 0 || !readings.length ? tile('🔥', stats.streak, 'ימים ברצף') : tile('🔥', maxStreak(readings), 'השיא: ימים ברצף'),
    tile('📚', stats.total_sessions, 'פעמים קראנו'),
    tile('⏱️', stats.total_minutes, 'דקות קריאה'),
    tile(avgJoy ? ENJOYMENT[avgJoy].icon : '🙂', avgJoy ? ENJOYMENT[avgJoy].short : '—', 'בדרך כלל'));
}

function paceJourney(st, stats) {
  const series = stats.wcpm_series;
  const card = h('section', { class: 'fam-card' }, h('h2', {}, '🚀 המסע לקריאה שוטפת'));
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
        h('span', { class: 'ui-icon' }, a.icon), h('span', {}, `${a.name} · רמת ${a.tier.name} ${a.tier.medal}`)))) : null,
    h('div', { class: 'row center-row' },
      unlocked.length ? h('button', { class: 'share-btn', onclick: () => shareSticker(st, unlocked[0]) }, '📤 שיתוף ההישג') : null,
      h('button', { class: 'primary big', onclick: closeModal }, 'יופי! 😊'))));
}

async function familyView(token, { celebrateAfter = false } = {}) {
  $nav.replaceChildren();
  document.body.classList.add('family');
  let data;
  try { data = await api('GET', `/api/family/${encodeURIComponent(token)}`); }
  catch (e) {
    $app.replaceChildren(h('div', { class: 'card login' }, h('h1', {}, 'הקישור אינו זמין'), h('p', {}, e.message)));
    return;
  }
  const { student: st, readings, stats } = data;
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

  const LOG_PREVIEW = 6;
  const logList = h('ul', { class: 'log' }, readings.slice(0, LOG_PREVIEW).map((r) => readingItem(r, { onDelete })));
  const showAll = readings.length > LOG_PREVIEW ? h('button', { class: 'link', onclick: () => {
    logList.replaceChildren(...readings.map((r) => readingItem(r, { onDelete }))); showAll.remove();
  } }, `הצגת כל ${readings.length} הרישומים`) : null;

  $app.replaceChildren(
    // Always-visible "add a reading" button, pinned to the top of the screen.
    h('div', { class: 'add-bar' },
      h('button', { class: 'add-reading', onclick: add },
        h('span', { class: 'add-plus', 'aria-hidden': 'true' }, '+'),
        h('span', { class: 'add-text' },
          h('span', { class: 'add-title' }, 'הוספת רישום קריאה'),
          h('span', { class: 'add-sub' }, `${st.first_name} ${g(st, 'קרא', 'קראה', 'קרא/ה')} היום? לוחצים כאן 📖`)))),
    h('section', { class: 'fam-hero' },
      h('div', { class: 'fam-hello' }, `שלום למשפחה של ${st.first_name} 👋`),
      h('h1', {}, `כרטיס הקריאה של ${st.first_name}`),
      h('p', { class: 'encourage' }, encouragement(st, stats))),
    weekCard(st, stats, readings),
    funFacts(st, stats, readings),
    paceJourney(st, stats),
    stickersSection(st, achievements, { newIds, canShare: true, stats, readings }),
    h('section', { class: 'fam-card' }, h('h2', {}, '📊 דקות קריאה בכל שבוע'), barChart(stats.weeks, stats.weekly_goal)),
    h('section', { class: 'fam-card' },
      h('div', { class: 'row spread' }, h('h2', {}, '📖 יומן הקריאה'), h('button', { onclick: add }, '+ הוספה')),
      readings.length ? [logList, showAll] : h('p', { class: 'empty' }, 'עוד אין רישומים. לוחצים על הכפתור למעלה ומתחילים! 🌱')),
    h('p', { class: 'muted small center' }, '🔒 הקישור הזה אישי ומיועד למשפחה בלבד. אין להעביר אותו לאחרים.'),
  );
  if (celebrateAfter) {
    const unlocked = achievements.filter((a) => [...newIds].some((id) => id.startsWith(`${a.key}:`)));
    celebrate(st, stats, unlocked);
  }
}

// ---------- staff ----------

let me = null;
const isAdmin = () => me && (me.role === 'owner' || me.role === 'admin');
const ROLE_LABELS = { owner: 'בעלים', admin: 'מנהל/ת מערכת', teacher: 'צוות חינוכי' };

function renderNav() {
  if (!me) { $nav.replaceChildren(); return; }
  $nav.replaceChildren(
    h('span', { class: 'who' }, me.display_name || me.email),
    h('a', { class: 'btn', href: '#/' }, 'תלמידים'),
    isAdmin() ? h('a', { class: 'btn', href: '#/users' }, 'הרשאות') : null,
    h('button', { onclick: async () => { await api('POST', '/api/logout'); me = null; location.hash = '#/'; route(); } }, 'יציאה'),
  );
}

const LOGIN_ERRORS = {
  not_allowed: 'לחשבון Google הזה אין הרשאת גישה. פנו לבעלים או למנהל/ת המערכת כדי לקבל הרשאה.',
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
  const loginError = LOGIN_ERRORS[params.get('login_error')];
  if (params.has('login_error')) history.replaceState(null, '', location.pathname + location.hash);
  const config = await api('GET', '/api/auth/config').catch(() => ({}));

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
  const classes = [...new Set(students.map((s) => s.class_name).filter(Boolean))].sort();
  const search = h('input', { type: 'search', placeholder: 'חיפוש לפי שם…', 'aria-label': 'חיפוש' });
  const classSel = h('select', { 'aria-label': 'סינון לפי כיתה' }, h('option', { value: '' }, 'כל הכיתות'),
    classes.map((c) => h('option', { value: c }, c)));
  const showInactive = h('input', { type: 'checkbox' });
  const tbody = h('tbody');

  const draw = () => {
    const q = search.value.trim();
    const list = students.filter((st) => (!q || fullName(st).includes(q)) && (!classSel.value || st.class_name === classSel.value)
      && (showInactive.checked || st.active));
    tbody.replaceChildren(...list.map((st) => {
      const t = st.stats;
      const ago = daysAgo(t.last_read_on);
      const pct = t.weekly_goal ? Math.round((t.week_minutes / t.weekly_goal) * 100) : null;
      return h('tr', { class: `clickable${st.active ? '' : ' inactive'}`, onclick: () => { location.hash = `#/student/${st.id}`; } },
        h('td', {}, h('strong', {}, fullName(st))),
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
  for (const el of [search, classSel, showInactive]) el.addEventListener('input', draw);

  const active = students.filter((st) => st.active);
  const readThisWeek = active.filter((st) => st.stats.week_minutes > 0).length;
  const metGoal = active.filter((st) => st.stats.weekly_goal && st.stats.week_minutes >= st.stats.weekly_goal).length;
  const quiet = active.filter((st) => { const a = daysAgo(st.stats.last_read_on); return a === null || a > 4; }).length;

  $app.replaceChildren(
    h('div', { class: 'row spread' }, h('h1', {}, 'כרטיסי קריאה'),
      h('button', { class: 'primary', onclick: () => studentForm(null, (r) => { location.hash = `#/student/${r.id}`; }) }, '+ תלמיד/ה חדש/ה')),
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'תלמידים פעילים'), h('div', { class: 'value' }, active.length)),
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'קראו השבוע'), h('div', { class: 'value' }, readThisWeek)),
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'עמדו ביעד השבועי'), h('div', { class: 'value' }, metGoal)),
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'לא קראו 5+ ימים'), h('div', { class: `value ${quiet ? 'down' : ''}` }, quiet))),
    h('section', { class: 'card' },
      h('div', { class: 'row' }, search, classSel, h('label', { class: 'row small' }, showInactive, 'הצגת לא פעילים')),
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

async function studentView(id) {
  const { student: st, readings, stats } = await api('GET', `/api/students/${id}`);
  const reload = () => studentView(id);
  const add = () => readingForm({
    title: `רישום קריאה – ${fullName(st)}`,
    onSave: async (d) => { await api('POST', `/api/students/${id}/readings`, d); toast('נשמר'); reload(); },
  });
  $app.replaceChildren(
    h('p', {}, h('a', { href: '#/' }, '→ חזרה לכל התלמידים')),
    h('section', { class: 'card' },
      h('div', { class: 'row spread' },
        h('div', {},
          h('h1', {}, fullName(st), st.active ? null : h('span', { class: 'badge warn' }, ' לא פעיל/ה')),
          h('div', { class: 'muted' }, [st.grade && `שכבה ${st.grade}`, st.class_name && `כיתה ${st.class_name}`,
            st.wcpm_goal && `יעד קצב ${st.wcpm_goal}`, st.weekly_minutes_goal && `יעד שבועי ${st.weekly_minutes_goal} דק׳`].filter(Boolean).join(' · ')),
          st.notes ? h('p', { class: 'small' }, '📝 ', st.notes) : null),
        h('div', { class: 'row' },
          h('button', { onclick: () => studentForm(st, reload) }, 'עריכת פרטים'),
          h('button', { class: 'primary', onclick: add }, '+ רישום קריאה')))),
    statTiles(stats),
    chartsSection(stats),
    h('section', { class: 'card' },
      h('div', { class: 'row spread' }, h('h2', {}, 'יומן קריאה'),
        h('span', { class: 'muted small' }, Object.entries(stats.listeners).map(([k, n]) => `${listenerLabel(k)}: ${n}`).join(' · '))),
      readingsTable(readings, {
        showWho: true,
        canEdit: () => true,
        onEdit: (r) => readingForm({
          title: 'עריכת רישום', initial: r,
          onSave: async (d) => { await api('PUT', `/api/readings/${r.id}`, d); toast('עודכן'); reload(); },
        }),
        onDelete: async (r) => {
          if (!(await confirmDialog('למחוק את הרישום?', 'מחיקה'))) return;
          await api('DELETE', `/api/readings/${r.id}`); toast('נמחק'); reload();
        },
      })),
    stickersSection(st, computeAchievements(readings, st, stats)),
    parentLinkSection(st),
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
    else await dashboard();
    window.scrollTo(0, 0);
  } catch (e) {
    if (e.status === 401) { me = null; return route(); }
    $app.replaceChildren(h('div', { class: 'card' }, h('p', { class: 'error' }, e.message), h('a', { href: '#/' }, 'חזרה')));
  }
}

window.addEventListener('hashchange', () => { if ($modal.open) closeModal(); route(); });
route();
