// Pure 5-step quick placement check evaluator (zero DOM imports).
// Samples characters across beginner-to-intermediate units and recommends the ideal starting unit.
import type { CollectionBundle } from '../shared/bundle-types.ts';
import { distinctChoices } from './lesson-plan.ts';

export interface PlacementQuestion {
  unit: number;
  targetKey: string;
  optionKeys: string[]; // 4 distinct sign keys (always contains targetKey)
}

export interface PlacementRecommendation {
  score: number;
  total: number;
  collectionId: string;
  unit: number;
  lessonId: string;
  useStarter: boolean;
}

function shuffleWith<T>(items: readonly T[], rng: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Build 5 graduated character recognition questions spanning a collection's difficulty progression. */
export function buildPlacementQuestions(
  coll: CollectionBundle,
  opts: { count?: number; rng?: () => number } = {},
): PlacementQuestion[] {
  const count = Math.min(opts.count ?? 5, coll.units.length);
  if (count <= 0) return [];
  const rng = opts.rng ?? Math.random;
  const allKeys = coll.units.flatMap((u) => u.signs).filter((k) => !!coll.signs[k]);
  const labels = (k: string) => {
    const s = coll.signs[k];
    return s ? [s.text.Hans ?? s.id, (s.meaning.en ?? '').trim().toLowerCase(), s.reading] : [''];
  };

  const questions: PlacementQuestion[] = [];
  const usedTargets = new Set<string>();
  for (let i = 0; i < count; i++) {
    const unitIdx = count === 1 ? 0 : Math.min(coll.units.length - 1, Math.floor((i * (coll.units.length - 1)) / count));
    const unit = coll.units[unitIdx];
    const targetKey = unit.signs.find((k) => coll.signs[k] && !usedTargets.has(k));
    if (!targetKey) continue;
    usedTargets.add(targetKey);
    const distractors = distinctChoices(targetKey, shuffleWith(allKeys, rng), labels, 4);
    questions.push({
      unit: unit.n,
      targetKey,
      optionKeys: shuffleWith(distractors, rng),
    });
  }
  return questions;
}

/**
 * Recommend a starting collection and unit from placement answers.
 * Beginners (0-1/5) are invited to the 36-character animated starter path when available;
 * experienced learners jump straight to a matching unit in the 500-character course.
 */
export function recommendStartingPoint(
  coll: CollectionBundle,
  results: readonly { unit: number; correct: boolean }[],
  hasStarterCollection: boolean,
): PlacementRecommendation {
  const total = results.length;
  const score = results.filter((r) => r.correct).length;
  if (score <= 1 && hasStarterCollection) {
    return {
      score,
      total,
      collectionId: 'film-36',
      unit: 1,
      lessonId: 'u1-l1',
      useStarter: true,
    };
  }
  const maxUnitIdx = Math.max(0, coll.units.length - 1);
  const ratio =
    score <= 1 ? 0
    : score === 2 ? 0.1
    : score === 3 ? 0.25
    : score === 4 ? 0.45
    : 0.65;
  const targetUnit = coll.units[Math.min(maxUnitIdx, Math.floor(maxUnitIdx * ratio))] ?? coll.units[0];
  const firstLesson = coll.lessons.find((l) => l.unit === targetUnit.n && l.kind === 'learn') ?? coll.lessons[0];
  const lessonSlug = firstLesson ? firstLesson.id.slice(coll.id.length + 1) : `u${targetUnit.n}-l1`;
  return {
    score,
    total,
    collectionId: coll.id,
    unit: targetUnit.n,
    lessonId: lessonSlug,
    useStarter: false,
  };
}
