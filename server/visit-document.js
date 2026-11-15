// Only this dedicated column is managed by the app. Other cells and links stay intact.
export const VISIT_DOCUMENT_ID = '1KCXvSMI7FLW5U6xd0G0__Pe6D6afZTnNjip_A-rH7-0';
export const VISIT_HEADER = 'כניסות לכרטיס';
export const NO_VISITS = 'טרם נרשמו כניסות מאז הפעלת המעקב';
const dateFormat = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const elements = (cell) => cell.content.flatMap((c) => c.paragraph?.elements || []);
const cellText = (cell) => elements(cell).map((e) => e.textRun?.content || '').join('');

export function visitTable(doc) {
  const tables = doc.body?.content?.filter((e) => e.table) || [];
  const found = tables.filter((e) => e.table.tableRows[0].tableCells.some((c) => cellText(c).trim() === VISIT_HEADER));
  if (found.length !== 1) throw new Error('Visit column missing or ambiguous');
  const table = found[0];
  const column = table.table.tableRows[0].tableCells.findIndex((c) => cellText(c).trim() === VISIT_HEADER);
  return { table, column };
}

// Exact secret-link matching avoids ambiguous names and never sends tokens to the log.
export function visitUpdates(doc, rows, publicUrl) {
  const { table, column } = visitTable(doc);
  const origin = new URL(publicUrl).origin;
  const byToken = new Map();
  for (const row of rows) {
    if (!byToken.has(row.access_token)) byToken.set(row.access_token, []);
    byToken.get(row.access_token).push(row);
  }
  const updates = [], studentIds = new Set();
  for (const row of table.table.tableRows.slice(1)) {
    const tokens = new Set();
    for (const cell of row.tableCells) for (const e of elements(cell)) {
      const link = e.textRun?.textStyle?.link?.url;
      if (!link) continue;
      try {
        const u = new URL(link);
        const m = u.pathname.match(/^\/p\/([A-Za-z0-9_-]{32})$/);
        if (u.origin === origin && m) tokens.add(m[1]);
      } catch { /* unrelated link */ }
    }
    if (tokens.size !== 1) continue;
    const visits = byToken.get([...tokens][0]);
    if (!visits?.length) continue;
    const cell = row.tableCells[column];
    if (!cell) throw new Error('Visit cell missing');
    const text = `${visits.length} כניסות\n${visits.map((v, i) => `${i + 1}. ${dateFormat.format(new Date(v.visited_at))}`).join('\n')}`;
    studentIds.add(visits[0].student_id);
    if (cellText(cell) === text + '\n') continue;
    const start = cell.content[0].startIndex;
    const end = cell.content.at(-1).endIndex - 1;
    updates.push({ start, end, text });
  }
  const requests = updates.sort((a, b) => b.start - a.start).flatMap(({ start, end, text }) => [
    ...(end > start ? [{ deleteContentRange: { range: { startIndex: start, endIndex: end } } }] : []),
    { insertText: { location: { index: start }, text } },
    { updateTextStyle: { range: { startIndex: start, endIndex: start + text.length }, textStyle: {}, fields: 'link' } },
  ]);
  return { requests, studentIds: [...studentIds] };
}

export function createVisitDocumentSync({ credentials, publicUrl, fetchImpl = fetch }) {
  let token, expires = 0;
  async function request(url, options = {}) {
    const res = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      const error = new Error(`Visit document request failed (${res.status})`);
      error.status = res.status;
      throw error;
    }
    return res.json();
  }
  return async (db) => {
    if (!await db.one('SELECT 1 FROM family_visits WHERE synced_at IS NULL LIMIT 1')) return { synced: 0 };
    if (!token || Date.now() >= expires) {
      const auth = await request('https://oauth2.googleapis.com/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: credentials.client_id, client_secret: credentials.client_secret,
          refresh_token: credentials.refresh_token, grant_type: 'refresh_token' }).toString(),
      });
      if (!auth.access_token) throw new Error('Visit document authorization failed');
      token = auth.access_token;
      expires = Date.now() + (auth.expires_in - 60) * 1000;
    }
    const url = `https://docs.googleapis.com/v1/documents/${VISIT_DOCUMENT_ID}`;
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    // Read the document BEFORE the snapshot. A conflicting writer must start again,
    // so an older snapshot can never overwrite a more recent list of visits.
    for (let attempt = 0; attempt < 3; attempt++) {
      const doc = await request(url, { headers });
      const rows = await db.query(`SELECT v.id, v.student_id, v.visited_at, s.access_token
        FROM family_visits v JOIN students s ON s.id = v.student_id ORDER BY v.id`);
      const { requests, studentIds } = visitUpdates(doc, rows, publicUrl);
      try {
        if (requests.length) await request(url + ':batchUpdate', {
          method: 'POST', headers,
          body: JSON.stringify({ writeControl: { requiredRevisionId: doc.revisionId }, requests }),
        });
      } catch (err) {
        if ((err.status === 400 || err.status === 409) && attempt < 2) continue;
        if (err.status === 401) token = null;
        throw err;
      }
      const syncedIds = rows.filter((row) => studentIds.includes(row.student_id)).map((row) => row.id);
      if (syncedIds.length) await db.query(`UPDATE family_visits SET synced_at = now()
        WHERE synced_at IS NULL AND id = ANY($1::int[])`, [syncedIds]);
      return { synced: studentIds.length };
    }
  };
}
