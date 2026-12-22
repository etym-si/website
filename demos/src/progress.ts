// Learner progress: stored only on this device (no accounts, no personal data — kid-privacy by design).
import type { LessonB } from '../shared/bundle-types.ts';
import { defaultCollectionId, defaultSystemId } from './content';
import { freshProgress, parseProgress, type ProgressV3 } from './progress-migrate';
import {
  advanceStreak,
  evaluateDailyQuests,
  MAX_STREAK_FREEZES,
  normalizeHabitForDay,
  QUEST_BONUS_XP,
  type HabitState,
} from './quests';
import { settings } from './settings';
import { freshCard, isDue, scheduleLessonReview, scheduleReview, type CardProgress, type ReviewQuality } from './srs';

export type Progress = ProgressV3;

const KEY_V3 = 'etymsi.progress.v3';
const KEY_V2 = 'etymsi.progress.v2';
const LEGACY_KEY = 'etymsi.progress.v1';

const dayStr = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function defaults() {
  return { system: defaultSystemId(), collection: defaultCollectionId() };
}

function load(): Progress {
  try {
    const v3 = localStorage.getItem(KEY_V3);
    const v2 = localStorage.getItem(KEY_V2);
    const v1 = localStorage.getItem(LEGACY_KEY);
    return parseProgress(v3 ?? v2, v1, defaults());
  } catch {
    return freshProgress();
  }
}

let state = load();
const listeners = new Set<() => void>();

function save(): void {
  try {
    localStorage.setItem(KEY_V3, JSON.stringify(state));
  } catch {
    /* storage unavailable: progress lives for this session only */
  }
  listeners.forEach((fn) => fn());
}

function ensureHabit(today: string): HabitState {
  state.habit = normalizeHabitForDay(state.habit, today);
  return state.habit;
}

function settleDailyQuests(today: string): { questBonusXp: number; freezeEarned: boolean } {
  const habit = ensureHabit(today);
  const evald = evaluateDailyQuests(state.daily, habit, settings().dailyGoal, today);
  if (evald.allDone && !habit.questBonusClaimed) {
    habit.questBonusClaimed = true;
    state.xp += QUEST_BONUS_XP;
    const freezeEarned = habit.freezes < MAX_STREAK_FREEZES;
    if (freezeEarned) habit.freezes++;
    return { questBonusXp: QUEST_BONUS_XP, freezeEarned };
  }
  return { questBonusXp: 0, freezeEarned: false };
}

function touchToday(
  learnedDelta = 0,
  reviewedDelta = 0,
  signal: { lesson?: number; traced?: number; combo?: number } = {},
): { freezeUsed: boolean; freezeEarned: boolean; questBonusXp: number } {
  const today = dayStr(new Date());
  const habit = ensureHabit(today);
  let freezeUsed = false;
  let freezeEarned = false;

  if (state.lastDay !== today) {
    const res = advanceStreak(state.lastDay, state.streak, habit.freezes, today);
    state.streak = res.streak;
    habit.freezes = res.freezes;
    freezeUsed = res.freezeUsed;
    freezeEarned = res.freezeEarned;
    if (freezeUsed) habit.freezeUsedOn = today;
    state.lastDay = today;
  }
  if (state.daily.date !== today) {
    state.daily = { date: today, reviewed: 0, learned: 0 };
  }
  state.daily.learned += learnedDelta;
  state.daily.reviewed += reviewedDelta;
  if (signal.lesson) habit.lessonsToday += signal.lesson;
  if (signal.traced) habit.tracedToday += signal.traced;
  if (signal.combo && signal.combo > habit.bestComboToday) habit.bestComboToday = signal.combo;

  const bonus = settleDailyQuests(today);
  return {
    freezeUsed,
    freezeEarned: freezeEarned || bonus.freezeEarned,
    questBonusXp: bonus.questBonusXp,
  };
}

export function onProgressChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function progress(): Readonly<Progress> {
  return state;
}

export function todayKey(): string {
  return dayStr(new Date());
}

export function habitState(): Readonly<HabitState> {
  return normalizeHabitForDay(state.habit, dayStr(new Date()));
}

export function todayReviewedCount(): number {
  const today = dayStr(new Date());
  return state.daily.date === today ? state.daily.reviewed : 0;
}

export function dueTotalCount(nowMs = Date.now()): number {
  let n = 0;
  for (const c of Object.values(state.cards)) {
    if (isDue(c, nowMs)) n++;
  }
  return n;
}

export function cardOf(signKey: string): CardProgress | undefined {
  return state.cards[signKey];
}

export interface Award {
  xp: number;
  stars: number;
  newStickers: string[];
  streak: number;
  freezeUsed?: boolean;
  freezeEarned?: boolean;
  questBonusXp?: number;
}

/** Record an individual recall/writing exercise outcome for a character (used in lessons, explorer writing, and review studio). */
export function recordPractice(
  signKey: string,
  quality: ReviewQuality,
  opts: { xp?: number; nowMs?: number; traced?: boolean; combo?: number } = {},
): CardProgress {
  const now = opts.nowMs ?? Date.now();
  const isNew = !state.cards[signKey];
  const next = scheduleReview(state.cards[signKey], quality, now);
  state.cards[signKey] = next;
  if (!state.stickers.includes(signKey)) state.stickers.push(signKey);
  const xpGain = opts.xp ?? (quality === 'again' ? 1 : quality === 'hard' ? 2 : 3);
  state.xp += xpGain;
  touchToday(isNew ? 1 : 0, 1, { traced: opts.traced ? 1 : 0, combo: opts.combo });
  save();
  return next;
}

/** Record a finished review session or standalone writing/combo quest milestone. */
export function recordQuestMilestone(signal: { lesson?: number; traced?: number; combo?: number }): void {
  touchToday(0, 0, signal);
  save();
}

/** Add a character directly to the learner's study/review deck (e.g. from Character Explorer). */
export function addToDeck(signKey: string, nowMs = Date.now()): boolean {
  if (state.cards[signKey]) return false;
  state.cards[signKey] = freshCard(nowMs);
  if (!state.stickers.includes(signKey)) state.stickers.push(signKey);
  touchToday(1, 0);
  save();
  return true;
}

/** Remove a character from the review deck. */
export function removeFromDeck(signKey: string): boolean {
  if (!state.cards[signKey] && !state.stickers.includes(signKey)) return false;
  delete state.cards[signKey];
  state.stickers = state.stickers.filter((k) => k !== signKey);
  save();
  return true;
}

export function saveCheckpoint(checkpoint?: Progress['checkpoint']): void {
  if (checkpoint) state.checkpoint = checkpoint;
  else delete state.checkpoint;
  save();
}

export function completeLesson(
  lesson: LessonB,
  mistakes: number,
  signMistakes: Record<string, number> = {},
  extras: { traced?: number; bestCombo?: number } = {},
): Award {
  const stars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;
  const xp = lesson.kind === 'story' ? 15 : 12 + (stars === 3 ? 6 : 0);
  const now = Date.now();
  state.xp += xp;
  if (state.checkpoint?.lesson === lesson.id) delete state.checkpoint;
  state.lastLesson = lesson.id;
  state.done[lesson.id] = Math.max(state.done[lesson.id] ?? 0, stars);
  const newStickers: string[] = [];

  if (lesson.kind === 'learn' || lesson.kind === 'review') {
    for (const k of lesson.signs) {
      const had = state.stickers.includes(k);
      if (!had) {
        state.stickers.push(k);
        newStickers.push(k);
      }
      state.cards[k] = scheduleLessonReview(state.cards[k], signMistakes[k] ?? 0, now);
    }
  }

  const habitOut = touchToday(newStickers.length, lesson.kind === 'story' ? 1 : lesson.signs.length, {
    lesson: 1,
    traced: extras.traced,
    combo: extras.bestCombo,
  });
  save();
  return {
    xp: xp + habitOut.questBonusXp,
    stars,
    newStickers,
    streak: state.streak,
    freezeUsed: habitOut.freezeUsed,
    freezeEarned: habitOut.freezeEarned,
    questBonusXp: habitOut.questBonusXp,
  };
}

/** Every lesson in a playable unit is open so learners can jump to any theme without artificial locks. */
export function isUnlocked(_lesson: LessonB, _lessons: LessonB[]): boolean {
  return true;
}

export function exportProgressJson(): string {
  return JSON.stringify(state, null, 2);
}

export function importProgressJson(raw: string): { ok: boolean } {
  try {
    const parsedObj: unknown = JSON.parse(raw);
    if (!parsedObj || typeof parsedObj !== 'object' || Array.isArray(parsedObj)) return { ok: false };
    const v = (parsedObj as Record<string, unknown>).v;
    if (v !== 1 && v !== 2 && v !== 3) return { ok: false };
    state = parseProgress(v === 1 ? null : raw, v === 1 ? raw : null, defaults());
    save();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export function resetProgress(): void {
  state = freshProgress();
  save();
}
