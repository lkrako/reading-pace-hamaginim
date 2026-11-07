import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, SCHEMA_FOR_TESTS } from '../server/db.js';

test('v2 migration maps old 1-4 / 1-3 scales and the old "teacher" listener exactly once', async () => {
  const db = await createDb(undefined);
  // Pretend this database predates v2: drop the marker and add rows on the old scales.
  await db.query('DELETE FROM migrations');
  await db.query(`INSERT INTO students (first_name, last_name, access_token) VALUES ('a', 'b', 't')`);
  await db.query(`INSERT INTO readings (student_id, read_on, listener_type, minutes, fluency, comprehension, enjoyment)
    VALUES (1, '2026-11-01', 'teacher', 5, 4, 1, 3), (1, '2026-11-02', 'sibling', 5, NULL, NULL, 1)`);
  for (const stmt of SCHEMA_FOR_TESTS) await db.query(stmt);
  for (const stmt of SCHEMA_FOR_TESTS) await db.query(stmt); // a second start must not re-map
  const rows = await db.query('SELECT listener_type, fluency, comprehension, enjoyment FROM readings ORDER BY read_on');
  assert.deepEqual({ ...rows[0] }, { listener_type: 'homeroom', fluency: 6, comprehension: 3, enjoyment: 5 });
  assert.deepEqual({ ...rows[1] }, { listener_type: 'sibling', fluency: null, comprehension: null, enjoyment: 2 });
  await db.close();
});
