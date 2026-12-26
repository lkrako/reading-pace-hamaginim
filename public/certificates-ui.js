// Periodic achievement certificates UI:
// 1. Faithful Hamaginim A4 Landscape certificate sheet renderer (DOM + Print-to-PDF)
// 2. High-resolution Canvas PNG exporter (1684x1190, matching the exact PDF template)
// 3. Single-student Certificate Studio modal (live preview, opportunity switcher, text customization)
// 4. Bulk Certificates Center (#/certificates) for effortless 1-click class/school issuance.
// All user-supplied text is inserted via textContent (h()/s()) — never innerHTML.

import {
  DEFAULT_SIGNER_NAME,
  DEFAULT_SIGNER_TITLE,
  PERIOD_PRESETS,
  OPPORTUNITY_TYPES,
  resolvePeriod,
  defaultAwardDate,
  formatDotDate,
  evaluateStudentOpportunities,
  buildCertificateModel,
} from '/certificates.js';

const STORAGE_KEY = 'hamaginim_cert_prefs_v1';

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

const fullName = (st) => `${st.first_name} ${st.last_name}`.trim();

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { signerName: DEFAULT_SIGNER_NAME, signerTitle: DEFAULT_SIGNER_TITLE };
    const parsed = JSON.parse(raw);
    return {
      signerName: parsed?.signerName || DEFAULT_SIGNER_NAME,
      signerTitle: parsed?.signerTitle || DEFAULT_SIGNER_TITLE,
    };
  } catch {
    return { signerName: DEFAULT_SIGNER_NAME, signerTitle: DEFAULT_SIGNER_TITLE };
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      signerName: prefs.signerName || DEFAULT_SIGNER_NAME,
      signerTitle: prefs.signerTitle || DEFAULT_SIGNER_TITLE,
    }));
  } catch { /* ignore storage errors */ }
}

function openBookOrnamentSvg() {
  // Mirrors the exact delicate open-book vector ornament from the Hamaginim certificate template.
  return s('svg', { class: 'cert-book-svg', viewBox: '-26 0 52 22', 'aria-hidden': 'true' },
    s('path', {
      d: 'M 0 18 C -8 12 -15 11 -22 12 L -22 2 C -13 1 -6 4 0 7 C 6 4 13 1 22 2 L 22 12 C 15 11 8 12 0 18 Z',
      fill: 'none',
      stroke: '#ac843b',
      'stroke-width': '1.35',
      'stroke-linejoin': 'round',
    }),
    s('line', { x1: 0, y1: 7, x2: 0, y2: 18, stroke: '#ac843b', 'stroke-width': '1.1' }),
  );
}

// ---------- 1. Faithful Hamaginim A4 Landscape Certificate Sheet (DOM + Print) ----------

export function renderCertificateSheet(model, { printMode = false } = {}) {
  const statsBlock = model.stats?.length
    ? h('div', { class: 'cert-stats-row' }, model.stats.map((st) => h('div', {
      class: `cert-stat-box${st.major ? ' is-major' : ''}`,
    },
    h('div', { class: 'cert-stat-num' }, st.value),
    h('div', { class: 'cert-stat-label' }, st.label))))
    : model.emptyState
      ? h('div', { class: 'cert-empty-box' },
        h('div', { class: 'cert-empty-heading' }, model.emptyState.heading),
        h('div', { class: 'cert-empty-sub' }, model.emptyState.sub))
      : null;

  return h('article', {
    class: `cert-sheet${printMode ? ' cert-print-sheet' : ''}`,
    dir: 'rtl',
    'aria-label': `${model.title} – ${model.studentName}`,
  },
  h('div', { class: 'cert-frame-outer' },
    h('div', { class: 'cert-frame-inner' },
      h('span', { class: 'cert-corner tr', 'aria-hidden': 'true' }),
      h('span', { class: 'cert-corner tl', 'aria-hidden': 'true' }),
      h('span', { class: 'cert-corner br', 'aria-hidden': 'true' }),
      h('span', { class: 'cert-corner bl', 'aria-hidden': 'true' }),

      h('div', { class: 'cert-content' },
        h('header', { class: 'cert-head' },
          h('img', { class: 'cert-logo', src: '/logo.png', alt: 'סמל בית ספר המגינים' }),
          h('div', { class: 'cert-school' }, model.schoolLine),
          h('div', { class: 'cert-divider', 'aria-hidden': 'true' },
            h('span', { class: 'cert-rule' }),
            openBookOrnamentSvg(),
            h('span', { class: 'cert-rule' }))),

        h('div', { class: 'cert-title-block' },
          h('h2', { class: 'cert-title' }, model.title),
          model.subtitle ? h('div', { class: 'cert-subtitle' }, model.subtitle) : null,
          h('div', { class: 'cert-prefix' }, model.recipientPrefix),
          h('div', { class: 'cert-recipient' }, model.studentName)),

        statsBlock,

        h('div', { class: 'cert-praise-block' },
          model.praise1 ? h('div', { class: 'cert-praise-main' }, model.praise1) : null,
          model.praise2 ? h('div', { class: 'cert-praise-sub' }, model.praise2) : null,
          model.encouragement ? h('div', { class: 'cert-encouragement' }, model.encouragement) : null,
          model.quote ? h('div', { class: 'cert-quote' }, model.quote) : null),

        h('footer', { class: 'cert-footer' },
          h('div', { class: 'cert-footer-cols' },
            h('div', { class: 'cert-date-col' },
              h('div', { class: 'cert-date-val' }, model.awardDateLine),
              h('div', { class: 'cert-date-cap' }, model.awardDateCaption)),
            h('div', { class: 'cert-sign-col' },
              h('div', { class: 'cert-sign-line', 'aria-hidden': 'true' }),
              h('div', { class: 'cert-sign-name' }, model.signerName),
              h('div', { class: 'cert-sign-role' }, model.signerTitle))),
          model.footnote ? h('div', { class: 'cert-footnote' }, model.footnote) : null)))));
}

// ---------- 2. Print-to-PDF (1 or N A4 Landscape pages via dedicated print root) ----------

function ensurePrintRoot() {
  let root = document.getElementById('cert-print-root');
  if (!root) {
    root = h('div', { id: 'cert-print-root', class: 'cert-print-root', 'aria-hidden': 'true' });
    document.body.append(root);
  }
  return root;
}

export function printCertificates(models) {
  if (!models?.length) return;
  const root = ensurePrintRoot();
  root.replaceChildren(...models.map((m) => renderCertificateSheet(m, { printMode: true })));
  document.body.classList.add('printing-certificates');
  const cleanup = () => {
    document.body.classList.remove('printing-certificates');
    root.replaceChildren();
  };
  window.addEventListener('afterprint', cleanup, { once: true });
  requestAnimationFrame(() => {
    window.print();
    setTimeout(cleanup, 2500);
  });
}

// ---------- 3. High-Resolution Canvas PNG Exporter (exact Hamaginim layout, 1684x1190) ----------

let cachedLogoPromise = null;
function loadSchoolLogo() {
  if (!cachedLogoPromise) {
    cachedLogoPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = '/logo.png';
    });
  }
  return cachedLogoPromise;
}

function drawRoundedRect(ctx, x, y, w, height, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + height, r);
  ctx.arcTo(x + w, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawFittedText(ctx, text, x, y, { maxWidth, size, weight = '400', family = 'Heebo', color = '#153d57' }) {
  if (!text) return;
  let px = size;
  const fontStack = family === 'serif'
    ? '"Frank Ruhl Libre", Georgia, serif'
    : '"Heebo", Arial, sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  while (px >= 14) {
    ctx.font = `${weight} ${px}px ${fontStack}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    px -= 2;
  }
  ctx.fillText(text, x, y);
}

export async function renderCertificateCanvas(model) {
  if (document.fonts?.ready) {
    try { await document.fonts.ready; } catch { /* ignore */ }
  }
  const logo = await loadSchoolLogo();

  // Exact 2x scale of A4 landscape (841.89 x 595.28 pt)
  const S = 2;
  const Wpt = 841.89;
  const Hpt = 595.28;
  const W = Math.round(Wpt * S);
  const H = Math.round(Hpt * S);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.direction = 'rtl';

  const NAVY = '#153d57';
  const GOLD = '#ac843b';
  const MUTED = '#526672';
  const LIGHT = '#f1f5f5';
  const py = (pdfY) => (Hpt - pdfY) * S; // Convert PDF bottom-up Y to canvas top-down Y
  const cx = W / 2;

  // Ivory paper background
  ctx.fillStyle = '#fffefa';
  ctx.fillRect(0, 0, W, H);

  // Outer Navy frame (22pt inset)
  ctx.strokeStyle = NAVY;
  ctx.lineWidth = 2 * S;
  ctx.strokeRect(22 * S, 22 * S, (Wpt - 44) * S, (Hpt - 44) * S);

  // Inner Gold frame (29pt inset)
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 0.7 * S;
  ctx.strokeRect(29 * S, 29 * S, (Wpt - 58) * S, (Hpt - 58) * S);

  // 4 restrained Gold corner ornaments (37pt inset, 34pt arms)
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1.6 * S;
  for (const [xPt, sgn] of [[37, 1], [Wpt - 37, -1]]) {
    for (const [yPt, d] of [[37, 1], [Hpt - 37, -1]]) {
      ctx.beginPath();
      ctx.moveTo(xPt * S, py(yPt));
      ctx.lineTo((xPt + 34 * sgn) * S, py(yPt));
      ctx.moveTo(xPt * S, py(yPt));
      ctx.lineTo(xPt * S, py(yPt + 34 * d));
      ctx.stroke();
    }
  }

  // School logo centered at top
  if (logo) {
    const logoSize = 58 * S;
    const ratio = logo.width && logo.height ? logo.width / logo.height : 1;
    const dw = ratio >= 1 ? logoSize : logoSize * ratio;
    const dh = ratio >= 1 ? logoSize / ratio : logoSize;
    ctx.drawImage(logo, cx - dw / 2, py(566) + (logoSize - dh) / 2, dw, dh);
  }

  // School name
  drawFittedText(ctx, model.schoolLine, cx, py(489), { maxWidth: 680 * S, size: 14 * S, weight: '700', color: NAVY });

  // Gold flanking rules + open-book line ornament
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 0.8 * S;
  ctx.beginPath();
  ctx.moveTo(190 * S, py(476)); ctx.lineTo(338 * S, py(476));
  ctx.moveTo((Wpt - 338) * S, py(476)); ctx.lineTo((Wpt - 190) * S, py(476));
  ctx.stroke();

  ctx.lineWidth = 1.1 * S;
  ctx.beginPath();
  ctx.moveTo(cx, py(471));
  ctx.bezierCurveTo(cx - 8 * S, py(477), cx - 15 * S, py(478), cx - 22 * S, py(477));
  ctx.lineTo(cx - 22 * S, py(487));
  ctx.bezierCurveTo(cx - 13 * S, py(488), cx - 6 * S, py(485), cx, py(482));
  ctx.bezierCurveTo(cx + 6 * S, py(485), cx + 13 * S, py(488), cx + 22 * S, py(487));
  ctx.lineTo(cx + 22 * S, py(477));
  ctx.bezierCurveTo(cx + 15 * S, py(478), cx + 8 * S, py(477), cx, py(471));
  ctx.stroke();

  // Main title, subtitle, recipient
  drawFittedText(ctx, model.title, cx, py(430), { maxWidth: 700 * S, size: 37 * S, weight: '700', family: 'serif', color: NAVY });
  drawFittedText(ctx, model.subtitle, cx, py(399), { maxWidth: 710 * S, size: 18.5 * S, weight: '400', color: NAVY });
  drawFittedText(ctx, model.recipientPrefix, cx, py(371), { maxWidth: 600 * S, size: 13 * S, weight: '400', color: MUTED });
  drawFittedText(ctx, model.studentName, cx, py(334), { maxWidth: 700 * S, size: 31 * S, weight: '700', color: NAVY });

  // 3 stat boxes (RTL order: index 0 on right, index 1 center major, index 2 on left)
  if (model.stats?.length) {
    const centersPt = [Wpt / 2 + 212, Wpt / 2, Wpt / 2 - 212];
    const boxW = 194 * S;
    const boxH = 81 * S;
    const boxTop = py(239 + 81);
    model.stats.slice(0, 3).forEach((st, idx) => {
      const bx = centersPt[idx] * S - boxW / 2;
      ctx.fillStyle = st.major ? NAVY : LIGHT;
      drawRoundedRect(ctx, bx, boxTop, boxW, boxH, 8 * S);
      ctx.fill();
      drawFittedText(ctx, String(st.value), centersPt[idx] * S, py(239 + 35), {
        maxWidth: boxW - 20, size: 33 * S, weight: '700', color: st.major ? '#ffffff' : NAVY,
      });
      drawFittedText(ctx, st.label, centersPt[idx] * S, py(239 + 14), {
        maxWidth: boxW - 20, size: 12.5 * S, weight: '400', color: st.major ? '#ffffff' : MUTED,
      });
    });
  } else if (model.emptyState) {
    const bx = 139 * S;
    const bw = (Wpt - 278) * S;
    ctx.fillStyle = LIGHT;
    drawRoundedRect(ctx, bx, py(239 + 81), bw, 81 * S, 8 * S);
    ctx.fill();
    drawFittedText(ctx, model.emptyState.heading, cx, py(284), { maxWidth: bw - 30, size: 18.5 * S, weight: '700', color: NAVY });
    drawFittedText(ctx, model.emptyState.sub, cx, py(259), { maxWidth: bw - 30, size: 13 * S, weight: '400', color: MUTED });
  }

  // Praise & Gold Quote
  drawFittedText(ctx, model.praise1, cx, py(212), { maxWidth: 720 * S, size: 15.5 * S, weight: '700', color: NAVY });
  drawFittedText(ctx, model.praise2, cx, py(186), { maxWidth: 720 * S, size: 14.5 * S, weight: '400', color: NAVY });
  if (model.encouragement) {
    drawFittedText(ctx, model.encouragement, cx, py(164), { maxWidth: 700 * S, size: 13.5 * S, weight: '700', color: NAVY });
  }
  drawFittedText(ctx, model.quote, cx, py(model.encouragement ? 138 : 150), {
    maxWidth: 700 * S, size: 18 * S, weight: '700', family: 'serif', color: GOLD,
  });

  // Footer: Signature on left, Date on right
  ctx.strokeStyle = NAVY;
  ctx.lineWidth = 0.7 * S;
  ctx.beginPath();
  ctx.moveTo(140 * S, py(111));
  ctx.lineTo(325 * S, py(111));
  ctx.stroke();

  drawFittedText(ctx, model.signerName, 232.5 * S, py(87), { maxWidth: 230 * S, size: 18 * S, weight: '700', family: 'serif', color: NAVY });
  drawFittedText(ctx, model.signerTitle, 232.5 * S, py(68), { maxWidth: 230 * S, size: 12 * S, weight: '400', color: NAVY });

  drawFittedText(ctx, model.awardDateLine, (Wpt - 226) * S, py(88), { maxWidth: 240 * S, size: 14.5 * S, weight: '700', color: NAVY });
  drawFittedText(ctx, model.awardDateCaption, (Wpt - 226) * S, py(68), { maxWidth: 240 * S, size: 11 * S, weight: '400', color: MUTED });

  // Micro-footnote
  drawFittedText(ctx, model.footnote, cx, py(41), { maxWidth: 750 * S, size: 8.5 * S, weight: '400', color: MUTED });

  return canvas;
}

export async function downloadCertificatePng(model) {
  const canvas = await renderCertificateCanvas(model);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('לא ניתן לייצא תמונה כרגע');
  const safeName = model.studentName.replace(/[\\/:*?"<>|]+/g, '').trim() || 'תלמיד';
  const safeType = (OPPORTUNITY_TYPES[model.opportunityKey]?.short || 'תעודה').replace(/[\\/:*?"<>|]+/g, '').trim();
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `תעודה - ${safeName} - ${safeType} - ${formatDotDate(model.awardDate)}.png` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function buildParentWhatsAppText(student, model) {
  return [
    `שלום רב! 🌟`,
    `שמחים מאוד לשתף בתעודת הוקרה שהופקה עבור ${student.first_name} בתכנית ״בקצב הקריאה״ — ${model.opportunityLabel}.`,
    model.praise1,
    model.praise2,
    `כל הכבוד ויישר כוח! 📚✨`,
  ].filter(Boolean).join('\n');
}

function recordPayloadFromModel(model) {
  return {
    student_id: model.studentId,
    opportunity_key: model.opportunityKey,
    title: model.title,
    subtitle: model.subtitle,
    period_from: model.periodFrom,
    period_to: model.periodTo,
    award_date: model.awardDate,
    summary: model.summary,
  };
}

// ---------- 4. Single-Student Certificate Studio Modal ----------

export function openStudentCertificateModal({
  student,
  readings = [],
  stats = {},
  practiceSessions = [],
  practiceWordsSummary = {},
  issuedCertificates = [],
  initialPeriodKey = 'this_week',
  initialCustomRange = {},
  initialOpportunityKey = null,
  initialOverrides = {},
  todayIso,
  api,
  openModal,
  closeModal,
  toast,
  onIssued,
  onApplyToBatch,
}) {
  const prefs = loadPrefs();
  let periodKey = initialPeriodKey;
  let customFrom = initialCustomRange.from || '';
  let customTo = initialCustomRange.to || '';
  let selectedKey = initialOpportunityKey;
  let recordOnExport = true;
  let history = [...(issuedCertificates || [])];

  const overrides = {
    awardDate: initialOverrides.awardDate || defaultAwardDate(todayIso),
    signerName: initialOverrides.signerName || prefs.signerName,
    signerTitle: initialOverrides.signerTitle || prefs.signerTitle,
    title: initialOverrides.title,
    subtitle: initialOverrides.subtitle,
    praise1: initialOverrides.praise1,
    praise2: initialOverrides.praise2,
    encouragement: initialOverrides.encouragement,
    quote: initialOverrides.quote,
  };

  const periodBar = h('div', { class: 'cert-period-bar' });
  const customDatesWrap = h('div', { class: 'row cert-custom-dates', hidden: true });
  const oppsWrap = h('div', { class: 'cert-opps-grid' });
  const previewWrap = h('div', { class: 'cert-preview-stage' });
  const editWrap = h('div', { class: 'cert-edit-fields' });
  const historyWrap = h('div', { class: 'cert-history-mini' });

  let currentEval = null;
  let currentOpp = null;
  let currentPeriod = null;
  let currentModel = null;

  const rebuildModel = () => {
    currentModel = buildCertificateModel({
      student,
      opportunity: currentOpp,
      period: currentPeriod,
      todayIso,
      overrides,
    });
    previewWrap.replaceChildren(renderCertificateSheet(currentModel));
  };

  const resetTextOverrides = () => {
    delete overrides.title;
    delete overrides.subtitle;
    delete overrides.praise1;
    delete overrides.praise2;
    delete overrides.encouragement;
    delete overrides.quote;
  };

  const renderEditFields = () => {
    const field = (label, key, { type = 'text', maxLength = 200, placeholder = '', wide = false, persistPref = false } = {}) => {
      const curVal = overrides[key] ?? currentModel[key] ?? '';
      const input = h('input', {
        type,
        value: curVal,
        maxLength,
        placeholder,
        oninput: (e) => {
          overrides[key] = e.target.value;
          if (persistPref) savePrefs({ signerName: overrides.signerName, signerTitle: overrides.signerTitle });
          rebuildModel();
        },
      });
      return h('label', { class: wide ? 'wide' : '' }, label, input);
    };

    editWrap.replaceChildren(
      h('div', { class: 'form-grid' },
        field('כותרת התעודה', 'title', { maxLength: 100 }),
        field('תאריך הענקת התעודה', 'awardDate', { type: 'date' }),
        field('כותרת משנה', 'subtitle', { maxLength: 200, wide: true }),
        field('משפט הוקרה ראשי', 'praise1', { maxLength: 200, wide: true }),
        field('משפט פירוט / הישג', 'praise2', { maxLength: 220, wide: true }),
        field('שורת עידוד נוספת (לא חובה)', 'encouragement', { maxLength: 180, wide: true }),
        field('ציטוט השראה בזהב', 'quote', { maxLength: 160, wide: true }),
        field('שם החותם/ת', 'signerName', { maxLength: 80, persistPref: true }),
        field('תפקיד החותם/ת', 'signerTitle', { maxLength: 80, persistPref: true }),
      ),
      h('div', { class: 'row' },
        h('button', {
          type: 'button',
          class: 'link small',
          onclick: () => {
            resetTextOverrides();
            rebuildModel();
            renderEditFields();
          },
        }, '↺ איפוס מלל לברירת המחדל')),
    );
  };

  const renderHistory = () => {
    if (!history.length) {
      historyWrap.replaceChildren(h('p', { class: 'small muted' }, 'עוד לא נרשמו תעודות שהונפקו עבור תלמיד/ה זה/זו.'));
      return;
    }
    historyWrap.replaceChildren(
      h('div', { class: 'cert-hist-list' }, history.slice(0, 8).map((item) => {
        const meta = OPPORTUNITY_TYPES[item.opportunity_key] || { icon: '🏆', label: item.opportunity_key };
        return h('div', { class: 'cert-hist-row row spread small' },
          h('div', {},
            h('strong', {}, `${meta.icon} ${meta.label}`),
            item.summary ? h('span', { class: 'muted' }, ` · ${item.summary}`) : null,
            h('span', { class: 'muted' }, ` · ${formatDotDate(item.award_date)}`)),
          h('button', {
            type: 'button',
            class: 'link danger small',
            onclick: async () => {
              try {
                await api('DELETE', `/api/certificates/issued/${item.id}`);
                history = history.filter((x) => x.id !== item.id);
                renderHistory();
                toast('הרשומה הוסרה מהיסטוריית התעודות');
                onIssued?.(history);
              } catch (e) { toast(e.message); }
            },
          }, 'הסרה'));
      })),
    );
  };

  const recompute = () => {
    currentPeriod = resolvePeriod(periodKey, todayIso, { from: customFrom, to: customTo });
    currentEval = evaluateStudentOpportunities({
      student,
      readings,
      stats,
      practiceSessions,
      practiceWordsSummary,
      issuedCertificates: history,
      period: currentPeriod,
      todayIso,
    });
    currentOpp = currentEval.opportunities.find((o) => o.key === selectedKey) || currentEval.recommended;
    selectedKey = currentOpp.key;

    periodBar.replaceChildren(...PERIOD_PRESETS.map((p) => h('button', {
      type: 'button',
      class: `cert-pill${p.key === periodKey ? ' on' : ''}`,
      onclick: () => {
        periodKey = p.key;
        resetTextOverrides();
        recompute();
      },
    }, p.label)));

    customDatesWrap.hidden = periodKey !== 'custom';
    if (periodKey === 'custom' && !customDatesWrap.childNodes.length) {
      const fIn = h('input', {
        type: 'date', value: customFrom || currentPeriod.from || todayIso, 'aria-label': 'מתאריך',
        onchange: (e) => { customFrom = e.target.value; resetTextOverrides(); recompute(); },
      });
      const tIn = h('input', {
        type: 'date', value: customTo || currentPeriod.to || todayIso, 'aria-label': 'עד תאריך',
        onchange: (e) => { customTo = e.target.value; resetTextOverrides(); recompute(); },
      });
      customDatesWrap.replaceChildren(h('label', { class: 'small' }, 'מ־', fIn), h('label', { class: 'small' }, 'עד', tIn));
    }

    oppsWrap.replaceChildren(...currentEval.opportunities.map((opp, idx) => {
      const isSelected = opp.key === currentOpp.key;
      return h('button', {
        type: 'button',
        class: `cert-opp-card${isSelected ? ' on' : ''}`,
        onclick: () => {
          selectedKey = opp.key;
          resetTextOverrides();
          currentOpp = opp;
          recompute();
        },
      },
      h('div', { class: 'row spread' },
        h('span', { class: 'cert-opp-title' }, `${opp.icon} ${opp.label}`),
        idx === 0 ? h('span', { class: 'badge ok' }, 'מומלץ') : null),
      h('div', { class: 'cert-opp-chip small muted' }, opp.reasonChip),
      opp.recentlyIssued ? h('div', { class: 'cert-opp-recent small' }, 'הונפקה לאחרונה') : null);
    }));

    rebuildModel();
    renderEditFields();
    renderHistory();
  };

  const persistIssuance = async () => {
    try {
      const res = await api('POST', '/api/certificates/issued', { items: [recordPayloadFromModel(currentModel)] });
      if (res?.items?.length) {
        history = [...res.items, ...history];
        renderHistory();
        onIssued?.(history);
      }
      return true;
    } catch (e) {
      toast(e.message || 'שגיאה ברישום התעודה');
      return false;
    }
  };

  recompute();

  const recordToggle = h('label', { class: 'row small muted' },
    h('input', {
      type: 'checkbox',
      checked: recordOnExport,
      onchange: (e) => { recordOnExport = e.target.checked; },
    }),
    'לרשום אוטומטית בהיסטוריית התעודות בעת הדפסה או הורדה');

  openModal(h('div', { class: 'grid cert-studio-modal' },
    h('div', { class: 'row spread' },
      h('div', {},
        h('h2', {}, `🏆 הנפקת תעודה — ${fullName(student)}`),
        h('p', { class: 'small muted' }, [
          student.class_name && `כיתה ${student.class_name}`,
          `${currentEval.opportunities.length} הזדמנויות להוקרה זוהו לתקופה זו`,
        ].filter(Boolean).join(' · '))),
      h('button', { type: 'button', onclick: closeModal }, 'סגירה')),

    h('div', { class: 'cert-section-block' },
      h('div', { class: 'cert-block-label small muted' }, '1. תקופת ההערכה'),
      periodBar,
      customDatesWrap),

    h('div', { class: 'cert-section-block' },
      h('div', { class: 'cert-block-label small muted' }, '2. בחירת ההזדמנות / ההישג לתעודה (לחיצה אחת להחלפה)'),
      oppsWrap),

    h('div', { class: 'cert-section-block' },
      h('div', { class: 'cert-block-label small muted' }, '3. תצוגה מקדימה בתבנית בית ספר המגינים (A4 לרוחב)'),
      previewWrap),

    h('details', { class: 'cert-edit-details' },
      h('summary', {}, '✏️ התאמה אישית של המלל, התאריך או החתימה (אופציונלי)'),
      editWrap),

    h('div', { class: 'cert-actions-bar' },
      recordToggle,
      h('div', { class: 'row cert-action-btns' },
        h('button', {
          type: 'button',
          class: 'primary',
          onclick: async () => {
            if (recordOnExport) await persistIssuance();
            printCertificates([currentModel]);
          },
        }, '🖨️ הדפסה / שמירה כ־PDF'),
        h('button', {
          type: 'button',
          onclick: async () => {
            try {
              await downloadCertificatePng(currentModel);
              if (recordOnExport) await persistIssuance();
              toast('תמונת התעודה (PNG) הורדה — מוכנה לשליחה בוואטסאפ 🖼️');
            } catch (e) { toast(e.message); }
          },
        }, '🖼️ הורדת תמונה (PNG)'),
        h('button', {
          type: 'button',
          onclick: async () => {
            try {
              await navigator.clipboard.writeText(buildParentWhatsAppText(student, currentModel));
              toast('נוסח הברכה להורים הועתק ללוח 💬');
            } catch { toast('לא ניתן להעתיק אוטומטית בדפדפן זה'); }
          },
        }, '💬 העתקת ברכה להורים'),
        onApplyToBatch ? h('button', {
          type: 'button',
          onclick: () => {
            onApplyToBatch({ opportunityKey: currentOpp.key, overrides: { ...overrides } });
            closeModal();
            toast(`הבחירה עבור ${student.first_name} עודכנה להנפקה המרוכזת ✓`);
          },
        }, '✓ שמירה להנפקה המרוכזת') : null,
      )),

    h('details', { class: 'cert-history-details' },
      h('summary', {}, `📜 תעודות קודמות של ${student.first_name} (${history.length})`),
      historyWrap),
  ));
}

// ---------- 5. Student Card Collapsible Dock Panel ----------

export function studentCertificatesDockPanel({
  student, readings, stats, practice, certData, todayIso, onOpenStudio,
}) {
  const period = resolvePeriod('this_week', todayIso);
  const evalWeek = evaluateStudentOpportunities({
    student,
    readings,
    stats,
    practiceSessions: certData?.practice_sessions || [],
    practiceWordsSummary: {
      active_count: practice?.stats?.active_count || 0,
      mastered_count: practice?.stats?.mastered_count || 0,
    },
    issuedCertificates: certData?.items || [],
    period,
    todayIso,
  });
  const history = certData?.items || [];

  return h('section', { class: 'card cert-dock-card' },
    h('div', { class: 'row spread' },
      h('div', {},
        h('h2', {}, '🏆 תעודות הוקרה תקופתיות'),
        h('p', { class: 'small muted' }, 'הצעות מותאמות להנפקת תעודה לפי ההצלחות האמיתיות של התלמיד/ה בתבנית המגינים.')),
      h('button', {
        type: 'button',
        class: 'primary',
        onclick: () => onOpenStudio(evalWeek.recommended.key),
      }, '🏆 פתיחת סטודיו התעודות')),

    h('div', { class: 'cert-opps-grid' }, evalWeek.opportunities.map((opp, idx) => h('button', {
      type: 'button',
      class: `cert-opp-card${idx === 0 ? ' on' : ''}`,
      onclick: () => onOpenStudio(opp.key),
    },
    h('div', { class: 'row spread' },
      h('span', { class: 'cert-opp-title' }, `${opp.icon} ${opp.label}`),
      idx === 0 ? h('span', { class: 'badge ok' }, 'מומלץ השבוע') : null),
    h('div', { class: 'cert-opp-chip small muted' }, opp.reasonChip)))),

    history.length ? h('div', { class: 'cert-dock-hist' },
      h('div', { class: 'small muted' }, `הונפקו בעבר (${history.length}):`),
      h('div', { class: 'row cert-dock-hist-chips' }, history.slice(0, 6).map((c) => {
        const meta = OPPORTUNITY_TYPES[c.opportunity_key] || { icon: '🏆', short: c.opportunity_key };
        return h('span', { class: 'badge' }, `${meta.icon} ${meta.short} · ${formatDotDate(c.award_date)}`);
      }))) : null);
}

// ---------- 6. Bulk Certificates Center View (#/certificates) ----------

export async function certificatesView({ api, openModal, closeModal, toast }) {
  const data = await api('GET', '/api/certificates/data');
  const todayIso = data.today;
  const students = data.students || [];
  let recentIssued = data.recent_issued || [];
  const he = (x, y) => (x || '').localeCompare(y || '', 'he', { numeric: true });
  students.sort((a, b) => (!a.class_name - !b.class_name) || he(a.class_name, b.class_name)
    || he(a.first_name, b.first_name) || he(a.last_name, b.last_name));

  const prefs = loadPrefs();
  let periodKey = 'this_week';
  let customFrom = '';
  let customTo = '';
  let awardDate = defaultAwardDate(todayIso);
  let signerName = prefs.signerName;
  let signerTitle = prefs.signerTitle;
  let globalSubtitle = '';
  let recordOnPrint = true;

  let filterClass = '';
  let filterOppType = '';
  let filterMode = 'eligible'; // 'eligible' | 'fresh' | 'all' | 'selected'
  let searchQuery = '';

  const selectedIds = new Set();
  const chosenOppByStudent = new Map();
  const customOverridesByStudent = new Map();

  const evaluations = new Map();
  let currentPeriod = resolvePeriod(periodKey, todayIso);

  const recomputeAll = ({ autoSelect = false } = {}) => {
    currentPeriod = resolvePeriod(periodKey, todayIso, { from: customFrom, to: customTo });
    evaluations.clear();
    if (autoSelect) selectedIds.clear();
    for (const st of students) {
      const ev = evaluateStudentOpportunities({
        student: st,
        readings: st.readings || [],
        stats: st.stats || {},
        practiceSessions: st.practice_sessions || [],
        practiceWordsSummary: st.practice_words_summary || {},
        issuedCertificates: st.issued_certificates || [],
        period: currentPeriod,
        todayIso,
      });
      evaluations.set(st.id, ev);
      const prevKey = chosenOppByStudent.get(st.id);
      if (!prevKey || !ev.opportunities.some((o) => o.key === prevKey)) {
        chosenOppByStudent.set(st.id, ev.recommended.key);
      }
      if (autoSelect && ev.eligibleRecommended) {
        selectedIds.add(st.id);
      }
    }
  };

  const modelForStudent = (st) => {
    const ev = evaluations.get(st.id);
    const chosenKey = chosenOppByStudent.get(st.id) || ev.recommended.key;
    const opp = ev.opportunities.find((o) => o.key === chosenKey) || ev.recommended;
    const perStudent = customOverridesByStudent.get(st.id) || {};
    return buildCertificateModel({
      student: st,
      opportunity: opp,
      period: currentPeriod,
      todayIso,
      overrides: {
        awardDate,
        signerName,
        signerTitle,
        ...(globalSubtitle.trim() ? { subtitle: globalSubtitle.trim() } : {}),
        ...perStudent,
      },
    });
  };

  recomputeAll({ autoSelect: true });

  const classes = [...new Set(students.map((st) => st.class_name).filter(Boolean))].sort(he);

  const kpiMount = h('div', { class: 'stats' });
  const periodBar = h('div', { class: 'cert-period-bar' });
  const customRangeRow = h('div', { class: 'row cert-custom-dates', hidden: true });
  const modeBar = h('div', { class: 'row cert-mode-bar' });
  const listMount = h('div', { class: 'cert-student-list' });
  const stickyBar = h('div', { class: 'cert-sticky-bar' });
  const historyMount = h('div');

  const classSel = h('select', { 'aria-label': 'סינון לפי כיתה' },
    h('option', { value: '' }, 'כל הכיתות'),
    classes.map((c) => h('option', { value: c }, c)));
  classSel.addEventListener('change', () => { filterClass = classSel.value; draw(); });

  const oppSel = h('select', { 'aria-label': 'סינון לפי סוג הזדמנות' },
    h('option', { value: '' }, 'כל סוגי ההצלחות'),
    Object.values(OPPORTUNITY_TYPES).map((t) => h('option', { value: t.key }, `${t.icon} ${t.label}`)));
  oppSel.addEventListener('change', () => { filterOppType = oppSel.value; draw(); });

  const searchInput = h('input', { type: 'search', placeholder: 'חיפוש תלמיד/ה…', 'aria-label': 'חיפוש תלמיד' });
  searchInput.addEventListener('input', () => { searchQuery = searchInput.value.trim().toLocaleLowerCase('he'); draw(); });

  const awardDateInput = h('input', {
    type: 'date', value: awardDate, 'aria-label': 'תאריך הענקת התעודה',
    onchange: (e) => { if (e.target.value) awardDate = e.target.value; },
  });
  const signerNameInput = h('input', {
    type: 'text', value: signerName, maxLength: 80, placeholder: DEFAULT_SIGNER_NAME, 'aria-label': 'שם החותם',
    oninput: (e) => { signerName = e.target.value || DEFAULT_SIGNER_NAME; savePrefs({ signerName, signerTitle }); },
  });
  const signerTitleInput = h('input', {
    type: 'text', value: signerTitle, maxLength: 80, placeholder: DEFAULT_SIGNER_TITLE, 'aria-label': 'תפקיד החותם',
    oninput: (e) => { signerTitle = e.target.value || DEFAULT_SIGNER_TITLE; savePrefs({ signerName, signerTitle }); },
  });
  const globalSubInput = h('input', {
    type: 'text', value: globalSubtitle, maxLength: 200,
    placeholder: 'אופציונלי: כותרת משנה אחידה לכל התעודות (למשל: לסיום השבוע השלישי בתכנית ״בקצב הקריאה״)',
    'aria-label': 'כותרת משנה אחידה',
    oninput: (e) => { globalSubtitle = e.target.value; },
  });

  const getFilteredStudents = () => students.filter((st) => {
    const ev = evaluations.get(st.id);
    if (filterClass && st.class_name !== filterClass) return false;
    if (searchQuery && !fullName(st).toLocaleLowerCase('he').includes(searchQuery)) return false;
    if (filterOppType && !ev.opportunities.some((o) => o.key === filterOppType)) return false;
    if (filterMode === 'eligible' && !ev.hasRealActivity) return false;
    if (filterMode === 'fresh') {
      const last = ev.lastIssued;
      if (!ev.hasRealActivity) return false;
      if (last && last.award_date >= (currentPeriod.from || todayIso)) return false;
    }
    if (filterMode === 'selected' && !selectedIds.has(st.id)) return false;
    return true;
  });

  const recordBatchIssuance = async (models) => {
    if (!models.length) return;
    try {
      const res = await api('POST', '/api/certificates/issued', {
        items: models.map(recordPayloadFromModel),
      });
      const saved = res?.items || [];
      for (const row of saved) {
        const st = students.find((x) => x.id === row.student_id);
        if (st) st.issued_certificates = [row, ...(st.issued_certificates || [])];
      }
      recentIssued = [...saved, ...recentIssued].slice(0, 40);
      recomputeAll({ autoSelect: false });
      draw();
    } catch (e) {
      toast(e.message || 'שגיאה ברישום היסטוריית התעודות');
    }
  };

  const openBatchPreview = (models) => {
    openModal(h('div', { class: 'grid cert-batch-preview-modal' },
      h('div', { class: 'row spread' },
        h('div', {},
          h('h2', {}, `👁️ תצוגה מקדימה מרוכזת (${models.length} תעודות)`),
          h('p', { class: 'small muted' }, 'כל תעודה תודפס בעמוד A4 לרוחב נפרד.')),
        h('div', { class: 'row' },
          h('button', {
            type: 'button',
            class: 'primary',
            onclick: async () => {
              if (recordOnPrint) await recordBatchIssuance(models);
              closeModal();
              printCertificates(models);
            },
          }, `🖨️ הדפסה / שמירה כ־PDF (${models.length})`),
          h('button', { type: 'button', onclick: closeModal }, 'סגירה'))),
      h('div', { class: 'cert-batch-stack' }, models.map((m, idx) => h('div', { class: 'cert-batch-item' },
        h('div', { class: 'small muted cert-batch-idx' }, `עמוד ${idx + 1} מתוך ${models.length} · ${m.studentName}${m.className ? ` (${m.className})` : ''} · ${m.opportunityLabel}`),
        renderCertificateSheet(m))))));
  };

  const openSingleStudio = (st) => {
    openStudentCertificateModal({
      student: st,
      readings: st.readings || [],
      stats: st.stats || {},
      practiceSessions: st.practice_sessions || [],
      practiceWordsSummary: st.practice_words_summary || {},
      issuedCertificates: st.issued_certificates || [],
      initialPeriodKey: periodKey,
      initialCustomRange: { from: customFrom, to: customTo },
      initialOpportunityKey: chosenOppByStudent.get(st.id),
      initialOverrides: {
        awardDate,
        signerName,
        signerTitle,
        ...(globalSubtitle.trim() ? { subtitle: globalSubtitle.trim() } : {}),
        ...(customOverridesByStudent.get(st.id) || {}),
      },
      todayIso,
      api,
      openModal,
      closeModal,
      toast,
      onIssued: (updatedHistory) => {
        st.issued_certificates = updatedHistory;
        recomputeAll({ autoSelect: false });
        draw();
      },
      onApplyToBatch: ({ opportunityKey, overrides }) => {
        chosenOppByStudent.set(st.id, opportunityKey);
        customOverridesByStudent.set(st.id, overrides);
        selectedIds.add(st.id);
        draw();
      },
    });
  };

  const draw = () => {
    const visible = getFilteredStudents();
    const withActivity = students.filter((st) => evaluations.get(st.id).hasRealActivity).length;
    const recommendedCount = students.filter((st) => evaluations.get(st.id).eligibleRecommended).length;
    const distinctOpps = new Set(
      students.flatMap((st) => evaluations.get(st.id).opportunities.filter((o) => o.key !== 'encouragement').map((o) => o.key)),
    ).size;

    kpiMount.replaceChildren(
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'תלמידים עם פעילות בתקופה'), h('div', { class: 'value' }, withActivity),
        h('div', { class: 'sub' }, `מתוך ${students.length} תלמידים פעילים`)),
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'מומלצים להנפקה'), h('div', { class: 'value up' }, recommendedCount)),
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'סוגי הזדמנויות שזוהו'), h('div', { class: 'value' }, distinctOpps)),
      h('div', { class: 'stat' }, h('div', { class: 'label' }, 'נבחרו להנפקה כעת'), h('div', { class: 'value' }, selectedIds.size)),
    );

    periodBar.replaceChildren(...PERIOD_PRESETS.map((p) => h('button', {
      type: 'button',
      class: `cert-pill${p.key === periodKey ? ' on' : ''}`,
      onclick: () => {
        periodKey = p.key;
        customOverridesByStudent.clear();
        recomputeAll({ autoSelect: true });
        draw();
      },
    }, p.label)));

    customRangeRow.hidden = periodKey !== 'custom';
    if (periodKey === 'custom' && !customRangeRow.childNodes.length) {
      const fIn = h('input', {
        type: 'date', value: customFrom || currentPeriod.from || todayIso, 'aria-label': 'מתאריך',
        onchange: (e) => { customFrom = e.target.value; recomputeAll({ autoSelect: true }); draw(); },
      });
      const tIn = h('input', {
        type: 'date', value: customTo || currentPeriod.to || todayIso, 'aria-label': 'עד תאריך',
        onchange: (e) => { customTo = e.target.value; recomputeAll({ autoSelect: true }); draw(); },
      });
      customRangeRow.replaceChildren(h('label', { class: 'small' }, 'מתאריך', fIn), h('label', { class: 'small' }, 'עד תאריך', tIn));
    }

    const modes = [
      { key: 'eligible', label: `עם הצלחות בתקופה (${withActivity})` },
      { key: 'fresh', label: 'טרם קיבלו בתקופה' },
      { key: 'all', label: `כל התלמידים (${students.length})` },
      { key: 'selected', label: `נבחרו (${selectedIds.size})` },
    ];
    modeBar.replaceChildren(
      h('div', { class: 'row' }, modes.map((m) => h('button', {
        type: 'button',
        class: `cert-pill small${filterMode === m.key ? ' on' : ''}`,
        onclick: () => { filterMode = m.key; draw(); },
      }, m.label))),
      h('div', { class: 'row' },
        h('button', {
          type: 'button',
          class: 'link small',
          onclick: () => {
            for (const st of visible) if (evaluations.get(st.id).eligibleRecommended) selectedIds.add(st.id);
            draw();
          },
        }, '✓ בחירת המומלצים'),
        h('button', {
          type: 'button',
          class: 'link small',
          onclick: () => { for (const st of visible) selectedIds.add(st.id); draw(); },
        }, 'בחירת כל המוצגים'),
        selectedIds.size ? h('button', {
          type: 'button',
          class: 'link danger small',
          onclick: () => { selectedIds.clear(); draw(); },
        }, 'ניקוי בחירה') : null),
    );

    if (!visible.length) {
      listMount.replaceChildren(h('section', { class: 'card empty' },
        'אין תלמידים להצגה בסינון הנוכחי. נסו לבחור "כל התלמידים" או תקופה ארוכה יותר.'));
    } else {
      listMount.replaceChildren(...visible.map((st) => {
        const ev = evaluations.get(st.id);
        const isChecked = selectedIds.has(st.id);
        const chosenKey = chosenOppByStudent.get(st.id) || ev.recommended.key;
        const hasCustom = customOverridesByStudent.has(st.id);
        const lastCert = ev.lastIssued;

        return h('article', { class: `card cert-student-row${isChecked ? ' is-selected' : ''}` },
          h('div', { class: 'cert-row-top' },
            h('label', { class: 'cert-row-check' },
              h('input', {
                type: 'checkbox',
                checked: isChecked,
                'aria-label': `בחירת ${fullName(st)} להנפקה`,
                onchange: (e) => {
                  if (e.target.checked) selectedIds.add(st.id);
                  else selectedIds.delete(st.id);
                  draw();
                },
              }),
              h('span', { class: 'cert-row-name' },
                h('a', { href: `#/student/${st.id}` }, h('strong', {}, fullName(st))),
                st.class_name ? h('span', { class: 'badge' }, st.class_name) : null,
                hasCustom ? h('span', { class: 'badge ok' }, '✏️ מותאם אישית') : null)),

            h('div', { class: 'row cert-row-meta' },
              lastCert ? h('span', {
                class: 'small muted cert-last-tag',
                title: `תעודה אחרונה: ${OPPORTUNITY_TYPES[lastCert.opportunity_key]?.label || lastCert.title}`,
              }, `📜 הונפקה ב־${formatDotDate(lastCert.award_date)}`) : null,
              h('button', { type: 'button', class: 'link small', onclick: () => openSingleStudio(st) }, '👁️ תצוגה ועריכה'),
              h('button', {
                type: 'button',
                class: 'link small',
                onclick: async () => {
                  const m = modelForStudent(st);
                  if (recordOnPrint) await recordBatchIssuance([m]);
                  printCertificates([m]);
                },
              }, '🖨️ הדפסה'),
              h('button', {
                type: 'button',
                class: 'link small',
                onclick: async () => {
                  try {
                    const m = modelForStudent(st);
                    await downloadCertificatePng(m);
                    if (recordOnPrint) await recordBatchIssuance([m]);
                    toast(`הורדה תעודת PNG עבור ${st.first_name} 🖼️`);
                  } catch (e) { toast(e.message); }
                },
              }, '🖼️ PNG'))),

          h('div', { class: 'cert-opp-chips' }, ev.opportunities.map((opp, idx) => {
            const active = opp.key === chosenKey;
            return h('button', {
              type: 'button',
              class: `cert-opp-chip-btn${active ? ' on' : ''}`,
              title: `${opp.label}: ${opp.praise2}`,
              onclick: () => {
                chosenOppByStudent.set(st.id, opp.key);
                customOverridesByStudent.delete(st.id);
                selectedIds.add(st.id);
                draw();
              },
            },
            h('span', {}, `${opp.icon} ${opp.short}`),
            h('span', { class: 'cert-chip-sub' }, opp.reasonChip),
            idx === 0 && !active ? h('span', { class: 'cert-chip-star', title: 'ההצעה המומלצת' }, '★') : null);
          })),
        );
      }));
    }

    // Sticky batch bar
    const selectedStudents = students.filter((st) => selectedIds.has(st.id));
    if (!selectedStudents.length) {
      stickyBar.hidden = true;
      stickyBar.replaceChildren();
    } else {
      stickyBar.hidden = false;
      const models = selectedStudents.map(modelForStudent);
      stickyBar.replaceChildren(
        h('div', { class: 'cert-sticky-info' },
          h('strong', {}, `🏆 נבחרו ${models.length} תעודות להנפקה`),
          h('span', { class: 'small muted' }, `תקופה: ${currentPeriod.label} · כל תעודה מודפסת בעמוד A4 לרוחב`)),
        h('div', { class: 'row' },
          h('button', {
            type: 'button',
            onclick: () => openBatchPreview(models),
          }, '👁️ תצוגה מקדימה מרוכזת'),
          h('button', {
            type: 'button',
            class: 'primary',
            onclick: async () => {
              if (recordOnPrint) await recordBatchIssuance(models);
              printCertificates(models);
            },
          }, `🖨️ הדפסה / שמירה כ־PDF (${models.length})`)));
    }

    // Recent school-wide issued history
    const stNameById = new Map(students.map((st) => [st.id, `${fullName(st)}${st.class_name ? ` (${st.class_name})` : ''}`]));
    historyMount.replaceChildren(
      h('details', { class: 'card cert-school-history' },
        h('summary', {}, `📜 היסטוריית תעודות שהונפקו לאחרונה (${recentIssued.length})`),
        recentIssued.length ? h('div', { class: 'table-wrap' }, h('table', {},
          h('thead', {}, h('tr', {},
            h('th', {}, 'תאריך הענקה'), h('th', {}, 'תלמיד/ה'), h('th', {}, 'הזדמנות / סיבה'),
            h('th', { class: 'hide-sm' }, 'פירוט'), h('th', { class: 'hide-sm' }, 'הונפק ע״י'), h('th', {}))),
          h('tbody', {}, recentIssued.map((row) => {
            const meta = OPPORTUNITY_TYPES[row.opportunity_key] || { icon: '🏆', label: row.title };
            return h('tr', {},
              h('td', {}, formatDotDate(row.award_date)),
              h('td', {}, h('a', { href: `#/student/${row.student_id}` }, stNameById.get(row.student_id) || `#${row.student_id}`)),
              h('td', {}, `${meta.icon} ${meta.label}`),
              h('td', { class: 'hide-sm small muted' }, row.summary || '—'),
              h('td', { class: 'hide-sm small muted' }, row.created_by_name || 'צוות'),
              h('td', {}, h('button', {
                type: 'button',
                class: 'link danger small',
                onclick: async () => {
                  try {
                    await api('DELETE', `/api/certificates/issued/${row.id}`);
                    recentIssued = recentIssued.filter((x) => x.id !== row.id);
                    const st = students.find((x) => x.id === row.student_id);
                    if (st) st.issued_certificates = (st.issued_certificates || []).filter((x) => x.id !== row.id);
                    recomputeAll({ autoSelect: false });
                    draw();
                    toast('הרשומה הוסרה');
                  } catch (e) { toast(e.message); }
                },
              }, 'הסרה')));
          }))))
          : h('p', { class: 'muted small' }, 'עוד לא נרשמו תעודות שהונפקו.')));
  };

  draw();

  return [
    h('div', { class: 'row spread dash-head' },
      h('div', {},
        h('h1', {}, '🏆 מרכז הנפקת תעודות תקופתיות'),
        h('p', { class: 'muted small' }, 'הזדמנויות מגוונות להוקרה לפי הצלחות אמיתיות · תבנית בית ספר המגינים (A4 לרוחב) · הדפסה מרוכזת ל־PDF או תמונה לוואטסאפ')),
      h('a', { class: 'btn', href: '#/' }, '→ חזרה לתלמידים')),

    kpiMount,

    h('section', { class: 'card cert-controls-card' },
      h('div', { class: 'cert-control-row' },
        h('span', { class: 'small muted' }, 'תקופה:'),
        periodBar),
      customRangeRow,
      h('details', { class: 'cert-batch-settings' },
        h('summary', {}, '⚙️ הגדרות משותפות להנפקה (תאריך, חתימה וכותרת משנה)'),
        h('div', { class: 'form-grid cert-settings-grid' },
          h('label', {}, 'תאריך הענקת התעודה', awardDateInput),
          h('label', {}, 'שם החותם/ת', signerNameInput),
          h('label', {}, 'תפקיד החותם/ת', signerTitleInput),
          h('label', { class: 'wide' }, 'כותרת משנה אחידה (לא חובה — אם ריק, כל תעודה מקבלת כותרת מותאמת להישג)', globalSubInput),
          h('label', { class: 'wide row small' },
            h('input', { type: 'checkbox', checked: recordOnPrint, onchange: (e) => { recordOnPrint = e.target.checked; } }),
            'לרשום אוטומטית בהיסטוריית התעודות בעת הדפסה או הורדת PNG')))),

    h('section', { class: 'card cert-filter-card' },
      h('div', { class: 'attention-filters' }, searchInput, classSel, oppSel),
      modeBar),

    listMount,
    stickyBar,
    historyMount,
  ];
}
