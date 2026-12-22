// Pure Pinyin normalization, tone-mark generation, tone distractor creation, and search matching.
// Zero DOM imports so unit tests can import directly.
import type { SignSummary } from '../shared/bundle-types.ts';

const TONE_TABLE: Record<string, [string, 1 | 2 | 3 | 4]> = {
  ā: ['a', 1], á: ['a', 2], ǎ: ['a', 3], à: ['a', 4],
  ē: ['e', 1], é: ['e', 2], ě: ['e', 3], è: ['e', 4],
  ī: ['i', 1], í: ['i', 2], ǐ: ['i', 3], ì: ['i', 4],
  ō: ['o', 1], ó: ['o', 2], ǒ: ['o', 3], ò: ['o', 4],
  ū: ['u', 1], ú: ['u', 2], ǔ: ['u', 3], ù: ['u', 4],
  ǖ: ['ü', 1], ǘ: ['ü', 2], ǚ: ['ü', 3], ǜ: ['ü', 4],
};

const MARK_FOR: Record<string, readonly [string, string, string, string]> = {
  a: ['ā', 'á', 'ǎ', 'à'],
  e: ['ē', 'é', 'ě', 'è'],
  i: ['ī', 'í', 'ǐ', 'ì'],
  o: ['ō', 'ó', 'ǒ', 'ò'],
  u: ['ū', 'ú', 'ǔ', 'ù'],
  ü: ['ǖ', 'ǘ', 'ǚ', 'ǜ'],
};

/** Remove tone marks and lowercase (mapping ü → u as well for easy Latin keyboard search). */
export function stripPinyinTones(input: string): string {
  let out = '';
  for (const ch of input.toLowerCase()) {
    const hit = TONE_TABLE[ch];
    if (hit) out += hit[0] === 'ü' ? 'u' : hit[0];
    else if (ch === 'ü' || ch === 'v') out += 'u';
    else out += ch;
  }
  return out;
}

/** Parse a single Pinyin syllable into its plain letters (keeping ü) and tone number (1..4 or 5 neutral). */
export function parsePinyinTone(syllable: string): { base: string; tone: 1 | 2 | 3 | 4 | 5 } {
  let base = '';
  let tone: 1 | 2 | 3 | 4 | 5 = 5;
  for (const ch of syllable.trim().toLowerCase()) {
    const hit = TONE_TABLE[ch];
    if (hit) {
      base += hit[0];
      tone = hit[1];
    } else {
      base += ch;
    }
  }
  return { base, tone };
}

/** Apply a tone mark (1..4) to a plain Pinyin syllable following standard Hanyu Pinyin placement rules. */
export function applyPinyinTone(plainSyllable: string, tone: 1 | 2 | 3 | 4): string {
  const s = plainSyllable.toLowerCase();
  const pickIndex = (): number => {
    const a = s.indexOf('a');
    if (a >= 0) return a;
    const e = s.indexOf('e');
    if (e >= 0) return e;
    const ou = s.indexOf('ou');
    if (ou >= 0) return ou;
    for (let i = s.length - 1; i >= 0; i--) {
      if (MARK_FOR[s[i]]) return i;
    }
    return -1;
  };
  const idx = pickIndex();
  if (idx < 0) return s;
  const vowel = s[idx];
  const marked = MARK_FOR[vowel]?.[tone - 1];
  if (!marked) return s;
  return s.slice(0, idx) + marked + s.slice(idx + 1);
}

/**
 * Build smart Pinyin quiz options for a target reading:
 * includes up to 2 different-tone variants of the SAME syllable (to train tone discrimination!)
 * plus distinct readings from `pool`, returning up to `count` unique strings (always including target).
 */
export function buildPinyinOptions(targetReading: string, pool: readonly string[], count = 4): string[] {
  const target = targetReading.trim();
  if (!target) return [];
  const opts: string[] = [target];
  const seen = new Set<string>([target.toLowerCase()]);

  // Generate 1-2 tone-minimal-pair distractors for single-syllable Pinyin
  if (/^[a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+$/i.test(target)) {
    const { base, tone } = parsePinyinTone(target);
    const otherTones: (1 | 2 | 3 | 4)[] = ([1, 2, 3, 4] as const).filter((t) => t !== tone);
    // Prefer visually/acoustically confusable tone pairs (2 vs 3, 1 vs 4)
    const ordered =
      tone === 3 ? [2, 4, 1] as const
      : tone === 2 ? [3, 1, 4] as const
      : tone === 1 ? [4, 2, 3] as const
      : tone === 4 ? [1, 3, 2] as const
      : otherTones;
    let addedTones = 0;
    for (const t of ordered) {
      if (addedTones >= 2 || opts.length >= count) break;
      const cand = applyPinyinTone(base, t);
      if (cand && !seen.has(cand.toLowerCase())) {
        seen.add(cand.toLowerCase());
        opts.push(cand);
        addedTones++;
      }
    }
  }

  for (const r of pool) {
    if (opts.length >= count) break;
    const clean = r.trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    opts.push(clean);
  }
  return opts;
}

/** Check whether a SignSummary matches a free-text user search query (char, pinyin, tone-number pinyin, meaning, or component). */
export function matchesSignQuery(
  sign: Pick<SignSummary, 'id' | 'text' | 'reading' | 'meaning' | 'parts' | 'originType'>,
  rawQuery: string,
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  // Direct character or composite ID match
  if (sign.id.toLowerCase().includes(q)) return true;
  for (const ch of Object.values(sign.text)) {
    if (ch.toLowerCase().includes(q)) return true;
  }

  // Component/radical character match
  if (sign.parts?.some((p) => p === rawQuery.trim())) return true;

  // Reading match: exact, tone-stripped, or numbered tone (e.g. "ma3" matches "mǎ")
  const readingLower = sign.reading.toLowerCase();
  if (readingLower.includes(q)) return true;
  const plainReading = stripPinyinTones(sign.reading);
  const plainQ = stripPinyinTones(q);
  if (plainQ && plainReading.startsWith(plainQ)) return true;
  const numbered = /^([a-zü]+)([1-5])$/i.exec(q);
  if (numbered) {
    const parsed = parsePinyinTone(sign.reading);
    if (stripPinyinTones(parsed.base) === stripPinyinTones(numbered[1]) && String(parsed.tone) === numbered[2]) {
      return true;
    }
  }

  // Meaning match in any locale
  for (const m of Object.values(sign.meaning)) {
    if (m.toLowerCase().includes(q)) return true;
  }

  return false;
}

/** Exact single-syllable recall, unlike forgiving search: lü and lu are distinct. */
export function matchesReading(input: string, reading: string): boolean {
  const value = input.trim().toLowerCase().normalize('NFC').replace('u:', 'ü').replace('v', 'ü');
  const expected = reading.trim().toLowerCase().normalize('NFC');
  const { base, tone } = parsePinyinTone(expected);
  return !!expected && (value === expected || value === `${base}${tone}`);
}
