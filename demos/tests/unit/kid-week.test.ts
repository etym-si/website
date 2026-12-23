import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kidActivity, kidDefaults, kidPreferences, kidWeek, practiceDays } from '../../src/kid-week.ts';
import { parseProgress } from '../../src/progress-migrate.ts';

const course = { han: true, hasCards: true, resume: false, hasLesson: true };
const saturday = '2026-03-07';
const monday = '2026-03-09';
const wednesday = '2026-03-11';
const friday = '2026-03-13';

test('four flexible practice days: a class, tones, reading, recall, then a fresh week', () => {
  const history: string[] = [];
  for (const [date, expected] of [[saturday, 'lesson'], [monday, 'tones'], [wednesday, 'reading'], [friday, 'quiz']]) {
    const week = kidWeek(date, history, kidDefaults);
    assert.equal(kidActivity(week, course), expected);
    assert.equal(week.count, history.length);
    history.push(date);
    const after = kidWeek(date, [...history, date], kidDefaults);
    assert.equal(after.count, history.length);
    assert.equal(kidActivity(after, course), 'free');
    assert.equal(after.days.find(day => day.today)?.complete, true);
  }
  assert.equal(kidWeek(friday, history, kidDefaults).goalMet, true);
  const next = kidWeek('2026-03-14', history, kidDefaults);
  assert.equal(next.count, 0);
  assert.equal(kidActivity(next, course), 'lesson');
});

test('shorter weeks keep reading, respect the start day and never force an empty review', () => {
  const history = [saturday, monday];
  const week = kidWeek(wednesday, history, kidPreferences(2, 1));
  assert.equal(week.count, 1);
  assert.equal(kidActivity(week, course), 'reading');
  assert.equal(kidActivity(week, { ...course, hasCards: false }), 'lesson');
  assert.equal(kidActivity(week, { ...course, resume: true }), 'lesson');
  assert.equal(kidActivity(week, { ...course, han: false }), 'quiz');
  assert.equal(kidActivity(kidWeek(wednesday, history, kidPreferences(3, 6)), course), 'reading');
  const met = kidWeek(wednesday, history, kidPreferences(2, 6));
  assert.equal(met.goalMet, true);
  assert.equal(kidActivity(met, course), 'free');
  assert.equal(kidActivity(met, { ...course, resume: true }), 'lesson');
  assert.equal(kidActivity(kidWeek(saturday, [], kidDefaults), { ...course, hasLesson: false }), 'quiz');
});

test('local day keys survive year changes, ignore impossible, duplicate, expired and future dates', () => {
  assert.deepEqual(kidPreferences('2', -1), { weekStart: 6, kidGoal: 4 });
  assert.deepEqual(practiceDays(['2026-02-29', '2026-02-28', '2026-03-01'], '2026-03-01'), ['2026-02-28', '2026-03-01']);
  const raw = JSON.stringify({ v: 3, kidDays: [null, 1, '2025-12-24', '2025-12-31', '2025-12-31', '2026-01-02', 'bad'] });
  const saved = parseProgress(raw, null, { system: 'han', collection: 'film-36' }, new Date(2026, 0, 1, 12).getTime());
  assert.deepEqual(saved.kidDays, ['2025-12-31']);
  assert.equal(kidWeek('2026-01-01', saved.kidDays, kidDefaults).count, 1);
});
