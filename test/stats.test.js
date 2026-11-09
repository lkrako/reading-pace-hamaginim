import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStats, wcpmOf } from '../server/stats.js';

const reading = (id, read_on, minutes, wcpm = null) => ({ id, read_on, minutes, wcpm, listener_type: 'parent' });

test('weekly reading minutes reset on Sunday without discarding the previous week', () => {
  const stats = computeStats([
    reading(1, '2026-11-07', 20), reading(2, '2026-11-08', 15), reading(3, '2026-11-09', 10),
  ], { weekly_minutes_goal: 60 }, new Date(2026, 10, 9));
  assert.equal(stats.week_minutes, 25);
  assert.equal(stats.weeks.at(-1).week_start, '2026-11-08');
  assert.equal(stats.weeks.at(-2).minutes, 20);
  assert.equal(stats.total_minutes, 45);
  assert.equal(stats.weekly_goal, 60);
  assert.equal(stats.streak, 3);
});

test('missing pace checks remain unknown; timed checks subtract errors and normalize duration', () => {
  assert.equal(wcpmOf({ timed_words: null, timed_seconds: null }), null);
  assert.equal(wcpmOf({ timed_words: 100, timed_seconds: 120, errors: 10 }), 45);
  assert.equal(wcpmOf({ timed_words: 20, timed_seconds: 30, errors: 20 }), 0);
  const stats = computeStats([reading(1, '2026-11-09', 10)], {}, new Date(2026, 10, 9));
  assert.equal(stats.wcpm_latest, null);
  assert.equal(stats.wcpm_change, null);
  assert.deepEqual(stats.wcpm_series, []);
});

test('out-of-order measurements produce a chronological pace series, change and accuracy', () => {
  const rows = [
    { ...reading(2, '2026-11-09', 10, 72), timed_words: 80, errors: 8 },
    { ...reading(1, '2026-11-01', 10, 54), timed_words: 60, errors: 6 },
  ];
  const stats = computeStats(rows, { wcpm_goal: 90 }, new Date(2026, 10, 9));
  assert.equal(stats.wcpm_first, 54);
  assert.equal(stats.wcpm_latest, 72);
  assert.equal(stats.wcpm_change, 18);
  assert.equal(stats.wcpm_series[0].date, '2026-11-01');
  assert.equal(stats.wcpm_series[1].accuracy, 90);
  assert.equal(stats.last_read_on, '2026-11-09');
  assert.equal(rows[0].id, 2, 'calculation does not reorder the stored input');
});
