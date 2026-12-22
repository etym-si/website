// Pure character-tile phrase assembly logic (zero DOM imports).
// Turns every validated contextual reading phrase into an interactive word-bank puzzle.
import type { ReadingExample } from '../shared/bundle-types.ts';

export interface PhraseTile {
  id: string;
  char: string;
  pinyin: string;
  isTarget: boolean;
  isDistractor: boolean;
}

export interface PhrasePuzzle {
  targetKey: string;
  targetChar: string;
  expected: string[];
  pinyin: string[];
  en: string;
  tiles: PhraseTile[];
}

export interface DistractorCandidate {
  char: string;
  pinyin: string;
}

/** Deterministic Fisher-Yates shuffle that avoids returning the already-solved order when possible. */
function shuffleBank<T>(items: readonly T[], rng: () => number, isSolved: (arr: T[]) => boolean): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (out.length >= 2 && isSolved(out)) {
    out.push(out.shift()!);
  }
  return out;
}

/**
 * Build an interactive character-tile phrase puzzle from a validated ReadingExample.
 * Returns null if the example has fewer than 2 characters or misaligned pinyin.
 */
export function buildPhrasePuzzle(
  targetKey: string,
  targetChar: string,
  example: ReadingExample | undefined,
  script: 'Hans' | 'Hant',
  distractors: readonly DistractorCandidate[],
  opts: { distractorCount?: number; rng?: () => number } = {},
): PhrasePuzzle | null {
  if (!example) return null;
  const expected = [...example[script]];
  const pinyin = example.pinyin.trim().split(/\s+/);
  if (expected.length < 2 || expected.length !== pinyin.length) return null;

  const phraseSet = new Set(expected);
  const tiles: PhraseTile[] = expected.map((ch, idx) => ({
    id: `p-${idx}`,
    char: ch,
    pinyin: pinyin[idx],
    isTarget: ch === targetChar,
    isDistractor: false,
  }));

  const maxDistractors = opts.distractorCount ?? (expected.length <= 3 ? 2 : 1);
  const usedDistractors = new Set<string>();
  let dIdx = 0;
  for (const cand of distractors) {
    if (dIdx >= maxDistractors) break;
    if (!cand.char || phraseSet.has(cand.char) || usedDistractors.has(cand.char)) continue;
    usedDistractors.add(cand.char);
    tiles.push({
      id: `d-${dIdx}`,
      char: cand.char,
      pinyin: cand.pinyin,
      isTarget: false,
      isDistractor: true,
    });
    dIdx++;
  }

  const rng = opts.rng ?? Math.random;
  const shuffled = shuffleBank(tiles, rng, (arr) =>
    arr.slice(0, expected.length).every((t, i) => t.char === expected[i]),
  );

  return {
    targetKey,
    targetChar,
    expected,
    pinyin,
    en: example.en,
    tiles: shuffled,
  };
}

/** Check whether the placed tiles match the expected phrase character-for-character. */
export function checkPhraseAnswer(placed: readonly Pick<PhraseTile, 'char'>[], expected: readonly string[]): boolean {
  if (placed.length !== expected.length) return false;
  return placed.every((t, i) => t.char === expected[i]);
}
