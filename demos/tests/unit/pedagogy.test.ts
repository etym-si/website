import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildComponentRounds, gradeComponentSelection } from '../../src/components-game.ts';
import { buildPlacementQuestions, recommendStartingPoint } from '../../src/placement.ts';
import { lessonPlan } from '../../src/lesson-plan.ts';
import { readCollectionSlice, readSignSlice } from '../../tools/compile/pack-shards.ts';
import { compileSite } from '../../tools/compile/site.ts';
import { Diags } from '../../tools/content/diagnostics.ts';
import { MEDIA_DIR } from '../../tools/paths.ts';
import { realContent } from '../helpers/content.ts';

const diags = new Diags();
const site = compileSite(realContent(), { mediaDir: MEDIA_DIR, strict: true }, diags);
const first500Ref = site.catalog.collections.find((c) => c.id === 'first-500')!;
const first500 = readCollectionSlice(site.files, first500Ref);

test('Radical Detective builds clean multi-target rounds over the real first-500 corpus', () => {
  const rounds = buildComponentRounds(first500, { preferredKeys: ['han/好', 'han/妈'], maxRounds: 5, boardSize: 6, rng: () => 0.4 });
  assert.equal(rounds.length, 5);
  for (const r of rounds) {
    assert.ok(r.targets.length >= 2 && r.targets.length <= 3, r.part);
    assert.equal(r.options.length, 6, r.part);
    assert.equal(new Set(r.options).size, 6, r.part);
    for (const tk of r.targets) {
      assert.ok(r.options.includes(tk));
      assert.ok(first500.signs[tk].parts?.includes(r.part), `${tk} should contain ${r.part}`);
    }
    const targetSet = new Set(r.targets);
    for (const dk of r.options.filter((k) => !targetSet.has(k))) {
      assert.ok(!first500.signs[dk].parts?.includes(r.part), `distractor ${dk} must not contain ${r.part}`);
    }
  }
});

test('gradeComponentSelection reports exact, missed, and extra selections accurately', () => {
  assert.deepEqual(gradeComponentSelection(['han/好', 'han/妈'], ['han/好', 'han/妈']), {
    exact: true, missed: [], extra: [],
  });
  assert.deepEqual(gradeComponentSelection(['han/好', 'han/山'], ['han/好', 'han/妈']), {
    exact: false, missed: ['han/妈'], extra: ['han/山'],
  });
});

test('Quick Placement Check generates 5 graduated questions and scales starting recommendations', () => {
  const qs = buildPlacementQuestions(first500, { count: 5, rng: () => 0.25 });
  assert.equal(qs.length, 5);
  for (const q of qs) {
    assert.equal(q.optionKeys.length, 4);
    assert.ok(q.optionKeys.includes(q.targetKey));
    assert.equal(new Set(q.optionKeys).size, 4);
  }
  assert.ok(qs[4].unit > qs[0].unit, 'placement questions progress across units');

  const beginner = recommendStartingPoint(first500, qs.map((q) => ({ unit: q.unit, correct: false })), true);
  assert.equal(beginner.useStarter, true);
  assert.equal(beginner.collectionId, 'film-36');

  const mid = recommendStartingPoint(
    first500,
    qs.map((q, i) => ({ unit: q.unit, correct: i < 3 })),
    true,
  );
  assert.equal(mid.useStarter, false);
  assert.equal(mid.collectionId, 'first-500');
  assert.ok(mid.unit >= 10 && mid.unit <= 25, `unexpected mid unit ${mid.unit}`);

  const advanced = recommendStartingPoint(first500, qs.map((q) => ({ unit: q.unit, correct: true })), true);
  assert.ok(advanced.unit > mid.unit);
});

test('Kid-friendly lesson plan includes visual tone picker, phrase tile builder, and tracing for every target character', () => {
  const lesson = first500.lessons.find((l) => l.id === 'first-500/u1-l1')!;
  const bundles = new Map(lesson.signs.map((k) => [k, readSignSlice(site.files, first500.signs[k])] as const));
  const plan = lessonPlan(lesson, bundles, true, () => true, undefined, { kidMode: true });
  const kinds = plan.map((e) => e.kind);
  assert.ok(kinds.includes('tonePick'));
  assert.ok(kinds.includes('phraseBuild'));
  const traced = plan.filter((e) => e.kind === 'trace').map((e) => e.chars[0]);
  assert.deepEqual(traced, lesson.signs, 'every character in kid mode gets guided stroke tracing');
});
