// Pure habit & motivation engine (zero DOM imports for direct Node unit testing):
// forgiving Streak Freeze, 3 bite-sized Daily Quests, and XP level/rank progression.
import type { DailyProgress } from './progress-migrate.ts';

export const MAX_STREAK_FREEZES = 2;
export const QUEST_BONUS_XP = 15;

export interface HabitState {
  freezes: number; // 0..MAX_STREAK_FREEZES earned streak shields
  freezeUsedOn?: string; // YYYY-MM-DD when a freeze last protected a missed day
  questDate: string; // YYYY-MM-DD (local)
  lessonsToday: number;
  tracedToday: number;
  bestComboToday: number;
  questBonusClaimed: boolean;
  radicalQuests?: string[];
}

export type RankKey = 'rankApprentice' | 'rankExplorer' | 'rankKeeper' | 'rankScribe';

export interface DailyQuest {
  id: 'lesson' | 'practice' | 'mastery';
  titleKey: 'questLesson' | 'questPractice' | 'questMastery';
  current: number;
  target: number;
  done: boolean;
}

export interface LearnerLevelInfo {
  level: number;
  rankKey: RankKey;
  xpInLevel: number;
  xpForLevel: number;
  xpToNext: number;
  pct: number;
}

export function defaultHabit(today = ''): HabitState {
  return {
    freezes: 1,
    questDate: today,
    lessonsToday: 0,
    tracedToday: 0,
    bestComboToday: 0,
    questBonusClaimed: false,
  };
}

export const dayStr = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Parse YYYY-MM-DD into a UTC day index for timezone-safe calendar day arithmetic. */
export function dayIndex(ymd: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : null;
}

/**
 * Advance daily streak cleanly with forgiving Streak Freeze protection:
 * - Same day: no change.
 * - Consecutive day (gap === 1): streak + 1; earn +1 freeze every 3-day milestone (up to cap).
 * - Missed 1 day (gap === 2) with freezes > 0: consume 1 freeze and preserve/extend streak!
 * - Larger gap or no freezes left: start fresh at 1 without harsh penalties.
 */
export function advanceStreak(
  lastDay: string | null,
  streak: number,
  freezes: number,
  today: string,
): { streak: number; freezes: number; freezeUsed: boolean; freezeEarned: boolean } {
  const safeFreezes = Math.max(0, Math.min(MAX_STREAK_FREEZES, Math.floor(freezes)));
  if (lastDay === today) {
    return { streak: Math.max(1, streak), freezes: safeFreezes, freezeUsed: false, freezeEarned: false };
  }
  const prevIdx = lastDay ? dayIndex(lastDay) : null;
  const curIdx = dayIndex(today);
  const gap = prevIdx !== null && curIdx !== null ? curIdx - prevIdx : null;

  if (gap === 1 && streak > 0) {
    const nextStreak = streak + 1;
    const freezeEarned = nextStreak % 3 === 0 && safeFreezes < MAX_STREAK_FREEZES;
    return {
      streak: nextStreak,
      freezes: freezeEarned ? safeFreezes + 1 : safeFreezes,
      freezeUsed: false,
      freezeEarned,
    };
  }
  if (gap === 2 && streak > 0 && safeFreezes > 0) {
    return {
      streak: streak + 1,
      freezes: safeFreezes - 1,
      freezeUsed: true,
      freezeEarned: false,
    };
  }
  return { streak: 1, freezes: safeFreezes, freezeUsed: false, freezeEarned: false };
}

/** Return today's habit counters, resetting daily quest tallies when the calendar day changes. */
export function normalizeHabitForDay(habit: HabitState | undefined, today: string): HabitState {
  const base = habit ? { ...habit } : defaultHabit(today);
  if (base.questDate !== today) {
    base.questDate = today;
    base.lessonsToday = 0;
    base.tracedToday = 0;
    base.bestComboToday = 0;
    base.questBonusClaimed = false;
  }
  return base;
}

/** Evaluate the 3 bite-sized Daily Quests from today's progress and study target. */
export function evaluateDailyQuests(
  daily: DailyProgress,
  habit: HabitState | undefined,
  dailyGoal: number,
  today: string,
): { quests: DailyQuest[]; completedCount: number; allDone: boolean } {
  const h = normalizeHabitForDay(habit, today);
  const reviewedToday = daily.date === today ? daily.reviewed : 0;
  const practiceTarget = Math.max(3, Math.min(dailyGoal, 6));
  const lessonDone = h.lessonsToday >= 1;
  const practiceDone = reviewedToday >= practiceTarget;
  const masteryDone = h.tracedToday >= 1 || h.bestComboToday >= 3;
  const masteryCurrent = masteryDone ? 1 : 0;

  const quests: DailyQuest[] = [
    { id: 'lesson', titleKey: 'questLesson', current: Math.min(1, h.lessonsToday), target: 1, done: lessonDone },
    { id: 'practice', titleKey: 'questPractice', current: Math.min(practiceTarget, reviewedToday), target: practiceTarget, done: practiceDone },
    { id: 'mastery', titleKey: 'questMastery', current: masteryCurrent, target: 1, done: masteryDone },
  ];
  const completedCount = quests.filter((q) => q.done).length;
  return { quests, completedCount, allDone: completedCount === quests.length };
}

/**
 * Derive Learner Level & Rank from total XP.
 * Quick early wins (Level 1 -> 2 at 25 XP, Level 2 -> 3 at 75 XP) transitioning to a steady cadence.
 */
export function learnerLevel(totalXp: number): LearnerLevelInfo {
  const xp = Math.max(0, Math.floor(totalXp));
  let level = 1;
  let remaining = xp;
  while (remaining >= level * 25) {
    remaining -= level * 25;
    level++;
  }
  const xpForLevel = level * 25;
  const rankKey: RankKey =
    level >= 10 ? 'rankScribe'
    : level >= 6 ? 'rankKeeper'
    : level >= 3 ? 'rankExplorer'
    : 'rankApprentice';
  return {
    level,
    rankKey,
    xpInLevel: remaining,
    xpForLevel,
    xpToNext: xpForLevel - remaining,
    pct: Math.min(100, Math.round((remaining / xpForLevel) * 100)),
  };
}
