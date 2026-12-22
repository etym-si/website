import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceStreak,
  defaultHabit,
  evaluateDailyQuests,
  learnerLevel,
  MAX_STREAK_FREEZES,
} from '../../src/quests.ts';
import { parseProgress } from '../../src/progress-migrate.ts';

test('advanceStreak preserves streak on a 1-day miss using a Streak Freeze and earns freezes on 3-day milestones', () => {
  // First study day
  const d1 = advanceStreak(null, 0, 1, '2026-12-10');
  assert.deepEqual(d1, { streak: 1, freezes: 1, freezeUsed: false, freezeEarned: false });

  // Same day is idempotent
  const same = advanceStreak('2026-12-10', 1, 1, '2026-12-10');
  assert.deepEqual(same, { streak: 1, freezes: 1, freezeUsed: false, freezeEarned: false });

  // Consecutive days: day 2, then day 3 earns +1 freeze (up to MAX_STREAK_FREEZES)
  const d2 = advanceStreak('2026-12-10', 1, 1, '2026-12-11');
  assert.deepEqual(d2, { streak: 2, freezes: 1, freezeUsed: false, freezeEarned: false });

  const d3 = advanceStreak('2026-12-11', 2, 1, '2026-12-12');
  assert.deepEqual(d3, { streak: 3, freezes: MAX_STREAK_FREEZES, freezeUsed: false, freezeEarned: true });

  // Miss 2026-12-13, return on 2026-12-14 -> Streak Freeze saves & increments streak!
  const saved = advanceStreak('2026-12-12', 3, 2, '2026-12-14');
  assert.deepEqual(saved, { streak: 4, freezes: 1, freezeUsed: true, freezeEarned: false });

  // Miss 2 consecutive days (gap === 3) -> gentle reset to 1, remaining freeze untouched
  const reset = advanceStreak('2026-12-14', 4, 1, '2026-12-17');
  assert.deepEqual(reset, { streak: 1, freezes: 1, freezeUsed: false, freezeEarned: false });

  // Miss 1 day with 0 freezes -> gentle reset to 1
  const noFreeze = advanceStreak('2026-12-17', 4, 0, '2026-12-19');
  assert.deepEqual(noFreeze, { streak: 1, freezes: 0, freezeUsed: false, freezeEarned: false });
});

test('evaluateDailyQuests tracks lesson, practice, and mastery goals and resets on a new day', () => {
  const today = '2026-12-21';
  const fresh = evaluateDailyQuests({ date: today, reviewed: 2, learned: 1 }, defaultHabit(today), 10, today);
  assert.equal(fresh.completedCount, 0);
  assert.equal(fresh.allDone, false);

  const done = evaluateDailyQuests(
    { date: today, reviewed: 6, learned: 2 },
    { freezes: 1, questDate: today, lessonsToday: 1, tracedToday: 1, bestComboToday: 2, questBonusClaimed: false },
    10,
    today,
  );
  assert.equal(done.completedCount, 3);
  assert.equal(done.allDone, true);

  // Next day resets daily quest counts even if stale data is passed
  const tomorrow = evaluateDailyQuests(
    { date: today, reviewed: 6, learned: 2 },
    { freezes: 2, questDate: today, lessonsToday: 3, tracedToday: 2, bestComboToday: 5, questBonusClaimed: true },
    10,
    '2026-12-22',
  );
  assert.equal(tomorrow.completedCount, 0);
  assert.equal(tomorrow.allDone, false);
});

test('learnerLevel awards quick early progression and scales rank titles cleanly', () => {
  const l1 = learnerLevel(0);
  assert.equal(l1.level, 1);
  assert.equal(l1.rankKey, 'rankApprentice');
  assert.equal(l1.xpToNext, 25);

  const l2 = learnerLevel(25);
  assert.equal(l2.level, 2);
  assert.equal(l2.xpForLevel, 50);

  const l3 = learnerLevel(75);
  assert.equal(l3.level, 3);
  assert.equal(l3.rankKey, 'rankExplorer');

  const high = learnerLevel(2000);
  assert.ok(high.level >= 10);
  assert.equal(high.rankKey, 'rankScribe');
});

test('parseProgress preserves and clamps validated habit state', () => {
  const raw = JSON.stringify({
    v: 3,
    xp: 50,
    streak: 3,
    lastDay: '2026-12-21',
    done: {},
    stickers: [],
    cards: {},
    daily: { date: '2026-12-21', reviewed: 4, learned: 2 },
    habit: {
      freezes: 99,
      freezeUsedOn: '2026-12-20',
      questDate: '2026-12-21',
      lessonsToday: 2,
      tracedToday: -3,
      bestComboToday: 5,
      questBonusClaimed: true,
    },
  });
  const parsed = parseProgress(raw, null, { system: 'han', collection: 'film-36' });
  assert.ok(parsed.habit);
  assert.equal(parsed.habit.freezes, MAX_STREAK_FREEZES);
  assert.equal(parsed.habit.freezeUsedOn, '2026-12-20');
  assert.equal(parsed.habit.lessonsToday, 2);
  assert.equal(parsed.habit.tracedToday, 0);
  assert.equal(parsed.habit.bestComboToday, 5);
  assert.equal(parsed.habit.questBonusClaimed, true);
});
