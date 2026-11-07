import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeAchievements, earnedIds, maxStreak, totalLevels } from '../public/achievements.js';

const r = (read_on, minutes = 10, extra = {}) => ({ read_on, minutes, listener_type: 'parent', ...extra });
const byKey = (list) => Object.fromEntries(list.map((a) => [a.key, a]));

test('streak levels and progress to the next level', () => {
  const readings = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-06'].map((d) => r(d));
  assert.equal(maxStreak(readings), 4);
  const a = byKey(computeAchievements(readings, {}, {})).streak;
  assert.equal(a.level, 1);                    // 3+ days → bronze
  assert.equal(a.tier.name, 'ארד');
  assert.equal(a.next.tier.name, 'כסף');
  assert.equal(a.next.remaining, 3);           // 7 - 4
  assert.ok(a.next.progress > 0 && a.next.progress < 1);
});

test('goal-based stickers only appear when a goal is set', () => {
  const keys = (s) => computeAchievements([r('2026-11-01')], s, {}).map((a) => a.key);
  assert.ok(!keys({}).includes('goal_weeks'));
  assert.ok(!keys({}).includes('pace_goal'));
  assert.ok(keys({ weekly_minutes_goal: 60, wcpm_goal: 70 }).includes('pace_goal'));
});

test('pace stickers come from the timed checks', () => {
  const stats = { wcpm_series: [{ wcpm: 40 }, { wcpm: 52 }, { wcpm: 75 }] };
  const a = byKey(computeAchievements([r('2026-11-01')], { wcpm_goal: 70 }, stats));
  assert.equal(a.pace_up.level, 4);            // +35 → thresholds 5, 10, 20, 30 reached
  assert.equal(a.pace_up.next.remaining, 10);  // 45 - 35
  assert.equal(a.pace_goal.level, 2);          // 75 = goal 70 + 5
  assert.equal(a.pace_goal.next.remaining, 5); // to +10
});

test('weekly goal weeks, full weeks, books, audience, weekend, marathon, joy', () => {
  const days = ['2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31'];
  const readings = days.map((d, i) => r(d, 15 + i * 5, {
    book_title: i < 3 ? 'ספר א' : 'ספר ב', listener_name: ['אמא', 'אבא', 'סבתא'][i % 3], enjoyment: i % 2 ? 5 : 3,
  }));
  const a = byKey(computeAchievements(readings, { weekly_minutes_goal: 60 }, {}));
  assert.equal(a.goal_weeks.level, 1);
  assert.equal(a.full_weeks.level, 1);
  assert.equal(a.books.value, 2);
  assert.equal(a.audience.value, 3);
  assert.equal(a.weekend.value, 2);            // Fri 30.10 + Sat 31.10
  assert.equal(a.marathon.value, 45);
  assert.equal(a.joy.value, 3);
  assert.ok(earnedIds(computeAchievements(readings, {}, {})).includes('streak:2'));
});

test('every category has 5 levels', () => {
  const all = computeAchievements([], { weekly_minutes_goal: 60, wcpm_goal: 70 }, {});
  assert.equal(all.length, 12);
  assert.equal(totalLevels(all), 60);
  assert.ok(all.every((a) => a.level === 0));
});
