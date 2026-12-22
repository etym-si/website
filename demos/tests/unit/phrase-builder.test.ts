import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPhrasePuzzle, checkPhraseAnswer } from '../../src/phrase-builder.ts';

const SAMPLE = {
  Hans: '三个人',
  Hant: '三個人',
  pinyin: 'sān ge rén',
  en: 'three people',
};

const DISTRACTORS = [
  { char: '大', pinyin: 'dà' },
  { char: '山', pinyin: 'shān' },
  { char: '人', pinyin: 'rén' }, // duplicate of phrase char — must be skipped
  { char: '水', pinyin: 'shuǐ' },
];

test('buildPhrasePuzzle creates scrambled character tiles with unique non-overlapping distractors in Hans and Hant', () => {
  const rng = () => 0.5;
  const pHans = buildPhrasePuzzle('han/人', '人', SAMPLE, 'Hans', DISTRACTORS, { rng });
  assert.ok(pHans);
  assert.deepEqual(pHans.expected, ['三', '个', '人']);
  assert.deepEqual(pHans.pinyin, ['sān', 'ge', 'rén']);
  assert.equal(pHans.tiles.length, 5); // 3 phrase chars + 2 unique distractors
  const distractorChars = pHans.tiles.filter((t) => t.isDistractor).map((t) => t.char);
  assert.deepEqual(distractorChars, ['大', '山']);
  assert.equal(pHans.tiles.filter((t) => t.isTarget).length, 1);

  // Traditional script uses Hant glyphs cleanly
  const pHant = buildPhrasePuzzle('han/人', '人', SAMPLE, 'Hant', DISTRACTORS, { rng });
  assert.ok(pHant);
  assert.deepEqual(pHant.expected, ['三', '個', '人']);

  // Must not start in already-solved order even with an identity RNG
  const identity = buildPhrasePuzzle('han/人', '人', SAMPLE, 'Hans', [], { distractorCount: 0, rng: () => 0.9999 });
  assert.ok(identity);
  assert.equal(checkPhraseAnswer(identity.tiles, identity.expected), false);
});

test('checkPhraseAnswer verifies exact character order and buildPhrasePuzzle rejects invalid examples', () => {
  const p = buildPhrasePuzzle('han/人', '人', SAMPLE, 'Hans', DISTRACTORS, { rng: () => 0.3 })!;
  const correct = p.expected.map((ch) => p.tiles.find((t) => t.char === ch)!);
  assert.equal(checkPhraseAnswer(correct, p.expected), true);
  assert.equal(checkPhraseAnswer([correct[1], correct[0], correct[2]], p.expected), false);
  assert.equal(checkPhraseAnswer(correct.slice(0, 2), p.expected), false);

  assert.equal(buildPhrasePuzzle('han/人', '人', undefined, 'Hans', DISTRACTORS), null);
  assert.equal(
    buildPhrasePuzzle('han/人', '人', { Hans: '人', Hant: '人', pinyin: 'rén', en: 'person' }, 'Hans', DISTRACTORS),
    null,
  );
});
