import { dayIndex } from './quests.ts';
import type { ReviewMode } from './route.ts';

const weekLength = 7;
export const weekdays = Array.from({ length: weekLength }, (_, i) => i);
export const routines = {
  2: ['lesson', 'reading'],
  3: ['lesson', 'tones', 'reading'],
  4: ['lesson', 'tones', 'reading', 'quiz'],
} as const satisfies Record<number, readonly ('lesson' | ReviewMode)[]>;
export type KidGoal = keyof typeof routines;
export const kidDefaults = { kidGoal: 4, weekStart: 6, reviewSize: 4 } as const;

export function kidPreferences(goal: unknown, start: unknown) {
  const kidGoal: KidGoal = typeof goal === 'number' && Object.hasOwn(routines, goal)
    ? goal as KidGoal : kidDefaults.kidGoal;
  const weekStart = typeof start === 'number' && weekdays.includes(start) ? start : kidDefaults.weekStart;
  return { kidGoal, weekStart };
}

// Keep only the last seven local dates so changing the family week boundary is reversible.
export function practiceDays(raw: unknown, today: string): string[] {
  if (!Array.isArray(raw)) return [];
  const end = dayIndex(today)!;
  const days = new Set<string>();
  for (const date of raw) {
    if (typeof date !== 'string') continue;
    const index = dayIndex(date);
    if (index === null || index > end || end - index >= weekLength) continue;
    const [year, month, day] = date.split('-').map(Number);
    if (new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === date) days.add(date);
  }
  return [...days].sort();
}

/** Count distinct practice days, not questions. Local calendar keys avoid DST drift. */
export function kidWeek(today: string, history: readonly string[] = [],
  { kidGoal, weekStart }: { kidGoal: KidGoal; weekStart: number }) {
  const end = dayIndex(today)!;
  // Day index zero is Thursday. Offset everything relative to the family's first weekday.
  const offset = (end + 4 - weekStart + weekLength) % weekLength;
  const earned = new Set(practiceDays(history, today).map(dayIndex));
  const days = weekdays.map(i => ({
    weekday: (weekStart + i) % weekLength,
    today: i === offset,
    complete: earned.has(end - offset + i),
  }));
  const count = days.filter(d => d.complete).length;
  const goalMet = count >= kidGoal;
  return { days, count, kidGoal, goalMet, resting: goalMet || days[offset].complete };
}

/** A missed day never creates make-up work. A pending lesson always comes first. */
export function kidActivity(week: ReturnType<typeof kidWeek>, course: {
  han: boolean; hasCards: boolean; resume: boolean; hasLesson: boolean;
}) {
  if (course.resume) return 'lesson';
  if (week.resting) return 'free';
  const step = routines[week.kidGoal][week.count];
  if (course.hasLesson && (step === 'lesson' || !course.hasCards)) return 'lesson';
  return course.han && step !== 'lesson' ? step : 'quiz';
}
