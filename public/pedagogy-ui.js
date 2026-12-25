// Pedagogical UI components for staff views (4D profile, error-pattern analysis,
// grade norms & repeated-text chart, comprehension rubric, intervention impact,
// class/grade mapping board, CSV export, and printable parent-conference report).
// All user-supplied text is inserted via textContent (h()/s()) — never innerHTML.

import { FLUENCY, COMPREHENSION } from '/scales.js';
import { ATTENTION_CATEGORIES } from '/attention.js';
import { earnedCount, maxStreak } from '/achievements.js';
import {
  GRADE_ORDER,
  COMPREHENSION_QUESTION_TYPES,
  INSTRUCTIONAL_GROUPS,
  extractGradeLetter,
  suggestComprehensionLevel,
  generateComprehensionQuestions,
  buildParentReportSummary,
} from '/pedagogy.js';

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

const fmtDate = (iso) => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${+d}.${+m}.${y}`; };
const shortDate = (iso) => { if (!iso) return ''; const [, m, d] = iso.split('-'); return `${+d}.${+m}`; };
const fullName = (st) => `${st.first_name} ${st.last_name}`;
const signed = (n, suffix = '') => (n == null ? '—' : `${n > 0 ? '+' : ''}${n}${suffix}`);

function accuracyTone(acc) {
  if (acc == null) return '';
  if (acc >= 95) return 'good';
  if (acc >= 90) return 'warn';
  return 'bad';
}

function normTone(status) {
  if (status === 'above' || status === 'in_range') return 'good';
  if (status === 'below') return 'warn';
  return '';
}

function miniScaleBar(val, max = 6, cls = '') {
  return h('div', { class: `ped-scale-bar ${cls}`, 'aria-hidden': 'true' },
    Array.from({ length: max }, (_, i) => h('span', { class: val && i < val ? 'on' : '' })));
}

// ---------- 1. Staff 4D Reading Profile + Fair Text & Grade Norm Chart ----------

function staffDualChart(points, { goal, norm, showAccuracy = true, showNorm = true, onInspect }) {
  if (!points.length) {
    return h('p', { class: 'muted empty' }, 'אין מדידות מתוזמנות להצגה בסינון הנוכחי.');
  }
  const W = 620, H = 260, P = { t: 24, r: 44, b: 42, l: 44 };
  const wcpmVals = points.map((p) => p.wcpm);
  const normMax = showNorm && norm ? norm.max : 0;
  const normMin = showNorm && norm ? norm.min : Infinity;
  const maxW = Math.max(...wcpmVals, goal || 0, normMax, 20) * 1.12;
  const minW = Math.max(0, Math.min(...wcpmVals, normMin) * 0.8);
  const spanW = Math.max(10, maxW - minW);

  const accVals = points.map((p) => p.accuracy).filter((v) => v != null);
  const minAcc = accVals.length && Math.min(...accVals) < 60 ? 0 : 50;
  const maxAcc = 100;

  // RTL: oldest on the right, newest on the left.
  const x = (i) => (points.length === 1 ? W / 2 : W - P.r - (i / (points.length - 1)) * (W - P.l - P.r));
  const yW = (v) => P.t + (1 - (v - minW) / spanW) * (H - P.t - P.b);
  const yA = (v) => P.t + (1 - (v - minAcc) / (maxAcc - minAcc)) * (H - P.t - P.b);

  const ticks = 4;
  const grid = Array.from({ length: ticks + 1 }, (_, i) => {
    const v = minW + (spanW * i) / ticks;
    return [
      s('line', { class: 'gridline', x1: P.l, x2: W - P.r, y1: yW(v), y2: yW(v) }),
      s('text', { x: P.l - 6, y: yW(v) + 4, 'text-anchor': 'end' }, Math.round(v)),
    ];
  });

  const accAxis = showAccuracy && accVals.length ? [50, 75, 90, 100].filter((v) => v >= minAcc).map((v) => [
    s('text', { class: 'acc-axis-label', x: W - P.r + 6, y: yA(v) + 4, 'text-anchor': 'start' }, `${v}%`),
    v === 90 ? s('line', { class: 'acc-threshold', x1: P.l, x2: W - P.r, y1: yA(90), y2: yA(90) }) : null,
  ]) : null;

  const normBand = showNorm && norm ? [
    s('rect', {
      class: 'norm-band',
      x: P.l,
      y: yW(norm.max),
      width: W - P.l - P.r,
      height: Math.max(2, yW(norm.min) - yW(norm.max)),
    }),
    s('text', {
      class: 'norm-label',
      x: P.l + 6,
      y: yW(norm.max) + 13,
      'text-anchor': 'start',
    }, `טווח נורמה ${norm.label} (${norm.min}–${norm.max})`),
  ] : null;

  const wcpmPts = points.map((p, i) => `${x(i)},${yW(p.wcpm)}`).join(' ');
  const accPoints = points.map((p, i) => (p.accuracy != null ? { i, v: p.accuracy } : null)).filter(Boolean);
  const accPts = accPoints.map((pt) => `${x(pt.i)},${yA(pt.v)}`).join(' ');
  const every = Math.ceil(points.length / 7);
  const showShortText = points.length <= 6;

  return h('div', { class: 'chart ped-chart' },
    s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'גרף קצב ודיוק קריאה עם טווח שכבה' },
      grid,
      normBand,
      accAxis,
      goal ? [
        s('line', { class: 'goal', x1: P.l, x2: W - P.r, y1: yW(goal), y2: yW(goal) }),
        s('text', { class: 'goal-label', x: W - P.r - 4, y: yW(goal) - 5, 'text-anchor': 'end' }, `יעד אישי ${goal}`),
      ] : null,
      points.length > 1 ? s('polyline', { class: 'line', points: wcpmPts }) : null,
      showAccuracy && accPoints.length > 1 ? s('polyline', { class: 'acc-line', points: accPts }) : null,
      showAccuracy ? accPoints.map((pt) => s('circle', {
        class: `acc-dot${pt.v < 90 ? ' low' : ''}`,
        cx: x(pt.i),
        cy: yA(pt.v),
        r: 3.5,
      }, s('title', {}, `${fmtDate(points[pt.i].date)}: דיוק ${pt.v}%`))) : null,
      points.map((p, i) => {
        const meta = [
          fmtDate(p.date),
          p.text_title ? `${p.text_title}${p.text_level ? ` (${p.text_level})` : ''}` : null,
          `קצב: ${p.wcpm} מ״ד`,
          p.accuracy != null ? `דיוק: ${p.accuracy}%` : null,
          p.fluency != null ? `שטף: ${p.fluency}/6` : null,
          p.comprehension != null ? `הבנה: ${p.comprehension}/6` : null,
        ].filter(Boolean).join(' · ');
        const dot = s('circle', {
          class: 'dot interactive-dot',
          cx: x(i),
          cy: yW(p.wcpm),
          r: 5,
          tabindex: 0,
        }, s('title', {}, meta));
        if (onInspect) {
          dot.addEventListener('mouseenter', () => onInspect(p));
          dot.addEventListener('click', () => onInspect(p));
          dot.addEventListener('focus', () => onInspect(p));
        }
        return [
          dot,
          showShortText && p.text_title
            ? s('text', { class: 'pt-text-tag', x: x(i), y: yW(p.wcpm) - 9, 'text-anchor': 'middle' },
              `${p.text_title.slice(0, 12)}${p.text_title.length > 12 ? '…' : ''}${p.text_level ? ` (${p.text_level})` : ''}`)
            : null,
        ];
      }),
      points.map((p, i) => (i % every === 0 || i === points.length - 1)
        ? s('text', { x: x(i), y: H - 20, 'text-anchor': 'middle' }, shortDate(p.date)) : null),
      s('text', { class: 'axis-caption', x: P.l - 6, y: 14, 'text-anchor': 'end' }, 'מ״ד'),
      showAccuracy && accVals.length ? s('text', { class: 'acc-axis-label', x: W - P.r + 6, y: 14, 'text-anchor': 'start' }, 'דיוק') : null,
    ));
}

function fluencyCompChart(series) {
  const pts = series.filter((p) => p.fluency != null || p.comprehension != null);
  if (!pts.length) return null;
  const W = 620, H = 135, P = { t: 16, r: 44, b: 26, l: 44 };
  const x = (i) => (pts.length === 1 ? W / 2 : W - P.r - (i / (pts.length - 1)) * (W - P.l - P.r));
  const y = (v) => P.t + (1 - (v - 1) / 5) * (H - P.t - P.b);
  const fluPts = pts.map((p, i) => (p.fluency != null ? { i, v: p.fluency, p } : null)).filter(Boolean);
  const compPts = pts.map((p, i) => (p.comprehension != null ? { i, v: p.comprehension, p } : null)).filter(Boolean);
  const every = Math.ceil(pts.length / 7);

  return h('div', { class: 'chart ped-sub-chart' },
    h('div', { class: 'row spread small muted' },
      h('span', {}, 'מגמת שטף והבנת הנקרא לאורך זמן (סולם 1–6)'),
      h('span', { class: 'ped-legend' },
        h('span', { class: 'ped-leg-item' }, h('i', { class: 'leg-dot flu' }), 'שטף והבעה'),
        h('span', { class: 'ped-leg-item' }, h('i', { class: 'leg-dot comp' }), 'הבנת הנקרא'))),
    s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'גרף שטף והבנת הנקרא לאורך זמן' },
      [1, 3, 5, 6].map((lv) => [
        s('line', { class: 'gridline', x1: P.l, x2: W - P.r, y1: y(lv), y2: y(lv) }),
        s('text', { x: P.l - 6, y: y(lv) + 4, 'text-anchor': 'end' }, lv),
      ]),
      fluPts.length > 1 ? s('polyline', { class: 'flu-line', points: fluPts.map((pt) => `${x(pt.i)},${y(pt.v)}`).join(' ') }) : null,
      compPts.length > 1 ? s('polyline', { class: 'comp-line', points: compPts.map((pt) => `${x(pt.i)},${y(pt.v)}`).join(' ') }) : null,
      fluPts.map((pt) => s('circle', { class: 'flu-dot', cx: x(pt.i), cy: y(pt.v), r: 4 },
        s('title', {}, `${fmtDate(pt.p.date)} · שטף: ${pt.v}/6 (${FLUENCY[pt.v]?.short || ''})`))),
      compPts.map((pt) => s('circle', { class: 'comp-dot', cx: x(pt.i), cy: y(pt.v), r: 4 },
        s('title', {}, `${fmtDate(pt.p.date)} · הבנה: ${pt.v}/6 (${COMPREHENSION[pt.v]?.short || ''})`))),
      pts.map((p, i) => (i % every === 0 || i === pts.length - 1)
        ? s('text', { x: x(i), y: H - 6, 'text-anchor': 'middle' }, shortDate(p.date)) : null),
    ));
}

export function fourDimProfileSection(student, profile4d, instructionalGroup) {
  const latest = profile4d?.latest || {};
  const series = profile4d?.series || [];
  const timedSeries = profile4d?.timed_series || [];
  const norm = profile4d?.norm || null;
  const repeated = profile4d?.repeated_texts || [];

  let showAccuracy = true;
  let showNorm = !!norm;
  let selectedTextId = '';

  // Distinct library texts in timed series
  const textOptions = [];
  const seenTextIds = new Set();
  for (const p of timedSeries) {
    if (p.text_id && !seenTextIds.has(p.text_id)) {
      seenTextIds.add(p.text_id);
      const count = timedSeries.filter((x) => x.text_id === p.text_id).length;
      textOptions.push({ id: p.text_id, title: p.text_title || `טקסט #${p.text_id}`, level: p.text_level, count });
    }
  }
  textOptions.sort((a, b) => b.count - a.count);

  const chartMount = h('div');
  const inspectBar = h('div', { class: 'ped-inspect-bar small' });
  const textFilterSelect = h('select', { 'aria-label': 'סינון גרף לפי טקסט' },
    h('option', { value: '' }, `כל המדידות (${timedSeries.length})`),
    textOptions.map((t) => h('option', { value: String(t.id) },
      `${t.count >= 2 ? '🔁 ' : ''}${t.title}${t.level ? ` · ${t.level}` : ''} (${t.count} מדידות)`)));

  const renderInspect = (p) => {
    if (!p) {
      inspectBar.textContent = 'רחפו או לחצו על נקודה בגרף לצפייה בשם הטקסט, רמתו וכל ארבעת הממדים.';
      return;
    }
    inspectBar.replaceChildren(
      h('strong', {}, fmtDate(p.date)),
      p.text_title ? h('span', { class: 'badge' }, `📄 ${p.text_title}${p.text_level ? ` · ${p.text_level}` : ''}`) : null,
      h('span', {}, `קצב: ${p.wcpm} מ״ד`),
      p.accuracy != null ? h('span', { class: `ped-inline-${accuracyTone(p.accuracy)}` }, `דיוק: ${p.accuracy}%`) : null,
      p.fluency != null ? h('span', {}, `שטף: ${p.fluency}/6 (${FLUENCY[p.fluency]?.short})`) : null,
      p.comprehension != null ? h('span', {}, `הבנה: ${p.comprehension}/6 (${COMPREHENSION[p.comprehension]?.short})`) : null,
    );
  };

  const renderChart = () => {
    const filtered = selectedTextId
      ? timedSeries.filter((p) => String(p.text_id) === String(selectedTextId))
      : timedSeries;
    chartMount.replaceChildren(staffDualChart(filtered, {
      goal: student.wcpm_goal,
      norm,
      showAccuracy,
      showNorm,
      onInspect: renderInspect,
    }));
    renderInspect(filtered.at(-1) || null);
  };
  textFilterSelect.addEventListener('change', () => { selectedTextId = textFilterSelect.value; renderChart(); });
  renderChart();

  const dimCard = (title, main, sub, tone = '', extra = null) => h('div', { class: `ped-dim-card ${tone ? `tone-${tone}` : ''}` },
    h('div', { class: 'ped-dim-title' }, title),
    h('div', { class: 'ped-dim-val' }, main),
    extra,
    h('div', { class: 'ped-dim-sub' }, sub));

  const insight = profile4d?.balance_insight;
  const subChart = fluencyCompChart(series);

  return h('section', { class: 'card ped-card' },
    h('div', { class: 'row spread' },
      h('div', {},
        h('h2', {}, '🧭 פרופיל קריאה ארבע־ממדי (קצב × דיוק × שטף × הבנה)'),
        h('p', { class: 'muted small' }, 'תצוגה משולבת לצוות בלבד — כולל אחוז דיוק, שם ורמת הטקסט וטווח נורמה לשכבה.')),
      instructionalGroup ? h('span', { class: `badge ped-group-pill tone-${instructionalGroup.tone}` }, `קבוצה מוצעת: ${instructionalGroup.label}`) : null),

    h('div', { class: 'ped-dim-grid' },
      dimCard(
        'קצב קריאה',
        latest.wcpm != null ? `${latest.wcpm} מ״ד` : '—',
        norm ? `${profile4d.norm_status.label} (${norm.min}–${norm.max})` : (student.wcpm_goal ? `יעד אישי: ${student.wcpm_goal}` : 'טרם נמדד'),
        normTone(profile4d?.norm_status?.status),
      ),
      dimCard(
        'אחוז דיוק',
        latest.accuracy != null ? `${latest.accuracy}%` : '—',
        profile4d?.averages?.accuracy != null ? `ממוצע כללי: ${profile4d.averages.accuracy}% · יעד 95%+` : 'טרם נמדד',
        accuracyTone(latest.accuracy),
      ),
      dimCard(
        'שטף והבעה',
        latest.fluency != null ? `${latest.fluency} / 6` : '—',
        latest.fluency ? FLUENCY[latest.fluency]?.short : 'טרם הוערך',
        latest.fluency >= 5 ? 'good' : latest.fluency && latest.fluency <= 2 ? 'bad' : '',
        miniScaleBar(latest.fluency, 6, 'flu'),
      ),
      dimCard(
        'הבנת הנקרא',
        latest.comprehension != null ? `${latest.comprehension} / 6` : '—',
        latest.comprehension ? COMPREHENSION[latest.comprehension]?.short : 'טרם הוערכה',
        latest.comprehension >= 5 ? 'good' : latest.comprehension && latest.comprehension <= 2 ? 'bad' : '',
        miniScaleBar(latest.comprehension, 6, 'comp'),
      ),
    ),

    insight ? h('div', { class: `ped-insight tone-${insight.tone}` },
      h('strong', {}, insight.title, ': '),
      h('span', {}, insight.detail)) : null,

    timedSeries.length ? h('div', { class: 'ped-chart-box' },
      h('div', { class: 'row spread ped-chart-controls' },
        h('div', { class: 'row' },
          textOptions.length ? textFilterSelect : null,
          h('label', { class: 'row ped-toggle small' },
            h('input', { type: 'checkbox', checked: showAccuracy, onchange: (e) => { showAccuracy = e.target.checked; renderChart(); } }),
            'קו אחוז דיוק (%)'),
          norm ? h('label', { class: 'row ped-toggle small' },
            h('input', { type: 'checkbox', checked: showNorm, onchange: (e) => { showNorm = e.target.checked; renderChart(); } }),
            `טווח נורמה (${norm.label})`) : null),
        h('div', { class: 'ped-legend small muted' },
          h('span', { class: 'ped-leg-item' }, h('i', { class: 'leg-dot pace' }), 'קצב (מ״ד)'),
          h('span', { class: 'ped-leg-item' }, h('i', { class: 'leg-dot acc' }), 'דיוק (%)'))),
      chartMount,
      inspectBar,
    ) : h('p', { class: 'muted empty' }, 'עוד אין בדיקות קצב של הצוות. בבדיקה הבאה יוצגו כאן קצב, דיוק, שם הטקסט וטווח השכבה.'),

    subChart,

    repeated.length ? h('div', { class: 'ped-repeated-box' },
      h('h3', {}, '🔁 השוואה הוגנת — מדידות חוזרות על אותו טקסט'),
      h('div', { class: 'ped-repeated-list' }, repeated.map((rep) => h('div', { class: 'ped-repeated-item' },
        h('div', {},
          h('strong', {}, rep.text_title),
          rep.text_level ? h('span', { class: 'badge' }, ` ${rep.text_level}`) : null,
          h('div', { class: 'small muted' },
            `${fmtDate(rep.first.date)} (${rep.first.wcpm} מ״ד${rep.first.accuracy != null ? `, ${rep.first.accuracy}%` : ''}) ← ${fmtDate(rep.latest.date)} (${rep.latest.wcpm} מ״ד${rep.latest.accuracy != null ? `, ${rep.latest.accuracy}%` : ''}) · ${rep.attempts.length} מדידות`)),
        h('div', { class: 'row' },
          h('span', { class: `badge ${rep.wcpm_delta >= 0 ? 'ok' : 'warn'}` }, `${signed(rep.wcpm_delta, ' מ״ד')}`),
          rep.accuracy_delta != null ? h('span', { class: `badge ${rep.accuracy_delta >= 0 ? 'ok' : 'warn'}` }, `${signed(rep.accuracy_delta, '% דיוק')}`) : null,
          h('button', {
            type: 'button',
            class: 'link small',
            onclick: () => { selectedTextId = String(rep.text_id); textFilterSelect.value = selectedTextId; renderChart(); },
          }, 'הצגה בגרף')))))) : null,
  );
}

// ---------- 2. Automatic Error-Pattern Profile Section ----------

export function errorProfileSection(student, errorProfile, { onSendTopWords } = {}) {
  const counts = errorProfile?.counts || { total: 0, word: 0, phrase: 0, vowel: 0, marked_readings: 0, error_words: 0 };
  const br = errorProfile?.breakdown || { word_pct: 0, phrase_pct: 0, vowel_pct: 0 };

  if (!counts.total) {
    return h('section', { class: 'card ped-card' },
      h('h2', {}, '🔍 ניתוח אוטומטי של דפוסי שגיאות'),
      h('p', { class: 'muted small' }, 'כאשר הצוות מסמן שגיאות מילה, צירוף או אות/תנועה בטקסט מהספרייה, תופק כאן אוטומטית תמונת דפוסי השגיאות של התלמיד/ה לאורך זמן.'));
  }

  const maxVowel = Math.max(...(errorProfile.recurring_vowels || []).map((v) => v.count), 1);
  const seg = (cls, pct, title) => {
    if (!pct) return null;
    const el = h('span', { class: `ped-bar-seg ${cls}`, title });
    el.style.width = `${pct}%`;
    return el;
  };

  return h('section', { class: 'card ped-card' },
    h('div', { class: 'row spread' },
      h('div', {},
        h('h2', {}, '🔍 ניתוח אוטומטי של דפוסי שגיאות'),
        h('p', { class: 'muted small' }, `מבוסס על ${counts.marked_readings} בדיקות מסומנות · ${counts.total} סימונים (${counts.error_words} מופעי מילים שגויות)`)),
      onSendTopWords && errorProfile.challenging_words?.length
        ? h('button', {
          type: 'button',
          class: 'primary',
          onclick: () => onSendTopWords(errorProfile.challenging_words.slice(0, 5)),
        }, '✨ שליחת המילים המאתגרות לאימון') : null),

    h('div', { class: 'ped-breakdown' },
      h('div', { class: 'ped-stacked-bar', role: 'img', 'aria-label': `מילה ${br.word_pct}%, צירוף ${br.phrase_pct}%, תנועה ${br.vowel_pct}%` },
        seg('seg-word', br.word_pct, `שגיאות מילה: ${counts.word}`),
        seg('seg-phrase', br.phrase_pct, `שגיאות צירוף: ${counts.phrase}`),
        seg('seg-vowel', br.vowel_pct, `שגיאות תנועה/אות: ${counts.vowel}`)),
      h('div', { class: 'ped-breakdown-chips' },
        h('span', { class: 'ped-br-chip word' }, `מילה: ${counts.word} (${br.word_pct}%)`),
        h('span', { class: 'ped-br-chip phrase' }, `צירוף: ${counts.phrase} (${br.phrase_pct}%)`),
        h('span', { class: 'ped-br-chip vowel' }, `תנועה / ניקוד: ${counts.vowel} (${br.vowel_pct}%)`))),

    errorProfile.focus_tips?.length ? h('div', { class: 'ped-focus-tips' },
      h('strong', { class: 'small' }, '🎯 מוקדים מומלצים להקניה / שילוב:'),
      h('ul', {}, errorProfile.focus_tips.map((t) => h('li', { class: 'small' }, t)))) : null,

    h('div', { class: 'ped-err-grid' },
      // Column 1: recurring vowels / niqqud
      h('div', { class: 'ped-err-panel' },
        h('h3', {}, 'תנועות וניקוד שחוזרים כשגויים'),
        errorProfile.recurring_vowels?.length
          ? h('div', { class: 'ped-v-list' }, errorProfile.recurring_vowels.map((v) => {
            const fill = h('span');
            fill.style.width = `${Math.round((v.count / maxVowel) * 100)}%`;
            const spec = v.specific_marks?.length > 1
              ? ` (${v.specific_marks.map((m) => `${m.name} ×${m.count}`).join(', ')})`
              : '';
            return h('div', { class: 'ped-v-row' },
              h('div', { class: 'row spread small' },
                h('strong', {}, v.label, h('span', { class: 'muted' }, spec)),
                h('span', { class: 'badge warn' }, `×${v.count}`)),
              h('div', { class: 'ped-v-bar' }, fill),
              v.examples?.length ? h('div', { class: 'ped-examples', dir: 'rtl' },
                v.examples.map((ex) => h('span', { class: 'ped-nikud-chip' }, ex))) : null);
          }))
          : h('p', { class: 'muted small' }, 'עוד לא סומנו שגיאות תנועה/ניקוד ספציפיות (במצב סימון "תנועה / אות").')),

      // Column 2: confusable / recurring letters
      h('div', { class: 'ped-err-panel' },
        h('h3', {}, 'אותיות דומות ומוקדי זיהוי'),
        errorProfile.confusable_pairs?.length
          ? h('div', { class: 'ped-pair-list' }, errorProfile.confusable_pairs.map((p) => h('div', { class: `ped-pair-row${p.both_present ? ' both' : ''}` },
            h('div', { class: 'row spread' },
              h('strong', { class: 'ped-pair-label' }, p.label),
              h('span', { class: `badge ${p.both_present ? 'warn' : ''}` }, p.both_present ? `בלבול אפשרי · ×${p.count}` : `×${p.count}`)),
            h('div', { class: 'small muted' }, `${p.kind} · ${p.breakdown.map((b) => `${b.letter} (×${b.count})`).join(' · ')}`),
            p.examples?.length ? h('div', { class: 'ped-examples', dir: 'rtl' },
              p.examples.map((ex) => h('span', { class: 'ped-nikud-chip' }, ex))) : null)))
          : errorProfile.recurring_letters?.length
            ? h('div', { class: 'ped-examples', dir: 'rtl' }, errorProfile.recurring_letters.map((l) => h('span', { class: 'ped-nikud-chip' }, `${l.letter} (×${l.count})`)))
            : h('p', { class: 'muted small' }, 'טרם זוהו אותיות חוזרות בסימוני "תנועה / אות".')),

      // Column 3: most challenging words & morphological patterns
      h('div', { class: 'ped-err-panel' },
        h('h3', {}, 'המילים והתבניות המאתגרות ביותר'),
        errorProfile.challenging_words?.length
          ? h('div', { class: 'ped-word-chips', dir: 'rtl' }, errorProfile.challenging_words.map((w) => h('span', {
            class: `ped-word-chip${w.count >= 2 ? ' repeat' : ''}`,
            title: `${w.count} שגיאות ב־${w.readings_count} בדיקות${w.text_title ? ` (${w.text_title})` : ''}`,
          },
          h('span', { class: 'ped-word-txt' }, w.word),
          h('span', { class: 'ped-word-cnt' }, `×${w.count}`))))
          : null,
        errorProfile.challenging_patterns?.length
          ? h('div', { class: 'ped-patterns-box' },
            h('div', { class: 'small muted' }, 'תבניות לשוניות חוזרות:'),
            errorProfile.challenging_patterns.map((pt) => h('div', { class: 'ped-pat-row small' },
              h('strong', {}, pt.label),
              h('span', { class: 'muted' }, ` (×${pt.count}) — ${pt.examples.slice(0, 3).join(', ')}`))))
          : null),
    ),
  );
}

// ---------- 3. Comprehension Question Bank Editor (Text Library) ----------

export function comprehensionQuestionsEditor(initial = [], { getTitle, getContent, isAuto = false } = {}) {
  const rows = (initial || []).map((q) => ({
    type: q?.type || 'literal',
    question: q?.question || '',
    answer: q?.answer || '',
  }));

  const list = h('div', { class: 'ped-q-editor-list' });
  const countBadge = h('span', { class: 'badge' });
  const statusNote = h('p', { class: 'small muted', hidden: !isAuto },
    '✨ השאלות למטה הופקו אוטומטית מהטקסט. אפשר להשתמש בהן כמו שהן, לערוך או ללחוץ שמירה כדי לקבע אותן.');

  const render = () => {
    const filled = rows.filter((r) => r.question.trim()).length;
    countBadge.textContent = `${filled} שאלות`;
    countBadge.className = `badge ${filled >= 3 ? 'ok' : ''}`;
    if (!rows.length) {
      list.replaceChildren(h('p', { class: 'muted small' }, 'לחצו "✨ יצירת שאלות אוטומטית מהטקסט" (או שמרו את הטקסט — המערכת תייצר עבורו 4 שאלות הבנה אוטומטית!).'));
      return;
    }
    list.replaceChildren(...rows.map((item, idx) => {
      const typeSel = h('select', { 'aria-label': `סוג שאלה ${idx + 1}` },
        Object.values(COMPREHENSION_QUESTION_TYPES).map((t) => h('option', { value: t.key, selected: t.key === item.type }, t.label)));
      typeSel.addEventListener('change', () => { item.type = typeSel.value; });
      const qInput = h('input', {
        type: 'text', dir: 'rtl', maxLength: 280, value: item.question,
        placeholder: `שאלה ${idx + 1} (למשל: מה קרה לדמות בתחילת הסיפור?)`,
        'aria-label': `נוסח שאלה ${idx + 1}`,
        oninput: (e) => { item.question = e.target.value; countBadge.textContent = `${rows.filter((r) => r.question.trim()).length} שאלות`; },
      });
      const ansInput = h('input', {
        type: 'text', dir: 'rtl', maxLength: 280, value: item.answer,
        placeholder: 'נקודות מפתח לתשובה (לא חובה)',
        'aria-label': `תשובה מצופה ${idx + 1}`,
        oninput: (e) => { item.answer = e.target.value; },
      });
      return h('div', { class: 'ped-q-row' },
        h('div', { class: 'row spread' },
          h('span', { class: 'small muted' }, `שאלה ${idx + 1}`),
          typeSel,
          h('button', { type: 'button', class: 'link danger small', onclick: () => { rows.splice(idx, 1); render(); } }, 'הסרה')),
        qInput,
        ansInput);
    }));
  };

  const addOne = (type = 'literal') => {
    if (rows.length >= 8) return;
    rows.push({ type, question: '', answer: '' });
    render();
  };

  const autoGenerate = () => {
    const generated = generateComprehensionQuestions(getTitle?.() || '', getContent?.() || '');
    if (!generated.length) return false;
    rows.splice(0, rows.length, ...generated.map((q) => ({ type: q.type, question: q.question, answer: q.answer || '' })));
    statusNote.hidden = false;
    render();
    return true;
  };

  render();
  const el = h('fieldset', { class: 'grid pw-std-fieldset ped-q-fieldset' },
    h('legend', {}, '❓ בנק שאלות הבנת הנקרא לטקסט (נוצר אוטומטית מהטקסט)'),
    h('div', { class: 'row spread' },
      h('span', { class: 'small muted' }, 'המערכת יוצרת אוטומטית 4 שאלות מותאמות לטקסט (גלוי, משתמע והערכה) וניתן לערוך אותן בחופשיות.'),
      countBadge),
    statusNote,
    list,
    h('div', { class: 'row' },
      h('button', {
        type: 'button',
        class: rows.length ? '' : 'primary',
        onclick: () => { autoGenerate(); },
      }, rows.length ? '✨ יצירת שאלות מחדש מהטקסט' : '✨ יצירת שאלות אוטומטית מהטקסט'),
      h('button', { type: 'button', onclick: () => addOne('literal') }, '+ הוספת שאלה ידנית')));

  el.getQuestions = () => rows
    .map((r) => ({ type: r.type, question: r.question.trim(), ...(r.answer.trim() ? { answer: r.answer.trim() } : {}) }))
    .filter((r) => r.question);
  el.autoGenerateIfEmpty = () => {
    if (!rows.some((r) => r.question.trim())) autoGenerate();
  };
  return el;
}

// ---------- 4. Comprehension Rubric Helper inside Reading Form ----------

export function comprehensionAssessmentBox(questions = [], { onApplyLevel } = {}) {
  if (!questions?.length) return null;
  const answers = questions.map(() => null);
  const suggestionEl = h('div', { class: 'ped-q-suggest' });

  const renderSuggestion = () => {
    const sug = suggestComprehensionLevel(questions, answers);
    if (!sug) {
      suggestionEl.replaceChildren(h('span', { class: 'small muted' }, 'סמנו את רמת המענה לכל שאלה כדי לקבל הצעה אחידה לדירוג ההבנה (1–6).'));
      return;
    }
    suggestionEl.replaceChildren(
      h('span', { class: 'small' },
        h('strong', {}, `הצעת דירוג הבנה: ${sug.level} / 6 (${sug.label})`),
        ` · לפי ${sug.answered}/${sug.total} שאלות (${sug.pct}%)`),
      h('button', {
        type: 'button',
        class: 'primary small',
        onclick: () => onApplyLevel?.(sug.level),
      }, `החלת דירוג ${sug.level}`));
  };

  const list = h('div', { class: 'ped-assess-q-list' }, questions.map((q, idx) => {
    const tInfo = COMPREHENSION_QUESTION_TYPES[q.type] || COMPREHENSION_QUESTION_TYPES.literal;
    const btns = [
      { key: 'full', label: '✓ ענה/תה מלא', cls: 'ok' },
      { key: 'partial', label: '◐ חלקי', cls: 'mid' },
      { key: 'miss', label: '✗ התקשה/תה', cls: 'miss' },
    ];
    const btnEls = btns.map((b) => {
      const btn = h('button', { type: 'button', class: `ped-q-ans ${b.cls}` }, b.label);
      btn.addEventListener('click', () => {
        answers[idx] = answers[idx] === b.key ? null : b.key;
        btnEls.forEach((el, bi) => el.classList.toggle('on', answers[idx] === btns[bi].key));
        renderSuggestion();
      });
      return btn;
    });
    return h('div', { class: 'ped-assess-q' },
      h('div', { class: 'row spread' },
        h('span', { class: `badge ped-q-type ${tInfo.key}` }, tInfo.label),
        h('div', { class: 'row ped-q-ans-row' }, btnEls)),
      h('div', { class: 'ped-assess-q-text', dir: 'rtl' }, `${idx + 1}. ${q.question}`),
      q.answer ? h('details', { class: 'ped-q-key small muted' },
        h('summary', {}, 'נקודות מפתח לתשובה'),
        h('p', {}, q.answer)) : null);
  }));

  renderSuggestion();
  return h('div', { class: 'ped-assess-box' },
    h('div', { class: 'field-title' }, `❓ שאלות הבנת הנקרא לטקסט (${questions.length})`),
    list,
    suggestionEl);
}

// ---------- 5. Before / After Intervention Impact Pill (Closed Attention Items) ----------

export function attentionImpactBox(impact) {
  if (!impact) return null;
  const tone = impact.trend === 'improved' ? 'ok' : impact.trend === 'needs_followup' ? 'warn' : '';
  const icon = impact.trend === 'improved' ? '📈' : impact.trend === 'needs_followup' ? '⚠️' : impact.trend === 'stable' ? '➖' : 'ℹ️';
  const chips = [];
  const { before, after, deltas } = impact;
  if (before.wcpm != null || after.wcpm != null) {
    chips.push(h('span', { class: `ped-imp-chip ${deltas.wcpm > 0 ? 'up' : deltas.wcpm < 0 ? 'down' : ''}` },
      `קצב: ${before.wcpm ?? '—'} ← ${after.wcpm ?? '—'}${deltas.wcpm != null ? ` (${signed(deltas.wcpm)})` : ''}`));
  }
  if (before.accuracy != null || after.accuracy != null) {
    chips.push(h('span', { class: `ped-imp-chip ${deltas.accuracy > 0 ? 'up' : deltas.accuracy < 0 ? 'down' : ''}` },
      `דיוק: ${before.accuracy != null ? `${before.accuracy}%` : '—'} ← ${after.accuracy != null ? `${after.accuracy}%` : '—'}${deltas.accuracy != null ? ` (${signed(deltas.accuracy, '%')})` : ''}`));
  }
  if (before.fluency != null || after.fluency != null) {
    chips.push(h('span', { class: `ped-imp-chip ${deltas.fluency > 0 ? 'up' : deltas.fluency < 0 ? 'down' : ''}` },
      `שטף: ${before.fluency ?? '—'} ← ${after.fluency ?? '—'}`));
  }
  if (before.comprehension != null || after.comprehension != null) {
    chips.push(h('span', { class: `ped-imp-chip ${deltas.comprehension > 0 ? 'up' : deltas.comprehension < 0 ? 'down' : ''}` },
      `הבנה: ${before.comprehension ?? '—'} ← ${after.comprehension ?? '—'}`));
  }
  if (before.weekly_minutes > 0 || after.weekly_minutes > 0) {
    chips.push(h('span', { class: `ped-imp-chip ${deltas.weekly_minutes >= 10 ? 'up' : deltas.weekly_minutes <= -15 ? 'down' : ''}` },
      `קריאה שבועית: ${before.weekly_minutes} ← ${after.weekly_minutes} דק׳`));
  }

  return h('div', { class: 'ped-impact-box' },
    h('div', { class: 'row spread small' },
      h('strong', {}, `${icon} מדד לפני ואחרי המעקב`),
      h('span', { class: `badge ${tone}` }, impact.label)),
    chips.length ? h('div', { class: 'ped-impact-chips small' }, chips) : null);
}

// ---------- 6. Parent-Conference Printable Report / PDF (NO internal notes!) ----------

function cleanParentPaceSvg(series, goal) {
  if (!series?.length) return h('p', { class: 'muted small' }, 'עוד לא נצברו בדיקות קצב להצגה בגרף.');
  const W = 540, H = 195, P = { t: 18, r: 18, b: 28, l: 38 };
  const vals = series.map((p) => p.wcpm);
  const max = Math.max(...vals, goal || 0) * 1.12 || 10;
  const min = Math.max(0, Math.min(...vals) * 0.8);
  const x = (i) => (series.length === 1 ? W / 2 : W - P.r - (i / (series.length - 1)) * (W - P.l - P.r));
  const y = (v) => P.t + (1 - (v - min) / Math.max(10, max - min)) * (H - P.t - P.b);
  const pts = series.map((p, i) => `${x(i)},${y(p.wcpm)}`).join(' ');
  const every = Math.ceil(series.length / 7);
  return h('div', { class: 'chart' },
    s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'גרף התקדמות בקצב הקריאה' },
      [0, 1, 2, 3, 4].map((i) => {
        const v = min + ((max - min) * i) / 4;
        return [
          s('line', { class: 'gridline', x1: P.l, x2: W - P.r, y1: y(v), y2: y(v) }),
          s('text', { x: P.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, Math.round(v)),
        ];
      }),
      goal ? [
        s('line', { class: 'goal', x1: P.l, x2: W - P.r, y1: y(goal), y2: y(goal) }),
        s('text', { class: 'goal-label', x: W - P.r, y: y(goal) - 5, 'text-anchor': 'end' }, `יעד אישי ${goal}`),
      ] : null,
      series.length > 1 ? s('polyline', { class: 'line', points: pts }) : null,
      series.map((p, i) => s('circle', { class: 'dot', cx: x(i), cy: y(p.wcpm), r: 4.5 })),
      series.map((p, i) => (i % every === 0 || i === series.length - 1)
        ? s('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }, shortDate(p.date)) : null),
    ));
}

export function openParentReportModal({ student, readings, stats, profile4d, practice, achievements, openModal, closeModal }) {
  const summary = buildParentReportSummary(student, stats, profile4d, practice);
  const todayStr = new Date().toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' });
  const bestStreak = maxStreak(readings || []);
  const stickersEarned = earnedCount(achievements || []);

  const customNoteInput = h('textarea', {
    rows: 2, maxLength: 600,
    placeholder: 'אפשר להוסיף משפט אישי חם להורים לקראת ההדפסה (יופיע בדוח המודפס בלבד, ללא הערות צוות פנימיות)…',
  });
  const customNotePrint = h('p', { class: 'report-custom-note-print', hidden: true });
  customNoteInput.addEventListener('input', () => {
    const val = customNoteInput.value.trim();
    customNotePrint.textContent = val;
    customNotePrint.hidden = !val;
  });

  const doPrint = () => {
    document.body.classList.add('printing-parent-report');
    const cleanup = () => document.body.classList.remove('printing-parent-report');
    window.addEventListener('afterprint', cleanup, { once: true });
    window.print();
    setTimeout(cleanup, 1500);
  };

  const reportSheet = h('article', { class: 'parent-report-sheet', id: 'parent-report-sheet' },
    h('header', { class: 'report-header' },
      h('img', { src: '/logo.png', alt: 'סמל בית ספר המגינים', width: 52, height: 52 }),
      h('div', { class: 'report-header-text' },
        h('div', { class: 'small muted' }, 'בית ספר המגינים · בקצב הקריאה'),
        h('h2', {}, `דוח התקדמות אישי בקריאה — ${fullName(student)}`),
        h('div', { class: 'small muted' }, [
          student.grade && `שכבה ${student.grade}`,
          student.class_name && `כיתה ${student.class_name}`,
          `תאריך הפקה: ${todayStr}`,
        ].filter(Boolean).join(' · ')))),

    h('div', { class: 'report-kpis' },
      h('div', { class: 'report-kpi' },
        h('div', { class: 'label' }, 'קצב קריאה אחרון'),
        h('div', { class: 'value' }, stats.wcpm_latest != null ? `${stats.wcpm_latest} מ״ד` : '—'),
        stats.wcpm_change > 0 && stats.wcpm_series.length > 1
          ? h('div', { class: 'sub up' }, `▲ +${stats.wcpm_change} מאז ההתחלה`)
          : stats.wcpm_goal ? h('div', { class: 'sub' }, `יעד אישי: ${stats.wcpm_goal}`) : null),
      h('div', { class: 'report-kpi' },
        h('div', { class: 'label' }, 'דקות קריאה ומפגשים'),
        h('div', { class: 'value' }, `${stats.total_minutes} דק׳`),
        h('div', { class: 'sub' }, `${stats.total_sessions} מפגשי קריאה`)),
      h('div', { class: 'report-kpi' },
        h('div', { class: 'label' }, 'שיא רצף ימי קריאה'),
        h('div', { class: 'value' }, `${bestStreak} ימים`),
        h('div', { class: 'sub' }, `השבוע: ${stats.week_minutes} דק׳`)),
      h('div', { class: 'report-kpi' },
        h('div', { class: 'label' }, 'מדבקות ואימון מילים'),
        h('div', { class: 'value' }, `${stickersEarned} מדבקות`),
        h('div', { class: 'sub' }, practice?.stats?.points ? `${practice.stats.points} נק׳ תרגול` : 'בדרך למדבקה הבאה'))),

    stats.wcpm_series?.length ? h('section', { class: 'report-block' },
      h('h3', {}, 'התקדמות בקצב הקריאה'),
      cleanParentPaceSvg(stats.wcpm_series, stats.wcpm_goal)) : null,

    h('div', { class: 'report-two-col' },
      h('section', { class: 'report-block' },
        h('h3', {}, '🌟 נקודות חוזק והתקדמות'),
        h('ul', {}, summary.strengths.map((line) => h('li', {}, line)))),
      h('section', { class: 'report-block' },
        h('h3', {}, '🌱 המלצות להמשך בבית'),
        h('ul', {}, summary.recommendations.map((line) => h('li', {}, line))))),

    h('section', { class: 'report-block report-personal-note' },
      h('h3', {}, '💌 מילה טובה מהצוות (לא חובה)'),
      h('div', { class: 'no-print' }, customNoteInput),
      customNotePrint),

    h('footer', { class: 'report-footer small muted' },
      'דוח זה מופק לאסיפת הורים ומציג התקדמות, נקודות חוזק והמלצות להמשך בלבד (ללא הערות צוות פנימיות).'),
  );

  const controls = h('div', { class: 'row spread no-print report-toolbar' },
    h('span', { class: 'small muted' }, '🔒 מוגן: הערות צוות פנימיות ומעקבים אישיים אינם נכללים בדוח.'),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'primary', onclick: doPrint }, '🖨️ הדפסה / שמירה כ־PDF'),
      h('button', { type: 'button', onclick: closeModal }, 'סגירה')));

  openModal(h('div', { class: 'grid report-modal' }, controls, reportSheet));
}

// ---------- 7. Class / Grade Mapping & Staff Meeting Export View (#/mapping) ----------

function downloadCsv(filename, headers, rows) {
  const esc = (v) => {
    const str = String(v ?? '').replace(/\r?\n/g, ' ');
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function mappingView({ api, toast, onOpenParentReport }) {
  const data = await api('GET', '/api/mapping');
  const allStudents = data.students || [];
  const allResolved = data.resolved_impacts || [];
  const he = (x, y) => (x || '').localeCompare(y || '', 'he', { numeric: true });

  const grades = [...new Set(allStudents.map((st) => extractGradeLetter(st)).filter(Boolean))]
    .sort((a, b) => GRADE_ORDER.indexOf(a) - GRADE_ORDER.indexOf(b));
  const classes = [...new Set(allStudents.map((st) => st.class_name).filter(Boolean))].sort(he);

  const gradeSel = h('select', { 'aria-label': 'סינון לפי שכבה' },
    h('option', { value: '' }, 'כל השכבות'),
    grades.map((gr) => h('option', { value: gr }, `שכבה ${gr}׳`)));
  const classSel = h('select', { 'aria-label': 'סינון לפי כיתה' },
    h('option', { value: '' }, 'כל הכיתות'),
    classes.map((c) => h('option', { value: c }, c)));
  const groupSel = h('select', { 'aria-label': 'סינון לפי קבוצת הקניה' },
    h('option', { value: '' }, 'כל קבוצות ההקניה'),
    Object.values(INSTRUCTIONAL_GROUPS).map((g) => h('option', { value: g.key }, g.label)));
  const searchInput = h('input', { type: 'search', placeholder: 'חיפוש תלמיד/ה…', 'aria-label': 'חיפוש במיפוי' });

  const kpiMount = h('div', { class: 'stats' });
  const groupsMount = h('div', { class: 'ped-groups-grid' });
  const classErrorsMount = h('div');
  const tableMount = h('div');
  const impactMount = h('div');

  const getFiltered = () => {
    const q = searchInput.value.trim().toLocaleLowerCase('he');
    return allStudents.filter((st) => {
      if (gradeSel.value && extractGradeLetter(st) !== gradeSel.value) return false;
      if (classSel.value && st.class_name !== classSel.value) return false;
      if (groupSel.value && st.instructional_group?.key !== groupSel.value) return false;
      if (q && !fullName(st).toLocaleLowerCase('he').includes(q)) return false;
      return true;
    });
  };

  const exportCsv = () => {
    const list = getFiltered();
    const headers = [
      'שם מלא', 'שכבה', 'כיתה', 'קבוצת הקניה מוצעת', 'נימוק שיבוץ',
      'קצב אחרון (מ״ד)', 'מצב מול נורמה', 'דיוק (%)', 'שטף (1-6)', 'הבנה (1-6)',
      'דקות השבוע', 'יעד שבועי', 'דפוס שגיאות בולט', 'סימני תשומת לב',
    ];
    const rows = list.map((st) => [
      fullName(st),
      st.grade || extractGradeLetter(st) || '',
      st.class_name || '',
      st.instructional_group?.label || '',
      st.instructional_group?.reason || '',
      st.profile_4d?.latest?.wcpm ?? '',
      st.profile_4d?.norm_status?.label || '',
      st.profile_4d?.latest?.accuracy ?? '',
      st.profile_4d?.latest?.fluency ?? '',
      st.profile_4d?.latest?.comprehension ?? '',
      st.stats?.week_minutes ?? 0,
      st.stats?.weekly_goal ?? '',
      st.error_summary?.top_vowels?.[0]?.label || st.error_summary?.top_words?.[0]?.word || '',
      (st.signals || []).map((sig) => sig.label).join('; '),
    ]);
    const scopeTag = classSel.value || (gradeSel.value ? `שכבה-${gradeSel.value}` : 'בית-ספר');
    downloadCsv(`מיפוי-קריאה-${scopeTag}-${data.generated_on}.csv`, headers, rows);
    toast('קובץ המיפוי הורד לאקסל (CSV) 📊');
  };

  const draw = () => {
    const list = getFiltered();
    const assessed = list.filter((st) => st.profile_4d?.latest?.wcpm != null);
    const inOrAbove = assessed.filter((st) => ['in_range', 'above'].includes(st.profile_4d?.norm_status?.status));
    const accs = list.map((st) => st.profile_4d?.latest?.accuracy).filter((v) => v != null);
    const flus = list.map((st) => st.profile_4d?.latest?.fluency).filter((v) => v != null);
    const comps = list.map((st) => st.profile_4d?.latest?.comprehension).filter((v) => v != null);
    const avg = (a) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '—');
    const avgInt = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);

    kpiMount.replaceChildren(
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'תלמידים במיפוי'), h('div', { class: 'value' }, list.length)),
      h('div', { class: 'stat' },
        h('div', { class: 'label' }, 'בטווח / מעל נורמת שכבה'),
        h('div', { class: 'value up' }, assessed.length ? `${Math.round((inOrAbove.length / assessed.length) * 100)}%` : '—'),
        h('div', { class: 'sub' }, `${inOrAbove.length} מתוך ${assessed.length} שנמדדו`)),
      h('div', { class: 'stat' },
        h('div', { class: 'label' }, 'ממוצע דיוק'),
        h('div', { class: 'value' }, avgInt(accs) != null ? `${avgInt(accs)}%` : '—'),
        h('div', { class: 'sub' }, 'יעד מומלץ: 95%+')),
      h('div', { class: 'stat' },
        h('div', { class: 'label' }, 'ממוצע שטף · הבנה'),
        h('div', { class: 'value' }, `${avg(flus)} · ${avg(comps)}`),
        h('div', { class: 'sub' }, 'מתוך 6')),
    );

    // 1. Instructional groups board
    const groupOrder = ['decoding', 'fluency', 'comprehension', 'advanced', 'needs_assessment'];
    groupsMount.replaceChildren(...groupOrder.map((gKey) => {
      const grp = INSTRUCTIONAL_GROUPS[gKey];
      const members = list.filter((st) => st.instructional_group?.key === gKey);
      if (gKey === 'needs_assessment' && !members.length) return null;
      return h('section', { class: `card ped-group-card tone-${grp.tone}` },
        h('div', { class: 'row spread' },
          h('h3', {}, grp.label),
          h('span', { class: `badge ped-group-pill tone-${grp.tone}` }, `${members.length} תלמידים`)),
        h('p', { class: 'small muted' }, grp.focus),
        members.length
          ? h('ul', { class: 'ped-group-members' }, members.map((st) => {
            const lat = st.profile_4d?.latest || {};
            return h('li', {},
              h('div', { class: 'row spread' },
                h('a', { href: `#/student/${st.id}` }, h('strong', {}, fullName(st)), st.class_name ? h('span', { class: 'muted small' }, ` · ${st.class_name}`) : null),
                h('span', { class: 'small muted' }, [
                  lat.wcpm != null && `${lat.wcpm} מ״ד`,
                  lat.accuracy != null && `${lat.accuracy}%`,
                  lat.fluency != null && `שטף ${lat.fluency}`,
                  lat.comprehension != null && `הבנה ${lat.comprehension}`,
                ].filter(Boolean).join(' · '))),
              h('div', { class: 'small muted' }, st.instructional_group?.reason || ''));
          }))
          : h('p', { class: 'small muted empty-inline' }, 'אין כרגע תלמידים בקבוצה זו בסינון הנוכחי.'));
    }).filter(Boolean));

    // 2. Aggregated error patterns in filtered scope
    const vowelTotals = new Map();
    const pairTotals = new Map();
    const wordTotals = new Map();
    for (const st of list) {
      for (const v of st.error_summary?.top_vowels || []) {
        const cur = vowelTotals.get(v.key) || { label: v.label, count: 0, students: 0 };
        cur.count += v.count; cur.students++;
        vowelTotals.set(v.key, cur);
      }
      for (const p of st.error_summary?.top_letters || []) {
        const cur = pairTotals.get(p.key) || { label: p.label, kind: p.kind, count: 0, students: 0 };
        cur.count += p.count; cur.students++;
        pairTotals.set(p.key, cur);
      }
      for (const w of st.error_summary?.top_words || []) {
        const cur = wordTotals.get(w.plain) || { word: w.word, count: 0, students: 0 };
        cur.count += w.count; cur.students++;
        wordTotals.set(w.plain, cur);
      }
    }
    const topV = [...vowelTotals.values()].sort((a, b) => b.students - a.students || b.count - a.count).slice(0, 5);
    const topP = [...pairTotals.values()].sort((a, b) => b.students - a.students || b.count - a.count).slice(0, 4);
    const topW = [...wordTotals.values()].sort((a, b) => b.students - a.students || b.count - a.count).slice(0, 8);

    classErrorsMount.replaceChildren(
      (topV.length || topP.length || topW.length)
        ? h('section', { class: 'card ped-card' },
          h('h2', {}, '🔍 מוקדי שגיאות משותפים להקניה כיתתית / קבוצתית'),
          h('div', { class: 'ped-err-grid' },
            h('div', { class: 'ped-err-panel' },
              h('h3', {}, 'תנועות וניקוד מובילים'),
              topV.length ? topV.map((v) => h('div', { class: 'row spread small ped-cls-row' },
                h('strong', {}, v.label), h('span', { class: 'badge warn' }, `${v.students} תלמידים · ×${v.count}`)))
                : h('p', { class: 'muted small' }, 'אין נתונים')),
            h('div', { class: 'ped-err-panel' },
              h('h3', {}, 'אותיות דומות חוזרות'),
              topP.length ? topP.map((p) => h('div', { class: 'row spread small ped-cls-row' },
                h('strong', {}, `${p.label} (${p.kind})`), h('span', { class: 'badge' }, `${p.students} תלמידים`)))
                : h('p', { class: 'muted small' }, 'אין נתונים')),
            h('div', { class: 'ped-err-panel' },
              h('h3', {}, 'מילים מאתגרות משותפות'),
              topW.length ? h('div', { class: 'ped-word-chips', dir: 'rtl' }, topW.map((w) => h('span', { class: 'ped-word-chip' },
                h('span', { class: 'ped-word-txt' }, w.word),
                h('span', { class: 'ped-word-cnt' }, `${w.students} תל׳`))))
                : h('p', { class: 'muted small' }, 'אין נתונים'))))
        : h('span'),
    );

    // 3. Detailed mapping table
    tableMount.replaceChildren(
      h('section', { class: 'card' },
        h('h2', {}, `טבלת מיפוי מפורטת (${list.length})`),
        list.length ? h('div', { class: 'table-wrap' }, h('table', {},
          h('thead', {}, h('tr', {},
            h('th', {}, 'תלמיד/ה'), h('th', {}, 'כיתה'), h('th', {}, 'קבוצת הקניה'),
            h('th', {}, 'קצב'), h('th', {}, 'דיוק'), h('th', { class: 'hide-sm' }, 'שטף'),
            h('th', { class: 'hide-sm' }, 'הבנה'), h('th', { class: 'hide-sm' }, 'דקות השבוע'),
            h('th', { class: 'no-print' }, 'פעולות'))),
          h('tbody', {}, list.map((st) => {
            const lat = st.profile_4d?.latest || {};
            const grp = st.instructional_group || INSTRUCTIONAL_GROUPS.needs_assessment;
            return h('tr', {},
              h('td', {}, h('a', { href: `#/student/${st.id}` }, h('strong', {}, fullName(st))),
                st.signals?.length ? h('div', { class: 'small muted' }, `${st.signals.length} סימני תשומת לב`) : null),
              h('td', {}, st.class_name || '—'),
              h('td', {}, h('span', { class: `badge ped-group-pill tone-${grp.tone}` }, grp.short)),
              h('td', {}, lat.wcpm != null ? [h('strong', {}, lat.wcpm), h('div', { class: 'small muted' }, st.profile_4d?.norm_status?.label || '')] : '—'),
              h('td', {}, lat.accuracy != null ? h('span', { class: `badge ${lat.accuracy >= 95 ? 'ok' : lat.accuracy < 90 ? 'warn' : ''}` }, `${lat.accuracy}%`) : '—'),
              h('td', { class: 'hide-sm' }, lat.fluency != null ? `${lat.fluency}/6` : '—'),
              h('td', { class: 'hide-sm' }, lat.comprehension != null ? `${lat.comprehension}/6` : '—'),
              h('td', { class: 'hide-sm' }, `${st.stats.week_minutes}${st.stats.weekly_goal ? `/${st.stats.weekly_goal}` : ''}`),
              h('td', { class: 'no-print' }, h('button', {
                type: 'button',
                class: 'link small',
                onclick: () => onOpenParentReport(st.id),
              }, '📄 דוח הורים')));
          })))) : h('p', { class: 'empty' }, 'אין תלמידים להצגה בסינון הנוכחי.')),
    );

    // 4. Resolved attention follow-ups with before/after impact
    const filteredResolved = allResolved.filter((item) => {
      if (gradeSel.value && extractGradeLetter({ grade: item.grade, class_name: item.class_name }) !== gradeSel.value) return false;
      if (classSel.value && item.class_name !== classSel.value) return false;
      return true;
    });
    const improvedCount = filteredResolved.filter((i) => i.impact?.trend === 'improved').length;
    impactMount.replaceChildren(
      h('section', { class: 'card' },
        h('div', { class: 'row spread' },
          h('div', {},
            h('h2', {}, '📈 אפקטיביות התערבויות — לפני ואחרי מעקבי "תשומת לב" שנסגרו'),
            h('p', { class: 'muted small' }, 'השוואת מדדי הקריאה לפני פתיחת המעקב לעומת המדידות שאחריו, כדי לזהות אילו דרכי התערבות הניבו שיפור.')),
          filteredResolved.length ? h('span', { class: 'badge ok' }, `${improvedCount} מתוך ${filteredResolved.length} הראו שיפור`) : null),
        filteredResolved.length
          ? h('div', { class: 'ped-impact-list' }, filteredResolved.map((item) => h('article', { class: 'ped-impact-card' },
            h('div', { class: 'row spread' },
              h('div', {},
                h('a', { href: `#/student/${item.student_id}` }, h('strong', {}, item.student_name)),
                item.class_name ? h('span', { class: 'muted small' }, ` · ${item.class_name}`) : null,
                h('span', { class: 'badge' }, ` ${ATTENTION_CATEGORIES[item.category] || item.category}`)),
              h('span', { class: 'small muted' }, `${fmtDate(item.impact?.opened_on)} → ${fmtDate(item.impact?.closed_on)}`)),
            item.action ? h('p', { class: 'small' }, h('strong', {}, 'דרך ההתערבות: '), item.action) : null,
            item.outcome ? h('p', { class: 'small muted' }, h('strong', {}, 'סיכום: '), item.outcome) : null,
            attentionImpactBox(item.impact))))
          : h('p', { class: 'muted small' }, 'עוד אין מעקבי "תשומת לב" שנסגרו בסינון הנוכחי. כאשר מעקב נסגר עם סיכום, יוצג כאן מדד לפני ואחרי אוטומטית.')),
    );
  };

  for (const el of [gradeSel, classSel, groupSel, searchInput]) el.addEventListener('input', draw);
  draw();

  return [
    h('div', { class: 'row spread dash-head' },
      h('div', {},
        h('h1', {}, '📊 מיפוי כיתתי ושכבתי'),
        h('p', { class: 'muted small' }, `מבט־על לצוות, מחנכות ורכזת שפה · עדכני ל־${fmtDate(data.generated_on)} · פנימי לצוות בלבד`)),
      h('div', { class: 'row no-print' },
        h('button', { type: 'button', onclick: exportCsv }, '📊 ייצוא לאקסל (CSV)'),
        h('button', { type: 'button', class: 'primary', onclick: () => window.print() }, '🖨️ הדפסה / PDF לישיבת צוות'))),
    h('section', { class: 'card attention-filters no-print' }, gradeSel, classSel, groupSel, searchInput),
    kpiMount,
    groupsMount,
    classErrorsMount,
    tableMount,
    impactMount,
  ];
}
