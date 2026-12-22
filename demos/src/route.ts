// Hash routes. Params come from the URL: segments are decoded defensively and pattern-checked here; screens
// then validate them against the loaded catalog/collection. Legacy links (#/theater/马, #/story/3,
// #/lesson/u1-l1) resolve against the default system and collection.
export const reviewModes = ['flashcards', 'quiz', 'tones', 'phrases', 'components', 'reading', 'pinyin', 'match', 'writing', 'weak'] as const;
export type ReviewMode = typeof reviewModes[number];

export type Route =
  | { name: 'home' }
  | { name: 'theater'; sign: string | null }
  | { name: 'story'; collection: string; story: string | null; index: number }
  | { name: 'learn'; collection: string }
  | { name: 'lesson'; collection: string; lesson: string }
  | { name: 'review'; collection: string; mode: ReviewMode }
  | { name: 'book'; collection: string };

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SIGN_ID = /^[^/\s]{1,32}$/;
const REVIEW_MODES = new Set<ReviewMode>(reviewModes);

export function parseRoute(hash: string, defaults: { system: string; collection: string }): Route {
  const [pathPart = '', queryPart = ''] = hash.replace(/^#\/?/, '').split('?', 2);
  const segs = pathPart.split('/').filter(Boolean).map((s) => {
    try { return decodeURIComponent(s); } catch { return ''; }
  });
  const params = new URLSearchParams(queryPart);
  const [name = '', a = '', b = ''] = segs;
  switch (name) {
    case 'theater':
      if (a && b && SLUG.test(a) && SIGN_ID.test(b)) return { name, sign: `${a}/${b}` };
      if (a && !b && SIGN_ID.test(a)) return { name, sign: `${defaults.system}/${a}` };
      return { name, sign: null };
    case 'story':
      if (a && b && SLUG.test(a) && SLUG.test(b)) return { name, collection: a, story: b, index: 1 };
      return { name, collection: defaults.collection, story: null, index: Math.max(1, parseInt(a, 10) || 1) };
    case 'learn':
      return { name, collection: SLUG.test(a) ? a : defaults.collection };
    case 'lesson':
      if (a && b && SLUG.test(a) && SLUG.test(b)) return { name, collection: a, lesson: b };
      return { name, collection: defaults.collection, lesson: SLUG.test(a) ? a : '' };
    case 'review': {
      const qMode = params.get('mode') as ReviewMode | null;
      const segMode = REVIEW_MODES.has(a as ReviewMode) ? (a as ReviewMode) : REVIEW_MODES.has(b as ReviewMode) ? (b as ReviewMode) : null;
      const mode: ReviewMode = (qMode && REVIEW_MODES.has(qMode) ? qMode : segMode) ?? 'flashcards';
      const collection = a && !REVIEW_MODES.has(a as ReviewMode) && SLUG.test(a) ? a : defaults.collection;
      return { name, collection, mode };
    }
    case 'book':
      return { name, collection: SLUG.test(a) ? a : defaults.collection };
    default:
      return { name: 'home' };
  }
}
