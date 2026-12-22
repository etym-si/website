// Spaced Repetition System (SRS) & mastery engine (pure, deterministic, no DOM imports).
// Uses an SM-2 / Leitner hybrid schedule so learners review right before forgetting.

export type ReviewQuality = 'again' | 'hard' | 'good' | 'easy';
export type MasteryTier = 'new' | 'learning' | 'familiar' | 'mastered';

export interface CardProgress {
  box: number; // 0..5 mastery bucket
  ease: number; // 1.3..3.0 easiness factor
  intervalDays: number; // 0..365 days until next review
  dueAt: number; // UTC epoch ms
  seen: number; // total review / exercise attempts
  correct: number; // total successful recalls
  lapses: number; // count of 'again' / misses
  lastReviewedAt: number | null;
}

const MIN_EASE = 1.3;
const MAX_EASE = 3.0;
const MAX_INTERVAL_DAYS = 365;
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

export function freshCard(nowMs = Date.now()): CardProgress {
  return {
    box: 0,
    ease: 2.5,
    intervalDays: 0,
    dueAt: nowMs,
    seen: 0,
    correct: 0,
    lapses: 0,
    lastReviewedAt: null,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function roundEase(v: number): number {
  return Math.round(clamp(v, MIN_EASE, MAX_EASE) * 100) / 100;
}

/** A lesson records one outcome per sign: a retry doesn't erase a missed recall. */
export function scheduleLessonReview(prev: CardProgress | undefined, misses: number, nowMs = Date.now()): CardProgress {
  return scheduleReview(prev, misses === 0 ? 'good' : 'again', nowMs);
}

/** Deterministic next SRS state given the prior card and a recall quality rating. */
export function scheduleReview(prev: CardProgress | undefined, quality: ReviewQuality, nowMs = Date.now()): CardProgress {
  const c = prev ?? freshCard(nowMs);
  const seen = c.seen + 1;

  // Extra practice counts as recall, not evidence of retention over the scheduled interval.
  if ((quality === 'good' || quality === 'easy') && !isDue(c, nowMs)) {
    return { ...c, seen, correct: c.correct + 1, lastReviewedAt: nowMs };
  }

  if (quality === 'again') {
    return {
      box: 0,
      ease: roundEase(c.ease - 0.2),
      intervalDays: 0,
      dueAt: nowMs + 10 * MINUTE_MS,
      seen,
      correct: c.correct,
      lapses: c.lapses + 1,
      lastReviewedAt: nowMs,
    };
  }

  if (quality === 'hard') {
    const intervalDays = c.intervalDays > 0
      ? clamp(Math.max(1, Math.round(c.intervalDays * 1.2)), 1, MAX_INTERVAL_DAYS)
      : 0.5;
    return {
      box: Math.max(1, Math.min(c.box || 1, 2)),
      ease: roundEase(c.ease - 0.12),
      intervalDays,
      dueAt: nowMs + Math.round(intervalDays * DAY_MS),
      seen,
      correct: c.correct + 1,
      lapses: c.lapses,
      lastReviewedAt: nowMs,
    };
  }

  if (quality === 'good') {
    const nextBox = Math.min(5, c.box + 1);
    const intervalDays =
      nextBox === 1 ? 1
      : nextBox === 2 ? 3
      : clamp(Math.max(c.intervalDays + 1, Math.round(c.intervalDays * c.ease)), 1, MAX_INTERVAL_DAYS);
    return {
      box: nextBox,
      ease: roundEase(c.ease),
      intervalDays,
      dueAt: nowMs + intervalDays * DAY_MS,
      seen,
      correct: c.correct + 1,
      lapses: c.lapses,
      lastReviewedAt: nowMs,
    };
  }

  // 'easy'
  const nextBox = Math.min(5, c.box + 2);
  const intervalDays =
    c.intervalDays <= 0 ? 4
    : clamp(Math.max(c.intervalDays + 2, Math.round(c.intervalDays * c.ease * 1.3)), 2, MAX_INTERVAL_DAYS);
  return {
    box: nextBox,
    ease: roundEase(c.ease + 0.15),
    intervalDays,
    dueAt: nowMs + intervalDays * DAY_MS,
    seen,
    correct: c.correct + 1,
    lapses: c.lapses,
    lastReviewedAt: nowMs,
  };
}

/** Human-readable preview of the next interval for rating buttons (e.g. '10m', '12h', '3d', '2mo'). */
export function previewIntervalLabel(
  prev: CardProgress | undefined,
  quality: ReviewQuality,
  lang: 'en' | 'zh' = 'en',
  nowMs = Date.now(),
): string {
  const next = scheduleReview(prev, quality, nowMs);
  const ms = next.dueAt - nowMs;
  if (ms < MINUTE_MS) return lang === 'zh' ? '<1分钟' : '<1m';
  const mins = Math.round(ms / MINUTE_MS);
  if (mins < 60) return lang === 'zh' ? `${mins}分钟` : `${mins}m`;
  const hours = Math.round(ms / (60 * MINUTE_MS));
  if (hours < 24) return lang === 'zh' ? `${hours}小时` : `${hours}h`;
  const days = Math.round(ms / DAY_MS);
  if (days < 30) return lang === 'zh' ? `${days}天` : `${days}d`;
  const months = Math.round(days / 30);
  return lang === 'zh' ? `${months}个月` : `${months}mo`;
}

export function masteryTier(card: CardProgress | undefined): MasteryTier {
  if (!card) return 'new';
  if (card.box <= 1) return 'learning';
  if (card.box <= 3) return 'familiar';
  return 'mastered';
}

export function isDue(card: CardProgress | undefined, nowMs = Date.now()): boolean {
  return !!card && card.dueAt <= nowMs;
}

export function accuracyOf(card: CardProgress | undefined): number {
  if (!card || card.seen === 0) return 1;
  return card.correct / card.seen;
}

export function isWeak(card: CardProgress | undefined): boolean {
  if (!card) return false;
  return card.lapses > 0 && (card.box <= 2 || accuracyOf(card) < 0.75);
}

/** Sort candidate sign keys for a review queue: overdue most urgently first, then weak, then lowest mastery box. */
export function sortReviewQueue(cards: Readonly<Record<string, CardProgress>>, keys: readonly string[], nowMs = Date.now()): string[] {
  return [...keys].sort((a, b) => {
    const ca = cards[a];
    const cb = cards[b];
    const da = isDue(ca, nowMs) ? 1 : 0;
    const db = isDue(cb, nowMs) ? 1 : 0;
    if (da !== db) return db - da;
    if (da === 1 && ca && cb && ca.dueAt !== cb.dueAt) return ca.dueAt - cb.dueAt;
    const wa = isWeak(ca) ? 1 : 0;
    const wb = isWeak(cb) ? 1 : 0;
    if (wa !== wb) return wb - wa;
    const ba = ca?.box ?? 0;
    const bb = cb?.box ?? 0;
    if (ba !== bb) return ba - bb;
    return (ca?.dueAt ?? 0) - (cb?.dueAt ?? 0);
  });
}

/** Summarize mastery counts over a list of sign keys. */
export function masterySummary(
  cards: Readonly<Record<string, CardProgress>>,
  keys: readonly string[],
  nowMs = Date.now(),
): { total: number; learned: number; learning: number; familiar: number; mastered: number; due: number; weak: number } {
  let learned = 0;
  let learning = 0;
  let familiar = 0;
  let mastered = 0;
  let due = 0;
  let weak = 0;
  for (const k of keys) {
    const c = cards[k];
    if (!c) continue;
    learned++;
    const tier = masteryTier(c);
    if (tier === 'learning') learning++;
    else if (tier === 'familiar') familiar++;
    else if (tier === 'mastered') mastered++;
    if (isDue(c, nowMs)) due++;
    if (isWeak(c)) weak++;
  }
  return { total: keys.length, learned, learning, familiar, mastered, due, weak };
}
