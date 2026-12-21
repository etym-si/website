// Reusable etymology helpers: origin-type badges, clickable component breakdown ("character math"),
// and reverse Character Family lookup ("used as a building block in...").
import { h } from '../dom';
import { signText, t, tx, type StrKey } from '../i18n';
import type { CollectionBundle, OriginB, SignBundle, SignSummary } from '../../shared/bundle-types.ts';

const ORIGIN_KEY: Record<string, StrKey> = {
  pictogram: 'originPictogram',
  ideogram: 'originIdeogram',
  'compound-ideogram': 'originCompound',
  'phono-semantic': 'originPhonoSemantic',
  loan: 'originLoan',
  uncertain: 'originUncertain',
};

const ROLE_KEY: Record<string, StrKey> = {
  meaning: 'roleMeaning',
  sound: 'roleSound',
  shape: 'roleShape',
};

export function originLabel(type: string | undefined): string {
  if (!type) return '';
  const k = ORIGIN_KEY[type];
  return k ? t(k) : type;
}

export function roleLabel(role: string): string {
  const k = ROLE_KEY[role];
  return k ? t(k) : role;
}

export function originBadge(type: string | undefined): HTMLElement | null {
  if (!type) return null;
  return h('span', { class: `origin-badge origin-${type}` }, originLabel(type));
}

export function theaterHref(signKey: string): string {
  const slash = signKey.indexOf('/');
  if (slash < 0) return `#/theater/${encodeURIComponent(signKey)}`;
  return `#/theater/${signKey.slice(0, slash)}/${encodeURIComponent(signKey.slice(slash + 1))}`;
}

/** Build a fast lookup map from any simplified or traditional glyph char to its SignSummary in a collection. */
export function buildCharLookup(coll: CollectionBundle): Map<string, SignSummary> {
  const map = new Map<string, SignSummary>();
  for (const sum of Object.values(coll.signs)) {
    map.set(sum.id, sum);
    for (const ch of Object.values(sum.text)) {
      if (!map.has(ch)) map.set(ch, sum);
    }
  }
  return map;
}

/** Find other signs in `coll` that list any form of `sign` among their `origin.parts`. */
export function findCharacterFamily(sign: Pick<SignBundle, 'key' | 'id' | 'text'>, coll: CollectionBundle): SignSummary[] {
  const forms = new Set<string>([sign.id, ...Object.values(sign.text)]);
  const out: SignSummary[] = [];
  for (const u of coll.units) {
    for (const k of u.signs) {
      if (k === sign.key) continue;
      const sum = coll.signs[k];
      if (!sum?.parts?.length) continue;
      if (sum.parts.some((p) => forms.has(p))) out.push(sum);
    }
  }
  return out;
}

/** Visual equation showing how a compound character is constructed: e.g. [女 woman · meaning] + [馬 · sound] = 妈 */
export function componentBreakdown(
  origin: OriginB | undefined,
  resultChar: string,
  lookup?: Map<string, SignSummary>,
  compact = false,
): HTMLElement | null {
  const parts = origin?.parts;
  if (!parts || parts.length === 0) return null;
  const row = h('div', { class: `parts-eq ${compact ? 'compact' : ''}` });
  parts.forEach((p, idx) => {
    if (idx > 0) row.appendChild(h('span', { class: 'parts-op', 'aria-hidden': 'true' }, '+'));
    const linked = lookup?.get(p.char);
    const glossText = p.gloss ? tx(p.gloss) : linked ? tx(linked.meaning) : '';
    const inner = [
      h('span', { class: 'part-char', lang: 'zh' }, p.char),
      h('span', { class: 'part-meta' },
        glossText ? h('span', { class: 'part-gloss' }, glossText) : null,
        h('span', { class: `part-role role-${p.role}` }, roleLabel(p.role))),
    ];
    if (linked && !compact) {
      row.appendChild(h('a', {
        href: theaterHref(linked.key),
        class: `part-chip linked role-${p.role}`,
        'aria-label': `${p.char} ${linked.reading} ${glossText}`,
      }, ...inner));
    } else {
      row.appendChild(h('span', { class: `part-chip role-${p.role}` }, ...inner));
    }
  });
  row.append(
    h('span', { class: 'parts-op', 'aria-hidden': 'true' }, '='),
    h('span', { class: 'part-result', lang: 'zh' }, resultChar),
  );
  return row;
}

/** Section displaying all other signs in the corpus that use this character as a component. */
export function characterFamilyBox(sign: SignBundle, coll: CollectionBundle): HTMLElement | null {
  const family = findCharacterFamily(sign, coll);
  if (family.length === 0) return null;
  const chips = family.slice(0, 24).map((s) =>
    h('a', { href: theaterHref(s.key), class: 'family-chip' },
      h('span', { class: 'family-char', lang: 'zh' }, signText(s.text)),
      h('span', { class: 'family-meta' },
        h('span', { class: 'family-pinyin' }, s.reading),
        h('span', { class: 'family-meaning' }, tx(s.meaning)))),
  );
  return h('section', { class: 'family-box' },
    h('h3', {}, `🧩 ${t('usedInTitle')} (${family.length})`),
    h('div', { class: 'family-grid' }, ...chips),
  );
}
