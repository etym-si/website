import type { Exercise } from './lesson-plan.ts';

/** One unfinished session, never the learner's typed input or any fetched content. */
export interface Checkpoint {
  lesson: string;
  plan: string;
  remaining: number[];
  misses: Record<string, number>;
}

export function parseCheckpoint(raw: unknown, lessonId: RegExp, signKey: RegExp): Checkpoint | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  const { lesson, plan, remaining, misses } = raw as Record<string, unknown>;
  if (typeof lesson !== 'string' || !lessonId.test(lesson) || typeof plan !== 'string' || plan.length > 16384) return;
  if (!Array.isArray(remaining) || !remaining.length || remaining.length > 256 ||
      !remaining.every((n) => Number.isInteger(n) && n >= 0) || new Set(remaining).size !== remaining.length) return;
  if (!misses || typeof misses !== 'object' || Array.isArray(misses)) return;
  const checked: Checkpoint['misses'] = {};
  for (const [key, n] of Object.entries(misses)) {
    if (!signKey.test(key) || typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1 || n > 10000) return;
    checked[key] = n;
  }
  return { lesson, plan, remaining, misses: checked };
}

/** Only restore indices into the actual current lesson. A curriculum change must
 * not reuse offsets from an older plan or silently award completion. */
export function lessonSession(lesson: string, exercises: Exercise[], saved?: Checkpoint) {
  const plan = JSON.stringify(exercises.map(({ kind, chars }) => [kind, ...chars]));
  const keys = new Set(exercises.flatMap((q) => q.chars));
  const resume = saved?.lesson === lesson && saved.plan === plan &&
    saved.remaining.every((n) => n < exercises.length) && Object.keys(saved.misses).every((k) => keys.has(k));
  const queue = resume ? saved.remaining.map((n) => exercises[n]) : [...exercises];
  const misses: Checkpoint['misses'] = resume ? { ...saved.misses } : {};
  function checkpoint(): Checkpoint {
    return { lesson, plan, remaining: queue.map((q) => exercises.indexOf(q)), misses: { ...misses } };
  }
  return { queue, resume, misses, checkpoint };
}
