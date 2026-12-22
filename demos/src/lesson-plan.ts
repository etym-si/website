import type { LessonB, SignBundle } from '../shared/bundle-types.ts';

export interface Exercise {
  kind: 'meet' | 'picture' | 'parts' | 'ancient' | 'meaningToChar' | 'charToMeaning' | 'charToPinyin' |
    'tonePick' | 'phraseBuild' | 'listen' | 'order' | 'match' | 'trace' | 'reading' | 'passage';
  chars: string[];
}

/** Interleave the two signs instead of testing A's meaning and B's reading only.
 * The initial recognition check is scaffolded; the final reading task is in context.
 * In kid mode, every character gets visual tone recognition, guided tracing, and tactile phrase assembly. */
export function lessonPlan(
  lesson: LessonB,
  bundles: Map<string, SignBundle>,
  audio: boolean,
  canOrder: (key: string) => boolean,
  passageAnswer?: string,
  opts: { kidMode?: boolean } = {},
): Exercise[] {
  const queue: Exercise[] = [];
  const add = (kind: Exercise['kind'], ...chars: string[]) => queue.push({ kind, chars });
  const keys = lesson.signs;
  const [a, b] = keys;
  const kid = !!opts.kidMode;

  if (lesson.kind === 'learn') {
    for (const k of keys) {
      const sign = bundles.get(k)!;
      add('meet', k);
      add(sign.picture ? 'picture' : (sign.origin?.parts?.length ?? 0) >= 2 ? 'parts' : sign.forms.length ? 'ancient' : 'meaningToChar', k);
    }
    for (const k of keys) add('charToMeaning', k);
    if (audio) add(kid ? 'tonePick' : 'listen', b ?? a);
    if (b) add('match', ...keys);
    for (const k of keys) add(kid ? 'tonePick' : 'charToPinyin', k);
    if (!kid && canOrder(b ?? a)) add('order', b ?? a);
    if (kid) {
      for (const k of keys) add('trace', k);
      if (bundles.get(a)?.example) add('phraseBuild', a);
      for (const k of keys) add(bundles.get(k)?.example ? 'reading' : 'meaningToChar', k);
    } else {
      add('trace', a);
      for (const k of keys) add(bundles.get(k)?.example ? 'reading' : 'meaningToChar', k);
    }
  } else if (lesson.kind === 'review') {
    if (passageAnswer && keys.includes(passageAnswer)) add('passage', passageAnswer);
    // A delayed check on every word. No worked examples or hints until the learner answers.
    for (const k of keys) add(kid ? 'tonePick' : 'charToPinyin', k);
    if (kid && bundles.get(a)?.example) add('phraseBuild', a);
    for (const k of keys) add(bundles.get(k)?.example ? 'reading' : 'charToMeaning', k);
    if (audio) add('listen', a);
    if (b) add('match', ...keys.slice(0, 3));
    add('trace', keys.at(-1)!);
  }
  return queue;
}

/** Reserve the target before shuffling. A distractor must not share the answer's
 * displayed meaning, spelling, or reading (especially in audio-only prompts). */
export function distinctChoices(target: string, pool: string[], labels: (k: string) => string[], count = 4): string[] {
  const keys = [target];
  const seen = new Set(labels(target));
  for (const key of pool) {
    if (keys.length >= count) break;
    const values = labels(key);
    if (values.some((v) => !v || seen.has(v))) continue;
    values.forEach((v) => seen.add(v));
    keys.push(key);
  }
  return keys;
}
