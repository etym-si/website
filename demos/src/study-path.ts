import type { CollectionBundle, LessonB } from '../shared/bundle-types.ts';
import { CATALOG, defaultCollectionId } from './content';
import { activeCheckpoint, progress } from './progress';

export function currentCourse(): string {
  const p = progress();
  const last = (activeCheckpoint()?.lesson ?? p.lastLesson ?? Object.keys(p.done).at(-1))?.split('/')[0];
  return CATALOG.collections.find((c) => c.id === last)?.id ?? defaultCollectionId();
}

export function nextStudy(coll: CollectionBundle): LessonB | undefined {
  const { done, lastLesson } = progress();
  const checkpoint = activeCheckpoint();
  const available = coll.lessons.filter((l) => coll.units.some((u) => u.n === l.unit && u.playable));
  const unfinished = available.find((l) => l.id === checkpoint?.lesson);
  if (unfinished) return unfinished;
  const start = available.findIndex((l) => l.id === lastLesson) + 1;
  return available.slice(start).find((l) => !done[l.id]) ?? available.find((l) => !done[l.id]);
}
