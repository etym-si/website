import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseProgress } from '../../src/progress-migrate.ts';
import { isWeak, masteryTier, previewIntervalLabel, scheduleLessonReview, scheduleReview } from '../../src/srs.ts';

const START = 1_700_000_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

test('one lesson miss counts as a lapse; an immediate retry does not clear weak spots', () => {
  const miss = scheduleLessonReview(undefined, 1, START);
  assert.equal(miss.seen, 1);
  assert.equal(miss.correct, 0);
  assert.equal(miss.lapses, 1);
  assert.equal(isWeak(miss), true);
  assert.equal(miss.dueAt, START + 10 * MINUTE);

  const retry = scheduleLessonReview(miss, 0, START + MINUTE);
  assert.deepEqual(retry, { ...miss, seen: 2, correct: 1, lastReviewedAt: START + MINUTE });
  assert.equal(isWeak(retry), true);
  const due = scheduleLessonReview(retry, 0, miss.dueAt);
  assert.equal(due.box, 1);
  assert.equal(due.intervalDays, 1);
});

test('early good and easy attempts count without advancing mastery or postponing review', () => {
  const first = scheduleLessonReview(undefined, 0, START);
  const good = scheduleReview(first, 'good', START + HOUR);
  const easy = scheduleReview(good, 'easy', START + 2 * HOUR);
  assert.deepEqual(easy, { ...first, seen: 3, correct: 3, lastReviewedAt: START + 2 * HOUR });
  assert.equal(masteryTier(easy), 'learning');

  const saved = JSON.stringify({ v: 3, cards: { 'han/日': easy } });
  const restored = parseProgress(saved, null, { system: 'han', collection: 'film-36' }, START + 3 * HOUR);
  const card = restored.cards['han/日'];
  assert.deepEqual(card, easy);
  assert.equal(scheduleReview(card, 'easy', first.dueAt).box, 3);
  assert.equal(scheduleLessonReview(card, 1, first.dueAt - MINUTE).box, 0);
});

test('rating previews show the time remaining before due, then the next interval when due', () => {
  const card = scheduleReview(undefined, 'good', START);
  assert.equal(previewIntervalLabel(card, 'good', 'en', card.dueAt - 2 * HOUR), '2h');
  assert.equal(previewIntervalLabel(card, 'easy', 'zh', card.dueAt - 5 * MINUTE), '5分钟');
  assert.equal(previewIntervalLabel(card, 'easy', 'en', card.dueAt - 1), '<1m');
  assert.equal(previewIntervalLabel(card, 'again', 'en', START + HOUR), '10m');
  assert.equal(previewIntervalLabel(card, 'good', 'en', card.dueAt), '3d');
});
