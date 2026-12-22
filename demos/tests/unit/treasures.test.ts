import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseProgress } from '../../src/progress-migrate.ts';
import { pictures, treasureHunt, type Album } from '../../src/treasures.ts';
import { realContent } from '../helpers/content.ts';

test('A complete set can be earned on nonconsecutive days, with distinct playable choices', () => {
  const course = realContent().collections.get('film-36')!.data;
  const keys = new Set(course.units.flatMap(unit => unit.signs));
  const album: Album = { earned: [] };
  for (let i = 0; i < pictures.length; i++) {
    const day = new Date(Date.UTC(2026, 11, 25 + 2 * i)).toISOString().slice(0, 10);
    const hunt = treasureHunt(day, album);
    assert.equal(hunt.completed, false);
    assert.ok(!album.earned.includes(hunt.prize));
    assert.equal(hunt.rounds.at(-1)?.target, hunt.prize);
    assert.equal(new Set(hunt.rounds.map(r => r.target)).size, 3);
    for (const { target, choices } of hunt.rounds) {
      assert.equal(new Set(choices).size, 3);
      assert.ok(choices.includes(target));
      for (const ch of choices) assert.ok(keys.has(ch), ch);
    }
    album.earned.push(hunt.prize);
    album.lastHunt = day;
    assert.ok(treasureHunt(day, album).completed);
  }
  assert.equal(album.earned.length, 12);
  assert.ok(pictures.includes(treasureHunt('2027-03-15', album).prize));
});

test('Only valid picture stickers persist, independently of study cards', () => {
  const restored = parseProgress(JSON.stringify({ v: 3, xp: 12,
    album: { earned: ['日', '山', 45, '日', 'wrong'], lastHunt: 'not a day' } }), null,
  { collection: 'film-36', system: 'han' });
  assert.deepEqual(restored.album, { earned: ['日', '山'] });
  assert.deepEqual(restored.cards, {});
  assert.equal(restored.xp, 12);
});
