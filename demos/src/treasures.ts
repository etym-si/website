import { dayIndex } from './quests.ts';

// The order matches the twelve pictures in the sticker sheet. All have recordings in the starter course.
export const pictures = [...'日山水木鸟火竹鱼马象云伞'];
export interface Album { earned: string[]; lastHunt?: string }

export function parseAlbum(value: unknown): Album | undefined {
  if (!value || typeof value !== 'object') return;
  const { earned, lastHunt } = value as Record<string, unknown>;
  if (!Array.isArray(earned)) return;
  const valid = pictures.filter(ch => earned.includes(ch));
  if (!valid.length) return;
  return { earned: valid, ...(typeof lastHunt === 'string' && dayIndex(lastHunt) !== null ? { lastHunt } : {}) };
}

/** Three picture matches per day. Missed days never remove a sticker or block a new one. */
export function treasureHunt(date: string, album?: Album) {
  const day = dayIndex(date) ?? 0;
  const at = (offset: number) => pictures[((day + offset) % pictures.length + pictures.length) % pictures.length];
  const sequence = pictures.map((_, i) => at(i));
  const prize = sequence.find(ch => !album?.earned.includes(ch)) ?? at(0);
  const targets = [...sequence.filter(ch => ch !== prize).slice(0, 2), prize];
  const rounds = targets.map((target, i) => {
    const others = [...sequence.slice(3), ...sequence.slice(0, 3)].filter(ch => ch !== target);
    const choices = others.slice(2 * i, 2 * i + 2);
    choices.splice(Math.abs(day + i * 2) % 3, 0, target);
    return { target, choices };
  });
  return { prize, rounds, completed: album?.lastHunt === date };
}
