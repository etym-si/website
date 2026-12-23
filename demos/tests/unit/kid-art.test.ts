import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A bitmap embedded in SVG still pixelates when enlarged. Check the source, not just its extension.
for (const name of ['valley-flight', 'stickers', 'trail']) {
  test(`Kids ${name} is a self-contained scalable drawing`, () => {
    const source = readFileSync(new URL(`../../src/art/${name}.svg`, import.meta.url), 'utf8');
    assert.match(source, /<svg\b[^>]*\bviewBox="0 0 \d+ \d+"/);
    assert.match(source, /<path\b/);
    assert.doesNotMatch(source, /<(?:image|feImage|script|foreignObject)\b|data:image|\bhref="(?!#)/i);
    const ids = new Set(Array.from(source.matchAll(/\bid="([^"]+)"/g), match => match[1]));
    for (const [, target] of source.matchAll(/(?:href="#|url\(#)([\w.-]+)/g)) {
      assert.ok(ids.has(target), `missing vector reference: ${target}`);
    }
  });
}
