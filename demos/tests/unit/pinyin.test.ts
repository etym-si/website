import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPinyinTone, buildPinyinOptions, matchesSignQuery, parsePinyinTone, stripPinyinTones } from '../../src/pinyin.ts';

test('stripPinyinTones and parsePinyinTone normalize tones and ü accurately', () => {
  assert.equal(stripPinyinTones('mǎ'), 'ma');
  assert.equal(stripPinyinTones('nǚ'), 'nu');
  assert.equal(stripPinyinTones('xiǎo'), 'xiao');
  assert.deepEqual(parsePinyinTone('mǎ'), { base: 'ma', tone: 3 });
  assert.deepEqual(parsePinyinTone('nǚ'), { base: 'nü', tone: 3 });
  assert.deepEqual(parsePinyinTone('de'), { base: 'de', tone: 5 });
});

test('applyPinyinTone places tone marks by standard Hanyu Pinyin rules', () => {
  assert.equal(applyPinyinTone('ma', 1), 'mā');
  assert.equal(applyPinyinTone('ma', 3), 'mǎ');
  assert.equal(applyPinyinTone('hao', 3), 'hǎo');
  assert.equal(applyPinyinTone('gou', 3), 'gǒu');
  assert.equal(applyPinyinTone('liu', 4), 'liù');
  assert.equal(applyPinyinTone('shui', 3), 'shuǐ');
  assert.equal(applyPinyinTone('nü', 3), 'nǚ');
});

test('buildPinyinOptions generates tone minimal-pair distractors plus pool options', () => {
  const opts = buildPinyinOptions('mǎ', ['rì', 'shān', 'shuǐ', 'mù'], 4);
  assert.equal(opts.length, 4);
  assert.equal(opts[0], 'mǎ');
  assert.equal(new Set(opts).size, 4);
  assert.ok(opts.includes('má') || opts.includes('mà') || opts.includes('mā'), 'includes at least one tone distractor');
});

test('matchesSignQuery matches Simplified, Traditional, tone-free/numbered Pinyin, English/Chinese meaning, and parts', () => {
  const ma = {
    id: '妈',
    text: { Hans: '妈', Hant: '媽' },
    reading: 'mā',
    meaning: { en: 'mom, mother', 'zh-Hans': '妈妈', 'zh-Hant': '媽媽' },
    parts: ['女', '馬'],
    originType: 'phono-semantic',
  };
  assert.equal(matchesSignQuery(ma, '妈'), true);
  assert.equal(matchesSignQuery(ma, '媽'), true);
  assert.equal(matchesSignQuery(ma, 'ma'), true);
  assert.equal(matchesSignQuery(ma, 'mā'), true);
  assert.equal(matchesSignQuery(ma, 'ma1'), true);
  assert.equal(matchesSignQuery(ma, 'ma3'), false);
  assert.equal(matchesSignQuery(ma, 'mother'), true);
  assert.equal(matchesSignQuery(ma, '女'), true);
  assert.equal(matchesSignQuery(ma, 'water'), false);
});

test('typed recall requires an exact tone, allows numbered and decomposed pinyin, and distinguishes ü', async () => {
  const { matchesReading } = await import('../../src/pinyin.ts');
  for (const answer of ['nǚ', ' NǙ ', 'nu:3', 'nv3', 'nü3', 'nu\u0308\u030c']) assert.ok(matchesReading(answer, 'nǚ'), answer);
  for (const answer of ['nu3', 'nü', 'nu', 'nǘ', 'nǚ3', '', 'nǚnǚ']) assert.ok(!matchesReading(answer, 'nǚ'), answer);
  assert.ok(matchesReading('de5', 'de'));
  assert.ok(matchesReading('de', 'de'));
  assert.ok(!matchesReading('de', 'dé'));
});
