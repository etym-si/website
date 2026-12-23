// Learner progress lives only in localStorage (no accounts, no personal data). Stored data is untrusted, so every
// field is validated. v1 (`u1-l1`, bare chars) and v2 (no SRS cards) are migrated losslessly to v3 (with SRS mastery
// cards and daily study goal counter). Only imports pure modules so Node tests can load directly.
import { parseAlbum, type Album } from './treasures.ts';
import { parseCheckpoint, type Checkpoint } from './checkpoint.ts';
import { practiceDays } from './kid-week.ts';
import { dayStr, MAX_STREAK_FREEZES, type HabitState } from './quests.ts';
import { freshCard, type CardProgress } from './srs.ts';

export interface DailyProgress {
  date: string; // YYYY-MM-DD (local)
  reviewed: number;
  learned: number;
}

export interface ProgressV3 {
  v: 3;
  lastLesson?: string;
  checkpoint?: Checkpoint;
  kidCheckpoint?: Checkpoint;
  kidDays?: string[];
  xp: number;
  streak: number;
  lastDay: string | null; // YYYY-MM-DD (local)
  done: Record<string, number>; // lesson id → best stars (1..3)
  stickers: string[]; // learned / review-deck sign keys
  cards: Record<string, CardProgress>; // sign key → SRS schedule & mastery
  daily: DailyProgress;
  habit?: HabitState;
  album?: Album;
}

export type ProgressV2 = ProgressV3;

export const freshProgress = (today = ''): ProgressV3 => ({
  v: 3,
  xp: 0,
  streak: 0,
  lastDay: null,
  done: {},
  stickers: [],
  cards: {},
  daily: { date: today, reviewed: 0, learned: 0 },
});

const LESSON_ID = /^[a-z0-9][a-z0-9-]{0,63}\/u\d{1,4}-[a-z0-9-]{1,32}$/;
const LEGACY_LESSON_ID = /^u\d{1,4}-[a-z0-9-]{1,32}$/;
const SIGN_KEY = /^[a-z][a-z0-9-]{0,31}\/[^/\s]{1,32}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function parse(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const count = (v: unknown, max: number): number =>
  Number.isInteger(v) && (v as number) >= 0 ? Math.min(v as number, max) : 0;

const num = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

function parseCard(raw: unknown, nowMs: number): CardProgress | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const box = count(o.box, 5);
  const ease = Math.round(num(o.ease, 1.3, 3.0, 2.5) * 100) / 100;
  const intervalDays = num(o.intervalDays, 0, 365, 0);
  const dueAt = typeof o.dueAt === 'number' && Number.isFinite(o.dueAt) && o.dueAt >= 0 ? Math.round(o.dueAt) : nowMs;
  const seen = count(o.seen, 1e6);
  const correct = Math.min(seen, count(o.correct, 1e6));
  const lapses = count(o.lapses, 1e6);
  const lastReviewedAt =
    typeof o.lastReviewedAt === 'number' && Number.isFinite(o.lastReviewedAt) && o.lastReviewedAt >= 0
      ? Math.round(o.lastReviewedAt)
      : null;
  return { box, ease, intervalDays, dueAt, seen, correct, lapses, lastReviewedAt };
}

export function parseProgress(
  rawCurrent: string | null,
  rawLegacy: string | null,
  defaults: { system: string; collection: string },
  nowMs = Date.now(),
): ProgressV3 {
  const cur = parse(rawCurrent);
  const src =
    cur && (cur.v === 2 || cur.v === 3)
      ? cur
      : parse(rawLegacy);
  if (!src || (src.v !== 1 && src.v !== 2 && src.v !== 3)) return freshProgress();
  const legacy = src.v === 1;
  const p = freshProgress();
  if (typeof src.lastLesson === 'string' && LESSON_ID.test(src.lastLesson)) p.lastLesson = src.lastLesson;
  const checkpoint = parseCheckpoint(src.checkpoint, LESSON_ID, SIGN_KEY);
  // Older saves shared one slot. These tasks were exclusive to the children's plan.
  if (checkpoint) {
    if (/"(?:tonePick|phraseBuild)"/.test(checkpoint.plan)) p.kidCheckpoint = checkpoint;
    else p.checkpoint = checkpoint;
  }
  const kidCheckpoint = parseCheckpoint(src.kidCheckpoint, LESSON_ID, SIGN_KEY);
  if (kidCheckpoint) p.kidCheckpoint = kidCheckpoint;
  const days = practiceDays(src.kidDays, dayStr(new Date(nowMs)));
  if (days.length) p.kidDays = days;
  p.xp = count(src.xp, 1e7);
  p.streak = count(src.streak, 1e5);
  p.lastDay = typeof src.lastDay === 'string' && DAY.test(src.lastDay) ? src.lastDay : null;

  if (src.done && typeof src.done === 'object' && !Array.isArray(src.done)) {
    for (const [k, v] of Object.entries(src.done as Record<string, unknown>)) {
      const id = legacy && LEGACY_LESSON_ID.test(k) ? `${defaults.collection}/${k}` : k;
      if (LESSON_ID.test(id) && Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 3) p.done[id] = v as number;
    }
  }

  if (Array.isArray(src.stickers)) {
    const keys = src.stickers
      .filter((x): x is string => typeof x === 'string')
      .map((x) => (legacy && !x.includes('/') ? `${defaults.system}/${x}` : x))
      .filter((x) => SIGN_KEY.test(x));
    p.stickers = [...new Set(keys)].slice(0, 10000);
  }

  if (src.cards && typeof src.cards === 'object' && !Array.isArray(src.cards)) {
    let n = 0;
    for (const [k, v] of Object.entries(src.cards as Record<string, unknown>)) {
      if (n >= 10000) break;
      if (!SIGN_KEY.test(k)) continue;
      const parsed = parseCard(v, nowMs);
      if (parsed) {
        p.cards[k] = parsed;
        if (!p.stickers.includes(k)) p.stickers.push(k);
        n++;
      }
    }
  }

  // Ensure every migrated sticker has an SRS card so existing users can immediately review them
  for (const k of p.stickers) {
    if (!p.cards[k]) {
      p.cards[k] = { ...freshCard(nowMs), box: 1, intervalDays: 1, seen: 1, correct: 1, dueAt: nowMs };
    }
  }

  if (src.daily && typeof src.daily === 'object' && !Array.isArray(src.daily)) {
    const d = src.daily as Record<string, unknown>;
    p.daily = {
      date: typeof d.date === 'string' && DAY.test(d.date) ? d.date : '',
      reviewed: count(d.reviewed, 1e5),
      learned: count(d.learned, 1e5),
    };
  }

  if (src.habit && typeof src.habit === 'object' && !Array.isArray(src.habit)) {
    const hb = src.habit as Record<string, unknown>;
    const freezeUsedOn = typeof hb.freezeUsedOn === 'string' && DAY.test(hb.freezeUsedOn) ? hb.freezeUsedOn : undefined;
    const radicalQuests = Array.isArray(hb.radicalQuests)
      ? [...new Set(hb.radicalQuests.filter((x): x is string => typeof x === 'string' && /^[a-z0-9-]{1,24}$/.test(x)))].slice(0, 64)
      : undefined;
    p.habit = {
      freezes: Number.isInteger(hb.freezes) && (hb.freezes as number) >= 0
        ? Math.min(hb.freezes as number, MAX_STREAK_FREEZES)
        : 1,
      ...(freezeUsedOn ? { freezeUsedOn } : {}),
      questDate: typeof hb.questDate === 'string' && DAY.test(hb.questDate) ? hb.questDate : '',
      lessonsToday: count(hb.lessonsToday, 1e4),
      tracedToday: count(hb.tracedToday, 1e4),
      bestComboToday: count(hb.bestComboToday, 1e4),
      questBonusClaimed: hb.questBonusClaimed === true,
      ...(radicalQuests?.length ? { radicalQuests } : {}),
    };
  }

  const album = parseAlbum(src.album);
  if (album) p.album = album;
  return p;
}
