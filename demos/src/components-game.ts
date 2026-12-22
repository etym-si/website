// Pure component / radical detective game builder (zero DOM imports).
// Groups characters by shared semantic/phonetic building blocks so learners discover reusable patterns.
import { RADICAL_FAMILY_DEFS, visibleMembers } from './radical-families.ts';
import type { CollectionBundle, L10n, SignSummary } from '../shared/bundle-types.ts';

export interface ComponentRound {
  part: string;
  variants?: readonly string[];
  partKey?: string;
  partReading?: string;
  partMeaning?: L10n;
  targets: string[]; // 2..3 sign keys containing `part`
  options: string[]; // up to 6 unique sign keys (targets + non-matching distractors)
}

export interface ComponentGrade {
  exact: boolean;
  missed: string[];
  extra: string[];
}

function shuffleWith<T>(items: readonly T[], rng: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Map any glyph form (Hans/Hant/id) to its SignSummary inside a collection. */
function indexByGlyph(coll: CollectionBundle): Map<string, SignSummary> {
  const byGlyph = new Map<string, SignSummary>();
  for (const sum of Object.values(coll.signs)) {
    byGlyph.set(sum.id, sum);
    for (const ch of Object.values(sum.text)) {
      if (!byGlyph.has(ch)) byGlyph.set(ch, sum);
    }
  }
  return byGlyph;
}

/**
 * Build interactive radical/component spotting rounds from a collection.
 * Each round spotlights a building block shared by >= 2 characters and pairs them with clean distractors.
 */
export function buildComponentRounds(
  coll: CollectionBundle,
  opts: { script?: 'Hans' | 'Hant'; preferredKeys?: readonly string[]; maxRounds?: number; boardSize?: number; rng?: () => number } = {},
): ComponentRound[] {
  const rng = opts.rng ?? Math.random;
  const maxRounds = opts.maxRounds ?? 6;
  const boardSize = opts.boardSize ?? 6;
  const byGlyph = indexByGlyph(coll);
  const allKeys = coll.units.flatMap((u) => u.signs).filter((k) => !!coll.signs[k]);
  const preferred = new Set(opts.preferredKeys ?? []);

  // Group sign keys by component char
  const groups = new Map<string, string[]>();
  for (const key of allKeys) {
    const sum = coll.signs[key];
    if (!sum?.parts?.length) continue;
    const seenParts = new Set<string>();
    for (const part of sum.parts) {
      if (!part || seenParts.has(part)) continue;
      seenParts.add(part);
      const list = groups.get(part) ?? [];
      list.push(key);
      groups.set(part, list);
    }
  }

  // Score candidate components: prefer ones with a known character entry and overlap with preferredKeys
  const candidates = [...groups.entries()]
    .filter(([, members]) => members.length >= 2)
    .map(([part, members]) => {
      const prefHits = members.filter((k) => preferred.has(k)).length;
      const linked = byGlyph.get(part);
      return { part, members, linked, score: prefHits * 10 + (linked ? 5 : 0) + Math.min(members.length, 6) };
    })
    .sort((a, b) => b.score - a.score || a.part.localeCompare(b.part));

  const rounds: ComponentRound[] = [];
  for (const cand of candidates) {
    if (rounds.length >= maxRounds) break;
    const family = RADICAL_FAMILY_DEFS.find(f => f.variants.includes(cand.part));
    const members = family ? visibleMembers(family, cand.members, opts.script ?? 'Hans') : cand.members;
    if (members.length < 2) continue;
    const sortedMembers = [
      ...members.filter((k) => preferred.has(k)),
      ...shuffleWith(members.filter((k) => !preferred.has(k)), rng),
    ];
    const targetCount = Math.min(sortedMembers.length, sortedMembers.length >= 3 ? 3 : 2);
    const targets = sortedMembers.slice(0, targetCount);
    const memberSet = new Set(cand.members);
    const partForms = new Set<string>([...(family?.variants ?? [cand.part]), ...(cand.linked ? Object.values(cand.linked.text) : [])]);

    // Distractors must NOT contain this component and must not be the component character itself
    const distractorPool = shuffleWith(
      allKeys.filter((k) => {
        if (memberSet.has(k)) return false;
        const s = coll.signs[k];
        if (!s) return false;
        if (Object.values(s.text).some((ch) => partForms.has(ch))) return false;
        return !s.parts?.some((p) => partForms.has(p));
      }),
      rng,
    );
    const distractors = distractorPool.slice(0, Math.max(0, boardSize - targets.length));
    if (distractors.length < 2) continue;

    rounds.push({
      part: cand.part,
      variants: family?.variants,
      partKey: cand.linked?.key,
      partReading: cand.linked?.reading,
      partMeaning: cand.linked?.meaning,
      targets,
      options: shuffleWith([...targets, ...distractors], rng),
    });
  }

  return rounds;
}

/** Grade a multi-select component detective submission. */
export function gradeComponentSelection(
  selectedKeys: readonly string[],
  targets: readonly string[],
): ComponentGrade {
  const sel = new Set(selectedKeys);
  const tgt = new Set(targets);
  const missed = targets.filter((k) => !sel.has(k));
  const extra = [...sel].filter((k) => !tgt.has(k));
  return { exact: missed.length === 0 && extra.length === 0, missed, extra };
}
