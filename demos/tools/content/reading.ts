import { z } from 'zod';
import { reportZod, type Diags } from './diagnostics.ts';
import type { ContentSet, SystemDoc } from './load.ts';
import { readYaml } from './yaml.ts';

const line = z.string().regex(/^\p{Script=Han}{2,8}$/u);
const pinyinLine = z.string().regex(/^[a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+(?: [a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+)+$/u);
const examples = z.record(z.string(), z.tuple([
  line, line, pinyinLine, z.string().trim().min(1),
]));

/** The same slot must be a valid cloze in both scripts, with the taught reading. */
export function loadExamples(files: string[], han: SystemDoc, diags: Diags): void {
  for (const file of files) {
    const y = readYaml(file, diags);
    if (!y) continue;
    const parsed = examples.safeParse(y.data);
    if (!parsed.success) { reportZod(diags, y, parsed.error); continue; }
    for (const [id, [Hans, Hant, pinyin, en]] of Object.entries(parsed.data)) {
      const sign = han.signs.get(id);
      if (!sign || sign.example) {
        diags.error(y, [id], sign ? 'duplicate reading example' : 'unknown sign');
        continue;
      }
      const example = { Hans, Hant, pinyin, en };
      const syllables = pinyin.split(' ');
      const slot = [...Hans].indexOf(sign.data.text.Hans);
      for (const script of ['Hans', 'Hant'] as const) {
        const glyph = sign.data.text[script];
        const chars = [...example[script]];
        if (slot < 0 || chars.indexOf(glyph) !== slot || chars.lastIndexOf(glyph) !== slot ||
            chars.length !== syllables.length || syllables[slot] !== sign.data.readings.pinyin) {
          diags.error(y, [id], `align ${script} and pinyin with one occurrence of ${glyph} (${sign.data.readings.pinyin})`);
        }
      }
      sign.example = example;
    }
  }
}

const sentence = z.string().regex(/^[\p{Script=Han}，。？！]+$/u);
const nonempty = z.string().trim().min(1);
const passages = z.record(z.string().regex(/^[a-z0-9-]+\/\d+$/), z.tuple([
  sentence, sentence, pinyinLine, nonempty, nonempty, nonempty, nonempty, nonempty,
]));

/** A transfer check must draw on this unit, not an arbitrary character in the course. */
export function loadPassages(files: string[], content: ContentSet, han: SystemDoc, diags: Diags): void {
  for (const file of files) {
    const y = readYaml(file, diags);
    if (!y) continue;
    const parsed = passages.safeParse(y.data);
    if (!parsed.success) { reportZod(diags, y, parsed.error); continue; }
    for (const [id, [Hans, Hant, pinyin, en, ask, askHans, askHant, target]] of Object.entries(parsed.data)) {
      const [collection, index] = id.split('/');
      const coll = content.collections.get(collection);
      const n = Number(index);
      const unit = coll?.data.units.find((u, i) => (u.n ?? i + 1) === n);
      const sign = han.signs.get(target);
      if (!coll || !sign || !unit?.signs.includes(target) || coll.passages?.has(n)) {
        diags.error(y, [id], 'unknown unit or target, or duplicate passage');
        continue;
      }
      const syllables = pinyin.split(' ');
      const passage = { Hans, Hant, pinyin, en, ask, askHans, askHant, answer: sign.key };
      for (const script of ['Hans', 'Hant'] as const) {
        const glyph = sign.data.text[script];
        const chars = [...passage[script]].filter((c) => /\p{Script=Han}/u.test(c));
        const used = unit.signs.filter((k) => chars.includes(han.signs.get(k)?.data.text[script] ?? ''));
        if (used.length < 2 || chars.length !== syllables.length || syllables[chars.indexOf(glyph)] !== sign.data.readings.pinyin) {
          diags.error(y, [id], `use two unit signs in ${script} and align pinyin with the taught reading of ${glyph}`);
        }
      }
      (coll.passages ??= new Map()).set(n, passage);
    }
  }
}
