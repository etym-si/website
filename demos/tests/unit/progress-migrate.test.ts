import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshProgress, parseProgress } from '../../src/progress-migrate.ts';

const d = { system: 'han', collection: 'film-36' };
const NOW = 1_700_000_000_000;

test('v1 progress is migrated to v3: lesson ids gain collection, stickers gain system and initial SRS cards', () => {
  const v1 = JSON.stringify({ v: 1, xp: 45, streak: 2, lastDay: '2026-10-24', done: { 'u1-l1': 3, 'u1-l2': 2, bogus: 3, 'u1-l3': 9 }, stickers: ['日', '山', 7, 'x/y/z'] });
  const res = parseProgress(null, v1, d, NOW);
  assert.equal(res.v, 3);
  assert.equal(res.xp, 45);
  assert.equal(res.streak, 2);
  assert.equal(res.lastDay, '2026-10-24');
  assert.deepEqual(res.done, { 'film-36/u1-l1': 3, 'film-36/u1-l2': 2 });
  assert.deepEqual(res.stickers, ['han/日', 'han/山']);
  assert.equal(res.cards['han/日'].box, 1);
  assert.equal(res.cards['han/山'].dueAt, NOW);
});

test('v2 wins over v1 and migrates to v3 with validated SRS cards', () => {
  const v2 = JSON.stringify({ v: 2, xp: 10, streak: 1, lastDay: null, done: { 'film-36/u2-review': 1 }, stickers: ['han/后-後', 'egyptian/G17'] });
  const res = parseProgress(v2, JSON.stringify({ v: 1, xp: 99 }), d, NOW);
  assert.equal(res.v, 3);
  assert.equal(res.xp, 10);
  assert.deepEqual(res.done, { 'film-36/u2-review': 1 });
  assert.deepEqual(res.stickers, ['han/后-後', 'egyptian/G17']);
  assert.ok(res.cards['han/后-後']);
  assert.ok(res.cards['egyptian/G17']);
});

test('v3 preserves validated cards and daily progress while clamping corrupt values', () => {
  const v3 = JSON.stringify({
    v: 3,
    xp: 120,
    streak: 4,
    lastDay: '2026-12-20',
    done: { 'first-500/u1-l1': 3 },
    stickers: ['han/人'],
    cards: {
      'han/人': { box: 3, ease: 2.6, intervalDays: 7, dueAt: NOW + 1000, seen: 5, correct: 4, lapses: 1, lastReviewedAt: NOW },
      'han/好': { box: 99, ease: 0.1, intervalDays: 9999, dueAt: NOW, seen: 2, correct: 99, lapses: 0, lastReviewedAt: null },
      'invalid key': { box: 1 },
    },
    daily: { date: '2026-12-20', reviewed: 8, learned: 2 },
  });
  const res = parseProgress(v3, null, d, NOW);
  assert.equal(res.cards['han/人'].box, 3);
  assert.equal(res.cards['han/人'].intervalDays, 7);
  assert.equal(res.cards['han/好'].box, 5);
  assert.equal(res.cards['han/好'].ease, 1.3);
  assert.equal(res.cards['han/好'].intervalDays, 365);
  assert.equal(res.cards['han/好'].correct, 2);
  assert.equal(res.cards['invalid key'], undefined);
  assert.deepEqual(res.daily, { date: '2026-12-20', reviewed: 8, learned: 2 });
  assert.ok(res.stickers.includes('han/好'));
});

test('junk is ignored', () => {
  assert.deepEqual(parseProgress('{oops', 'null', d, NOW), freshProgress());
  assert.deepEqual(parseProgress(JSON.stringify({ v: 99 }), null, d, NOW), freshProgress());
  assert.equal(parseProgress(JSON.stringify({ v: 3, xp: -5, streak: 1.5 }), null, d, NOW).xp, 0);
});

test('unfinished lessons restore only valid tasks from the same plan, never arbitrary input', async () => {
  const { lessonSession } = await import('../../src/checkpoint.ts');
  const lesson = 'film-36/u1-l1';
  const exercises = [{ kind: 'meet' as const, chars: ['han/山'] }, { kind: 'reading' as const, chars: ['han/山'] }];
  const session = lessonSession(lesson, exercises);
  session.queue.shift();
  session.misses['han/山'] = 1;
  const checkpoint = session.checkpoint();
  const restore = (raw: unknown) => parseProgress(JSON.stringify({ v: 3, checkpoint: raw }), null, d, NOW).checkpoint;
  assert.deepEqual(lessonSession(lesson, exercises, restore(checkpoint)).queue, [exercises[1]]);
  assert.deepEqual(lessonSession(lesson, exercises.slice(1), restore(checkpoint)).queue, [exercises[1]]);
  for (const remaining of [[], [-1], [1, 1], [null], ['1']]) assert.equal(restore({ ...checkpoint, remaining }), undefined);
  for (const invalid of [{ remaining: [99] }, { misses: { 'han/牛': 9 } }, { lesson: 'film-36/u2-l1' }]) {
    assert.deepEqual(lessonSession(lesson, exercises, restore({ ...checkpoint, ...invalid })).queue, exercises);
  }
});
