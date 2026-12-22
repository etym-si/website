import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  adjacentSentenceHanIndex,
  parsePassageTokens,
  passageSentences,
  readAloudPlaybackRate,
  readAloudStepDelay,
} from '../../src/read-aloud.ts';
import {
  buildFamilyInferenceQuestions,
  buildFamilyQuestRound,
  buildRadicalFamilies,
} from '../../src/radical-families.ts';
import { buildComponentRounds } from '../../src/components-game.ts';
import { parseProgress } from '../../src/progress-migrate.ts';
import { readCollectionSlice } from '../../tools/compile/pack-shards.ts';
import { compileSite } from '../../tools/compile/site.ts';
import { Diags } from '../../tools/content/diagnostics.ts';
import { MEDIA_DIR } from '../../tools/paths.ts';
import { realContent } from '../helpers/content.ts';

const site = compileSite(realContent(), { mediaDir: MEDIA_DIR, strict: true }, new Diags());
const first500Ref = site.catalog.collections.find((c) => c.id === 'first-500')!;
const first500 = readCollectionSlice(site.files, first500Ref);

test('Read-Aloud tokenizer aligns every Han character and sentence across all real first-500 unit passages', () => {
  const passages = first500.units.map((u) => u.passage).filter((p): p is NonNullable<typeof p> => !!p);
  assert.ok(passages.length >= 60);

  for (const p of passages) {
    const tokens = parsePassageTokens(p.Hans, p.pinyin);
    const hanTokens = tokens.filter((tk) => tk.kind === 'han');
    assert.ok(hanTokens.length > 0);
    for (const tk of hanTokens) {
      assert.ok(tk.syllable.length > 0, `missing syllable for ${tk.text} in "${p.Hans}"`);
    }
    const sentences = passageSentences(tokens);
    assert.ok(sentences.length >= 1);
  }

  // Multi-sentence stepping
  const multi = parsePassageTokens('大树下有两个人。树上有三只鸟。', 'dà shù xià yǒu liǎng ge rén shù shàng yǒu sān zhī niǎo');
  const sents = passageSentences(multi);
  assert.equal(sents.length, 2);
  assert.equal(sents[0].startHanIndex, 0);
  assert.equal(sents[1].startHanIndex, 7);
  assert.equal(adjacentSentenceHanIndex(sents, 0, 1), 7);
  assert.equal(adjacentSentenceHanIndex(sents, 7, 1), null);
  assert.equal(adjacentSentenceHanIndex(sents, 9, -1), 7);
  assert.equal(adjacentSentenceHanIndex(sents, 7, -1), 0);
  assert.equal(adjacentSentenceHanIndex(sents, 0, -1), null);

  // Single-sentence comma-separated passage splits into 2 navigable clauses
  const commaPassage = parsePassageTokens('大树下有两个人，树上有三只鸟。', 'dà shù xià yǒu liǎng ge rén shù shàng yǒu sān zhī niǎo');
  const clauses = passageSentences(commaPassage);
  assert.equal(clauses.length, 2);
  assert.equal(adjacentSentenceHanIndex(clauses, 0, 1), 7);
  assert.equal(adjacentSentenceHanIndex(clauses, 7, -1), 0);

  // Pace timing
  assert.ok(readAloudPlaybackRate('slow') < readAloudPlaybackRate('normal'));
  assert.ok(readAloudStepDelay('slow', '。') > readAloudStepDelay('normal', '。'));
  assert.ok(readAloudStepDelay('normal', '。') > readAloudStepDelay('normal', '，'));
  assert.ok(readAloudStepDelay('normal', '，') > readAloudStepDelay('normal', ''));
});

test('Semantic-Radical & Phonetic Families merge real variant forms cleanly across first-500', () => {
  const families = buildRadicalFamilies(first500, {}, ['water']);
  assert.ok(families.length >= 12, `expected >= 12 families, got ${families.length}`);

  const water = families.find((f) => f.id === 'water');
  assert.ok(water, 'water family should exist');
  assert.equal(water.questDone, true);
  // Merges both 水 and 氵 members
  assert.ok(water.members.length >= 10, `expected >= 10 water members, got ${water.members.length}`);
  assert.ok(water.members.some((k) => first500.signs[k].parts?.includes('水')));
  assert.ok(water.members.some((k) => first500.signs[k].parts?.includes('氵')));

  const heart = families.find((f) => f.id === 'heart');
  assert.ok(heart && heart.members.length >= 10, 'heart family merges 心 + 忄');

  const qing = families.find((f) => f.id === 'qing');
  assert.ok(qing && qing.kind === 'phonetic' && qing.members.length >= 4, 'phonetic 青 family exists');

  // Targeted Stage 2 Component Detective round excludes ALL radical variants from distractors
  // and keeps visual targets transparent for the active script (e.g. excludes 凉/爱/电 in Hans)
  for (const fam of families) {
    for (const script of ['Hans', 'Hant'] as const) {
      const round = buildFamilyQuestRound(first500, fam, () => 0.35, script);
      assert.ok(round, `round missing for ${fam.id} (${script})`);
      assert.equal(round.options.length, 6, fam.id);
      assert.equal(new Set(round.options).size, 6, fam.id);
      const targetSet = new Set(round.targets);
      const varSet = new Set(fam.variants);
      const excluded = new Set([
        ...(fam.spotExclude ?? []),
        ...((script === 'Hans' ? fam.spotExcludeHans : fam.spotExcludeHant) ?? []),
      ]);
      for (const tk of round.targets) {
        assert.ok(fam.members.includes(tk));
        assert.ok(!excluded.has(tk), `${tk} should be excluded from ${fam.id} visual spotting in ${script}`);
      }
      for (const dk of round.options.filter((k) => !targetSet.has(k))) {
        assert.ok(!fam.members.includes(dk), `${dk} must not belong to ${fam.id}`);
        assert.ok(!first500.signs[dk].parts?.some((p) => varSet.has(p)), `distractor ${dk} leaks variant of ${fam.id}`);
      }
    }

    // Stage 3 Radical Inference questions pull 3 distinct out-of-family distractors
    const qs = buildFamilyInferenceQuestions(first500, fam, 3, () => 0.4);
    assert.equal(qs.length, 3, fam.id);
    for (const q of qs) {
      assert.equal(q.optionKeys.length, 4);
      assert.ok(q.optionKeys.includes(q.targetKey));
      assert.equal(new Set(q.optionKeys).size, 4);
      const meanings = new Set(q.optionKeys.map((k) => first500.signs[k].meaning.en.toLowerCase()));
      assert.equal(meanings.size, 4, `meanings must be distinct in ${fam.id}`);
    }
  }
});

test('parseProgress validates and deduplicates habit.radicalQuests while preserving legacy compatibility', () => {
  const raw = JSON.stringify({
    v: 3,
    xp: 45,
    streak: 2,
    lastDay: '2026-12-21',
    done: {},
    stickers: [],
    cards: {},
    daily: { date: '2026-12-21', reviewed: 3, learned: 2 },
    habit: {
      freezes: 1,
      questDate: '2026-12-21',
      lessonsToday: 1,
      tracedToday: 0,
      bestComboToday: 3,
      questBonusClaimed: false,
      radicalQuests: ['water', 'wood', 'water', 'INVALID/SLUG', '<script>'],
    },
  });
  const parsed = parseProgress(raw, null, { system: 'han', collection: 'first-500' });
  assert.deepEqual(parsed.habit?.radicalQuests, ['water', 'wood']);
});


test('Visual spotting uses the displayed script in both family quests and standalone review', () => {
  const families = buildRadicalFamilies(first500);
  for (const [id, glyph, hidden, script] of [
    ['rain', '雨', '电', 'Hans'], ['heart', '心', '爱', 'Hans'], ['water', '氵', '凉', 'Hans'],
    ['eye', '目', '见', 'Hans'], ['mouth', '口', '听', 'Hant'], ['sun', '日', '习', 'Hant'],
  ] as const) {
    const family = families.find(f => f.id === id)!;
    const key = 'han/' + hidden;
    assert.ok(family.members.includes(key));
    const familyRound = buildFamilyQuestRound(first500, family, () => 0, script)!;
    assert.ok(!familyRound.options.includes(key), key + ' in family spotting');
    const review = buildComponentRounds(first500, {script, preferredKeys: [key], maxRounds: 100});
    const round = review.find(r => r.part === glyph)!;
    assert.ok(round && !round.options.includes(key), key + ' in standalone spotting');
  }
  const rain = families.find(f => f.id === 'rain')!;
  assert.ok(buildFamilyQuestRound(first500, rain, () => 0.99, 'Hant')!.targets.includes('han/电'));
});
