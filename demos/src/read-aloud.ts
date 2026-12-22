// Pure Read-Aloud passage parser & pacing engine (zero DOM imports for direct Node unit testing).
// Splits Chinese passages into aligned Han character tokens and sentences for synchronized follow-along
// playback and Parent / Teacher step-through shared reading.

export type ReadAloudPace = 'slow' | 'normal' | 'guided';

export interface PassageToken {
  kind: 'han' | 'punct';
  text: string;
  syllable: string;
  hanIndex: number; // 0-based index among Han characters, or -1 for punctuation
  sentenceIndex: number;
  trailingPunct: string; // punctuation immediately following this Han character (for natural pauses)
}

export interface PassageSentence {
  index: number;
  text: string;
  startHanIndex: number;
  endHanIndex: number; // inclusive
  hanIndices: number[];
}

const SENTENCE_END = /[。！？!?]/;
const CLAUSE_PAUSE = /[，,、；;：:]/;
const HAN_RE = /\p{Script=Han}/u;

/**
 * Tokenize a Chinese passage and align each Han character with its pinyin syllable and sentence.
 * Punctuation marks attach to the preceding Han token as `trailingPunct` for natural rhythm pauses.
 */
export function parsePassageTokens(text: string, pinyin: string): PassageToken[] {
  const syllables = pinyin.trim() ? pinyin.trim().split(/\s+/) : [];
  const tokens: PassageToken[] = [];
  let hanIndex = 0;
  let sentenceIndex = 0;
  let lastHanToken: PassageToken | null = null;

  for (const ch of [...text]) {
    if (HAN_RE.test(ch)) {
      const tok: PassageToken = {
        kind: 'han',
        text: ch,
        syllable: syllables[hanIndex] ?? '',
        hanIndex,
        sentenceIndex,
        trailingPunct: '',
      };
      tokens.push(tok);
      lastHanToken = tok;
      hanIndex++;
    } else {
      tokens.push({
        kind: 'punct',
        text: ch,
        syllable: '',
        hanIndex: -1,
        sentenceIndex,
        trailingPunct: '',
      });
      if (lastHanToken && ch.trim()) {
        lastHanToken.trailingPunct += ch;
      }
      if (SENTENCE_END.test(ch)) {
        sentenceIndex++;
      }
    }
  }
  return tokens;
}

/**
 * Group parsed passage tokens into navigable sentences (or clauses when the whole passage is one
 * comma-separated sentence such as "大树下有两个人，树上有三只鸟。").
 */
export function passageSentences(tokens: readonly PassageToken[]): PassageSentence[] {
  const buildByBreak = (breakRe: RegExp): PassageSentence[] => {
    const out: PassageSentence[] = [];
    let cur: PassageSentence = { index: 0, text: '', startHanIndex: -1, endHanIndex: -1, hanIndices: [] };
    for (const tok of tokens) {
      cur.text += tok.text;
      if (tok.kind === 'han') {
        if (cur.startHanIndex === -1) cur.startHanIndex = tok.hanIndex;
        cur.endHanIndex = tok.hanIndex;
        cur.hanIndices.push(tok.hanIndex);
      } else if (breakRe.test(tok.text) && cur.hanIndices.length > 0) {
        out.push(cur);
        cur = { index: out.length, text: '', startHanIndex: -1, endHanIndex: -1, hanIndices: [] };
      }
    }
    if (cur.hanIndices.length > 0) out.push(cur);
    return out;
  };

  const bySentence = buildByBreak(SENTENCE_END);
  if (bySentence.length >= 2) return bySentence;
  const byClause = buildByBreak(/[。！？!?，,；;]/);
  return byClause.length >= 2 ? byClause : bySentence;
}

/** Return playback rate multiplier for audio clips given a reading pace. */
export function readAloudPlaybackRate(pace: ReadAloudPace): number {
  return pace === 'slow' ? 0.78 : 1.0;
}

/** Natural inter-character pause in milliseconds after speaking a Han character. */
export function readAloudStepDelay(pace: ReadAloudPace, trailingPunct: string): number {
  const scale = pace === 'slow' ? 1.55 : 1.0;
  let base = 110;
  if (SENTENCE_END.test(trailingPunct)) base = 440;
  else if (CLAUSE_PAUSE.test(trailingPunct)) base = 240;
  return Math.round(base * scale);
}

/** Find the adjacent sentence's starting Han index for prev/next sentence stepping. */
export function adjacentSentenceHanIndex(
  sentences: readonly PassageSentence[],
  currentHanIndex: number,
  delta: -1 | 1,
): number | null {
  if (sentences.length === 0) return null;
  let curIdx = sentences.findIndex((s) => currentHanIndex >= s.startHanIndex && currentHanIndex <= s.endHanIndex);
  if (curIdx === -1) curIdx = 0;
  if (delta === -1 && currentHanIndex > sentences[curIdx].startHanIndex) {
    return sentences[curIdx].startHanIndex;
  }
  const target = sentences[curIdx + delta];
  return target ? target.startHanIndex : null;
}
