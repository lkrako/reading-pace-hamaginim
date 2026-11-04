// בקצב הקריאה – single-page app (staff dashboard + parent link view).
// All user-supplied text is inserted with textContent (via h()) – never innerHTML.

const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
const $modal = document.getElementById('modal');
const $modalBody = document.getElementById('modal-body');

const LISTENERS = {
  parent: 'הורה', teacher: 'מורה / צוות', sibling: 'אח/אחות', grandparent: 'סבא/סבתא',
  friend: 'חבר/ה', self: 'לעצמו/ה', other: 'אחר',
};
const FLUENCY = ['', 'מתקשה', 'מתפתח', 'שוטף', 'שוטף ומוטעם'];
const COMPREHENSION = ['', 'חלקית', 'בסיסית', 'טובה', 'מלאה'];
const ENJOYMENT = ['', '😕', '🙂', '😄'];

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
  for (const c of children.flat()) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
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
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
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

function readingsTable(readings, { canEdit, onEdit, onDelete, showWho }) {
  if (!readings.length) return h('p', { class: 'empty' }, 'עדיין אין רישומי קריאה. זה הזמן להתחיל! 📚');
  return h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {},
      h('th', {}, 'תאריך'), h('th', {}, 'למי הקריא/ה'), h('th', {}, 'דקות'), h('th', {}, 'ספר / טקסט'),
      h('th', {}, 'קצב'), h('th', { class: 'hide-sm' }, 'שטף'), h('th', { class: 'hide-sm' }, 'הבנה'),
      h('th', {}, 'הנאה'), h('th', { class: 'hide-sm' }, 'הערות'), showWho ? h('th', { class: 'hide-sm' }, 'נרשם ע״י') : null, h('th', {}))),
    h('tbody', {}, readings.map((r) => h('tr', {},
      h('td', {}, fmtDate(r.read_on)),
      h('td', {}, LISTENERS[r.listener_type] || r.listener_type, r.listener_name ? h('div', { class: 'muted small' }, r.listener_name) : null),
      h('td', {}, r.minutes),
      h('td', {}, r.book_title || '—', r.pages ? h('div', { class: 'muted small' }, `${r.pages} עמ׳`) : null),
      h('td', {}, r.wcpm != null
        ? [h('strong', {}, r.wcpm), h('div', { class: 'muted small' }, `${r.timed_words} מילים · ${r.errors ?? 0} שגיאות`)]
        : '—'),
      h('td', { class: 'hide-sm' }, FLUENCY[r.fluency] || '—'),
      h('td', { class: 'hide-sm' }, COMPREHENSION[r.comprehension] || '—'),
      h('td', {}, ENJOYMENT[r.enjoyment] || '—'),
      h('td', { class: 'hide-sm' }, r.notes || ''),
      showWho ? h('td', { class: 'hide-sm' },
        h('span', { class: `badge ${r.source}` }, r.source === 'parent' ? 'הורה' : (r.created_by_name || 'צוות'))) : null,
      h('td', {}, canEdit(r) ? h('span', { class: 'row' },
        onEdit ? h('button', { class: 'link', onclick: () => onEdit(r) }, 'עריכה') : null,
        h('button', { class: 'link danger', onclick: () => onDelete(r) }, 'מחיקה')) : null),
    ))),
  ));
}

function chips(name, labels, value) {
  const input = h('input', { type: 'hidden', name, value: value ?? '' });
  const wrap = h('div', { class: 'chips', role: 'group' });
  labels.forEach((label, i) => {
    if (!i) return;
    const b = h('button', { type: 'button', class: String(value) === String(i) ? 'on' : '', 'aria-pressed': String(String(value) === String(i)) }, label);
    b.addEventListener('click', () => {
      const on = input.value !== String(i);
      input.value = on ? String(i) : '';
      for (const x of wrap.querySelectorAll('button')) { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); }
      if (on) { b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); }
    });
    wrap.append(b);
  });
  return [input, wrap];
}

/** Reading entry form, shown in a modal. Resolves via onSave(data). */
function readingForm({ initial = {}, title, defaultListener, onSave }) {
  const err = errorBox();
  const v = (k, d = '') => initial[k] ?? d;
  const wcpmOut = h('strong', {}, '—');
  const form = h('form', { class: 'grid' },
    h('h2', {}, title),
    h('div', { class: 'form-grid' },
      h('label', {}, 'תאריך', h('input', { type: 'date', name: 'read_on', required: true, value: v('read_on', todayIso()), max: todayIso() })),
      h('label', {}, 'למי הקריא/ה', h('select', { name: 'listener_type', required: true },
        Object.entries(LISTENERS).map(([k, label]) => h('option', { value: k, selected: k === v('listener_type', defaultListener) }, label)))),
      h('label', {}, 'שם המאזין/ה (לא חובה)', h('input', { name: 'listener_name', maxLength: 80, value: v('listener_name'), placeholder: 'לדוגמה: אמא, סבתא רחל' })),
      h('label', {}, 'כמה דקות', h('input', { type: 'number', name: 'minutes', min: 1, max: 600, required: true, inputMode: 'numeric', value: v('minutes') })),
      h('label', {}, 'ספר / טקסט', h('input', { name: 'book_title', maxLength: 150, value: v('book_title') })),
      h('label', {}, 'מספר עמודים', h('input', { type: 'number', name: 'pages', min: 0, max: 2000, inputMode: 'numeric', value: v('pages') })),
    ),
    h('fieldset', {},
      h('legend', {}, '⏱️ בדיקת קצב (לא חובה)'),
      h('p', { class: 'muted small' }, 'מפעילים טיימר לדקה אחת, הילד/ה קורא/ת בקול, וסופרים כמה מילים נקראו וכמה שגיאות היו.'),
      h('div', { class: 'form-grid' },
        h('label', {}, 'מילים שנקראו', h('input', { type: 'number', name: 'timed_words', min: 1, max: 2000, inputMode: 'numeric', value: v('timed_words') })),
        h('label', {}, 'זמן הבדיקה (שניות)', h('input', { type: 'number', name: 'timed_seconds', min: 10, max: 600, inputMode: 'numeric', value: v('timed_seconds', 60) })),
        h('label', {}, 'מספר שגיאות', h('input', { type: 'number', name: 'errors', min: 0, max: 2000, inputMode: 'numeric', value: v('errors') })),
        h('div', {}, h('div', { class: 'muted small' }, 'קצב (מילים נכונות בדקה)'), h('div', { class: 'stat-inline' }, wcpmOut)),
      )),
    h('div', { class: 'form-grid' },
      h('div', {}, h('div', { class: 'small' }, 'שטף והבעה'), chips('fluency', FLUENCY, initial.fluency)),
      h('div', {}, h('div', { class: 'small' }, 'הבנת הנקרא'), chips('comprehension', COMPREHENSION, initial.comprehension)),
      h('div', {}, h('div', { class: 'small' }, 'איך היה?'), chips('enjoyment', ENJOYMENT, initial.enjoyment)),
      h('label', { class: 'wide' }, 'הערות', h('textarea', { name: 'notes', maxLength: 1000 }, v('notes'))),
    ),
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

// ---------- parent (family) view: /p/<token> ----------

function encouragement(st, stats) {
  const name = st.first_name;
  if (!stats.total_sessions) return `ברוכים הבאים! כאן נרשום כל פעם ש${name} קורא/ת בקול 📖`;
  if (stats.weekly_goal && stats.week_minutes >= stats.weekly_goal) return `כל הכבוד! ${name} השיג/ה את יעד הקריאה השבועי 🎉`;
  if (stats.streak >= 3) return `${stats.streak} ימים ברצף! ממשיכים כך 💪`;
  if (stats.wcpm_change > 0) return `הקצב עלה ב-${stats.wcpm_change} מילים בדקה מאז ההתחלה ⭐`;
  return `כל דקת קריאה עוזרת ל${name} להתקדם 🌱`;
}

async function familyView(token) {
  $nav.replaceChildren();
  let data;
  try { data = await api('GET', `/api/family/${encodeURIComponent(token)}`); }
  catch (e) {
    $app.replaceChildren(h('div', { class: 'card login' }, h('h1', {}, 'הקישור אינו זמין'), h('p', {}, e.message)));
    return;
  }
  const { student: st, readings, stats } = data;
  document.title = `הכרטיס של ${st.first_name} – בקצב הקריאה`;
  const reload = () => familyView(token);
  const add = () => readingForm({
    title: `רישום קריאה של ${st.first_name}`, defaultListener: 'parent',
    onSave: async (d) => { await api('POST', `/api/family/${encodeURIComponent(token)}/readings`, d); toast('נשמר! כל הכבוד 👏'); reload(); },
  });
  $app.replaceChildren(
    h('section', { class: 'card hero' },
      h('div', { class: 'row spread' },
        h('div', {},
          h('h1', {}, `כרטיס הקריאה של ${fullName(st)}`),
          h('div', { class: 'muted' }, [st.class_name && `כיתה ${st.class_name}`].filter(Boolean).join(' · ')),
          h('div', { class: 'encourage' }, encouragement(st, stats))),
        h('button', { class: 'primary', onclick: add }, '+ רישום קריאה חדש'))),
    statTiles(stats),
    chartsSection(stats),
    h('section', { class: 'card' },
      h('div', { class: 'row spread' }, h('h2', {}, 'יומן קריאה'), h('button', { onclick: add }, '+ הוספה')),
      readingsTable(readings, {
        showWho: false,
        canEdit: (r) => r.source === 'parent',
        onDelete: async (r) => {
          if (!(await confirmDialog('למחוק את הרישום?', 'מחיקה'))) return;
          try { await api('DELETE', `/api/family/${encodeURIComponent(token)}/readings/${r.id}`); toast('נמחק'); reload(); }
          catch (e) { toast(e.message); }
        },
      })),
    h('p', { class: 'muted small' }, '🔒 הקישור הזה אישי ומיועד להורי התלמיד/ה בלבד. אין להעביר אותו לאחרים.'),
  );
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
    title: `רישום קריאה – ${fullName(st)}`, defaultListener: 'teacher',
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
        h('span', { class: 'muted small' }, Object.entries(stats.listeners).map(([k, n]) => `${LISTENERS[k] || k}: ${n}`).join(' · '))),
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
