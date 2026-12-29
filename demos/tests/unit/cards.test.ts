import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leftovers } from '../../tools/compile/template.ts';
import { matchCatalogue, namesNote, resolveSignCards } from '../../tools/compile/cards.ts';
import { signTimeline } from '../../tools/compile/timeline.ts';
import { realContent } from '../helpers/content.ts';

const content = realContent();
const han = content.systems.get('han')!;
const url = (id: string) => `data/photos/${id}.jpg`;
const cards = (ch: string) => { const s = han.signs.get(ch)!; return resolveSignCards(content, han, s, url, signTimeline(han, s)); };

test('aliases name a note by prefix or by whole token', () => {
  assert.ok(namesNote('大盂鼎', '大盂鼎 (early Western Zhou); taken from 雩'));
  assert.ok(namesNote('合6057', '菁1.1 合6057 賓組'));
  assert.ok(!namesNote('合6057', '合60571'));
});

test('rule order picks the honest card kind', () => {
  const kind = (ch: string, stage: string, i = 0) => cards(ch)[stage]?.[i]?.kind;
  assert.equal(kind('田', 'oracle'), 'exact');      // traced from Heji 6057 (artifact alias)
  assert.equal(kind('日', 'oracle'), 'appears');    // two oracle bones with documented occurrences
  assert.equal(kind('刀', 'oracle'), 'example');    // Heji 22474 (catalogue source, no photo of it)
  assert.equal(kind('子', 'oracle'), 'example');    // other catalogue note (stage example with when.note)
  assert.equal(kind('雨', 'bronze'), 'exact');      // Da Yu ding
  assert.equal(kind('马', 'bronze'), 'appears');    // circled on the Da Yu rubbing, traced from 彔伯
  assert.equal(kind('日', 'bronze'), 'example');    // Shi Hu gui (vessel entry)
  assert.equal(kind('水', 'clerical'), 'appears');  // visible on silk, with the slip still named in the provenance
  assert.equal(kind('田', 'clerical'), 'appears');  // 田獵 on the silk manuscript
  assert.equal(kind('草', 'seal', 1), 'book');      // Shuowen, second seal form
  assert.equal(kind('鸟', 'regular'), 'appears');      // Thousand Character Classic line
  assert.equal(kind('舍', 'regular'), 'appears');   // circled on Zhiyong's page
  assert.equal(kind('马', 'regular'), undefined); // no unrelated page
  assert.equal(cards('马').picture, undefined);
  assert.equal(cards('马').simplified, undefined);
});

test('cards carry the vessel name into the traced-from sentence and identify the printed traditional form', () => {
  assert.match(cards('马').bronze[0]!.text.en, /^Our 马 glyph was traced from the lid of Lord Lu’s gui \(彔伯\)\. You can also spot 马/);
  assert.match(cards('鸟').regular[0]!.marks![0].label!['zh-Hant'], /鳥官人皇/);
});

test('no placeholder is ever left in a compiled card', () => {
  for (const s of han.signs.values()) {
    for (const list of Object.values(resolveSignCards(content, han, s, url, signTimeline(han, s)))) {
      for (const c of list) {
        if (!c) continue;
        const markTexts = c.marks?.flatMap((m) => (m.label ? Object.values(m.label) : [])) ?? [];
        for (const t of [...Object.values(c.title), ...Object.values(c.text), ...markTexts]) {
          assert.deepEqual(leftovers(t), [], `${s.key}: ${t}`);
        }
      }
    }
  }
});

test('two catalogues matching one note is an error; literal overrides win', () => {
  const heji = content.sources.get('heji')!;
  content.sources.set('heji-copy', { ...heji, data: { ...heji.data, id: 'heji-copy' } });
  try {
    assert.throws(() => matchCatalogue(content, 'han.oracle', '甲3085 合22474 子組'), /matches more than one han\.oracle source: heji, heji-copy/);
  } finally {
    content.sources.delete('heji-copy');
  }
  const 马 = han.signs.get('马')!;
  const saved = 马.data.cards;
  马.data.cards = { regular: { kind: 'book', artifact: 'zhiyong', title: { en: 'T' }, text: { en: 'Override for {sign}' } } };
  try {
    assert.equal(resolveSignCards(content, han, 马, url, ['regular']).regular[0]!.text['zh-Hant'], 'Override for 马');
  } finally {
    马.data.cards = saved;
  }
});

test('the gate is below 參 on the Hu rubbing, not in the upper-left column', () => {
  const gate = cards('门').bronze[0]!;
  const m = gate.marks![0];
  assert.equal(gate.img.file, url('hu-ding-rubbing'));
  assert.ok(Math.abs((m.x + m.w / 2) * gate.img.w - 390) < 2);
  assert.ok(Math.abs((m.y + m.h / 2) * gate.img.h - 600) < 2);
});

test('sun references use independent evidence and never attach a circle to a generic photo', () => {
  const sun = cards('日');
  assert.ok(sun.oracle[0]?.marks?.length);
  assert.ok(sun.seal[0]?.marks?.length);
  assert.equal(sun.seal[0]?.source, 's04780');
  assert.ok(sun.regular.filter(a => a?.marks?.length).length >= 2);
  assert.equal(new Set(sun.regular.map(a => a?.img.file)).size, sun.regular.length);
  assert.equal(sun.bronze[0]?.marks, undefined);
});

test('each highlighted character has a real, stage-matched location, including the new manuscript spreads', () => {
  const markedSigns = new Set<string>();
  const markedPhotos = new Set<string>();
  for (const s of han.signs.values()) {
    const stages = cards(s.data.id);
    for (const [stage, list] of Object.entries(stages)) {
      for (const c of list) {
        if (!c) continue;
        if (!c.marks?.length) {
          for (const text of Object.values(c.text)) assert.doesNotMatch(text, /red circle|circled in red|红圈|紅圈/);
          continue;
        }
        assert.ok(['exact', 'appears'].includes(c.kind));
        const doc = [...content.artifacts.values()].find(a => url(a.data.id) === c.img.file)!;
        assert.equal(doc.data.stage, `han.${stage}`);
        const occ = doc.data.occurrences?.find(o => o.sign === s.key);
        assert.deepEqual(c.marks.map(m => [m.x, m.y, m.w, m.h]), occ?.marks?.map(m => m.box));
        markedSigns.add(s.key);
        markedPhotos.add(c.img.file);
      }
    }
  }
  for (const id of content.collections.get('film-36')!.data.units.flatMap(u => u.signs)) {
    assert.ok(markedSigns.has(`han/${id}`), `missing annotated source for ${id}`);
  }
  assert.ok(markedSigns.size >= 280, `${markedSigns.size} signs`);
  assert.ok(markedPhotos.size >= 50, `${markedPhotos.size} distinct pages or objects`);
});

test('Shuowen 豕 and 象 cite their genuine radical pages, and no card exposes raw scraper notes', () => {
  const pig = cards('豕').seal[0]!;
  assert.equal(pig.img.file, url('seal-pig'));
  assert.match(pig.img.page, /\?page=169$/);
  const elephant = cards('象').seal[0]!;
  assert.equal(elephant.img.file, url('seal-elephant'));
  assert.match(elephant.img.page, /\?page=180$/);
  assert.equal(cards('王').seal[0]!.source, 's00099');
  assert.equal(cards('视').oracle[0]!.source, 'J20963');
  assert.equal(cards('升').oracle[0]!.source, 'B19526');
  assert.match(cards('鸟').regular[0]!.text['zh-Hant'], /\{shown\}/);
  for (const s of han.signs.values()) {
    for (const list of Object.values(cards(s.data.id))) {
      for (const c of list) {
        if (!c?.source) continue;
        assert.doesNotMatch(c.source, /^(?:From\b|[A-Za-z]$|Taken from bronze script)/i, `${s.key}: ${c.source}`);
      }
    }
  }
});
