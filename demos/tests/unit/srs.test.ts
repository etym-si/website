import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accuracyOf,
  freshCard,
  isDue,
  isWeak,
  masterySummary,
  masteryTier,
  previewIntervalLabel,
  scheduleReview,
  sortReviewQueue,
} from '../../src/srs.ts';

const DAY = 86_400_000;
const T0 = 1_700_000_000_000;

test('SRS progresses cleanly on good/easy ratings and resets box on again', () => {
  const c0 = freshCard(T0);
  assert.equal(masteryTier(c0), 'learning');
  assert.equal(isDue(c0, T0), true);

  const c1 = scheduleReview(c0, 'good', T0);
  assert.equal(c1.box, 1);
  assert.equal(c1.intervalDays, 1);
  assert.equal(c1.dueAt, T0 + 1 * DAY);
  assert.equal(c1.seen, 1);
  assert.equal(c1.correct, 1);
  assert.equal(isDue(c1, T0 + 1000), false);
  assert.equal(isDue(c1, T0 + 1 * DAY), true);

  const c2 = scheduleReview(c1, 'good', T0 + 1 * DAY);
  assert.equal(c2.box, 2);
  assert.equal(c2.intervalDays, 3);
  assert.equal(masteryTier(c2), 'familiar');

  const c3 = scheduleReview(c2, 'easy', T0 + 4 * DAY);
  assert.equal(c3.box, 4);
  assert.ok(c3.intervalDays >= 9);
  assert.equal(masteryTier(c3), 'mastered');
  assert.ok(c3.ease > c2.ease);

  const lapsed = scheduleReview(c3, 'again', T0 + 20 * DAY);
  assert.equal(lapsed.box, 0);
  assert.equal(lapsed.lapses, 1);
  assert.equal(lapsed.intervalDays, 0);
  assert.equal(lapsed.dueAt, T0 + 20 * DAY + 10 * 60_000);
  assert.equal(isWeak(lapsed), true);
  assert.equal(masteryTier(lapsed), 'learning');
  assert.ok(accuracyOf(lapsed) < 1);
});

test('previewIntervalLabel formats human-readable intervals in EN and ZH', () => {
  const c0 = freshCard(0);
  assert.equal(previewIntervalLabel(c0, 'again', 'en'), '10m');
  assert.equal(previewIntervalLabel(c0, 'hard', 'en'), '12h');
  assert.equal(previewIntervalLabel(c0, 'good', 'en'), '1d');
  assert.equal(previewIntervalLabel(c0, 'easy', 'en'), '4d');
  assert.equal(previewIntervalLabel(c0, 'again', 'zh'), '10分钟');
  assert.equal(previewIntervalLabel(c0, 'good', 'zh'), '1天');
});

test('sortReviewQueue prioritizes overdue, then weak, then lower mastery box', () => {
  const cards = {
    'han/日': { ...freshCard(T0), box: 4, dueAt: T0 + 10 * DAY, seen: 5, correct: 5 },
    'han/月': { ...freshCard(T0), box: 1, dueAt: T0 - 2 * DAY, seen: 2, correct: 2 },
    'han/山': { ...freshCard(T0), box: 0, dueAt: T0 - 5 * DAY, seen: 2, correct: 1, lapses: 1 },
    'han/水': { ...freshCard(T0), box: 2, dueAt: T0 + 1 * DAY, seen: 3, correct: 1, lapses: 2 },
  };
  const ordered = sortReviewQueue(cards, ['han/日', 'han/月', 'han/山', 'han/水'], T0);
  assert.deepEqual(ordered, ['han/山', 'han/月', 'han/水', 'han/日']);

  const sum = masterySummary(cards, ['han/日', 'han/月', 'han/山', 'han/水', 'han/火'], T0);
  assert.deepEqual(sum, { total: 5, learned: 4, learning: 2, familiar: 1, mastered: 1, due: 2, weak: 2 });
});
