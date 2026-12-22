// Pure Semantic-Radical & Phonetic Family Quest builder (zero DOM imports for direct Node testing).
// Groups real characters from the corpus by shared semantic radicals (merging standalone & side forms
// such as 水/氵, 心/忄, 人/亻, 手/扌, 火/灬) and phonetic families (青, 也) for guided 3-stage quests.
import type { CollectionBundle, L10n, SignSummary } from '../shared/bundle-types.ts';
import type { ComponentRound } from './components-game.ts';
import type { CardProgress } from './srs.ts';

export type RadicalFamilyKind = 'semantic' | 'phonetic';

export interface RadicalFamilyDef {
  id: string;
  glyph: string; // canonical display glyph (e.g. 水)
  variants: string[]; // all component forms matched in sign.parts (e.g. ['水', '氵'])
  kind: RadicalFamilyKind;
  color: string;
  title: L10n;
  clue: L10n;
  /** Sign keys whose modern glyph no longer visibly displays the radical (excluded from Stage 2 visual spotting, never used as distractors). */
  spotExclude?: readonly string[];
  /** Sign keys whose Simplified (Hans) form dropped or altered the visible radical (e.g. 凉 uses 冫, 爱 drops 心, 电 drops 雨). */
  spotExcludeHans?: readonly string[];
  spotExcludeHant?: readonly string[];
}

export interface RadicalFamily extends RadicalFamilyDef {
  partKey?: string;
  partReading?: string;
  members: string[]; // sign keys in the collection belonging to this family
  learnedCount: number;
  masteredCount: number;
  pct: number;
  questDone: boolean;
}

export interface RadicalInferenceQuestion {
  targetKey: string;
  optionKeys: string[]; // 4 distinct sign keys (target + 3 out-of-family distractors)
  parts: string[];
}

export const RADICAL_FAMILY_DEFS: readonly RadicalFamilyDef[] = [
  {
    id: 'water', glyph: '水', variants: ['水', '氵'], kind: 'semantic', color: '#0284c7',
    spotExcludeHans: ['han/凉'],
    title: { en: 'Water & Rivers', 'zh-Hans': '水与河流', 'zh-Hant': '水與河流' },
    clue: { en: 'Three drops (氵) or 水 signal liquids, washing, oceans, and flow.', 'zh-Hans': '三点水（氵）或「水」常表示液体、清洗、江海和流动。', 'zh-Hant': '三點水（氵）或「水」常表示液體、清洗、江海與流動。' },
  },
  {
    id: 'wood', glyph: '木', variants: ['木'], kind: 'semantic', color: '#15803d',
    spotExcludeHans: ['han/乐'],
    title: { en: 'Trees & Wood', 'zh-Hans': '树木与器物', 'zh-Hant': '樹木與器物' },
    clue: { en: '木 points to trees, forests, and wooden furniture like tables and chairs.', 'zh-Hans': '「木」与树木、森林以及桌椅杯床等木制品有关。', 'zh-Hant': '「木」與樹木、森林以及桌椅杯床等木製品有關。' },
  },
  {
    id: 'fire', glyph: '火', variants: ['火', '灬'], kind: 'semantic', color: '#dc2626',
    spotExclude: ['han/光', 'han/赤'],
    title: { en: 'Fire & Light', 'zh-Hans': '火焰与光明', 'zh-Hant': '火焰與光明' },
    clue: { en: '火 and four sparks (灬) connect to heat, lamps, flames, and brightness.', 'zh-Hans': '「火」与四点底（灬）常表示热、灯火、光亮与燃烧。', 'zh-Hant': '「火」與四點底（灬）常表示熱、燈火、光亮與燃燒。' },
  },
  {
    id: 'heart', glyph: '心', variants: ['心', '忄'], kind: 'semantic', color: '#db2777',
    spotExcludeHans: ['han/爱'],
    title: { en: 'Heart & Feelings', 'zh-Hans': '心灵与情感', 'zh-Hant': '心靈與情感' },
    clue: { en: '心 and standing heart (忄) mark thoughts, memories, fear, and love.', 'zh-Hans': '「心」与竖心旁（忄）常与思考、想念、情绪和爱有关。', 'zh-Hant': '「心」與豎心旁（忄）常與思考、想念、情緒和愛有關。' },
  },
  {
    id: 'mouth', glyph: '口', variants: ['口'], kind: 'semantic', color: '#d97706',
    spotExclude: ['han/去', 'han/共'],
    spotExcludeHant: ['han/听'],
    title: { en: 'Mouth & Voice', 'zh-Hans': '口与声音', 'zh-Hant': '口與聲音' },
    clue: { en: '口 appears in eating, calling, blowing, listening, and spoken particles.', 'zh-Hans': '「口」常出现在吃喝、呼叫、吹奏、声音和语气词中。', 'zh-Hant': '「口」常出現在吃喝、呼叫、吹奏、聲音與語氣詞中。' },
  },
  {
    id: 'person', glyph: '人', variants: ['人', '亻'], kind: 'semantic', color: '#4f46e5',
    spotExclude: ['han/老', 'han/北', 'han/千', 'han/寒', 'han/年', 'han/重'],
    spotExcludeHans: ['han/备'],
    title: { en: 'People & Actions', 'zh-Hans': '人与行为', 'zh-Hant': '人與行為' },
    clue: { en: '人 and standing person (亻) link to people, pronouns, resting, and work.', 'zh-Hans': '「人」与单人旁（亻）常表示人称、居住、休息与动作。', 'zh-Hant': '「人」與單人旁（亻）常表示人稱、居住、休息與動作。' },
  },
  {
    id: 'speech', glyph: '言', variants: ['言', '讠'], kind: 'semantic', color: '#0d9488',
    title: { en: 'Words & Speaking', 'zh-Hans': '言语与表达', 'zh-Hant': '言語與表達' },
    clue: { en: '言 / 讠 marks speaking, asking, thanking, reading, and remembering.', 'zh-Hans': '「言 / 讠」常表示说话、提问、道谢、朗读与认识。', 'zh-Hant': '「言 / 讠」常表示說話、提問、道謝、朗讀與認識。' },
  },
  {
    id: 'sun', glyph: '日', variants: ['日'], kind: 'semantic', color: '#ea580c',
    spotExclude: ['han/期', 'han/习'],
    title: { en: 'Sun & Time', 'zh-Hans': '太阳与时间', 'zh-Hant': '太陽與時間' },
    clue: { en: '日 signals sunlight, bright skies, seasons, mornings, and evenings.', 'zh-Hans': '「日」多与阳光、晴朗、季节、早晚和时间有关。', 'zh-Hant': '「日」多與陽光、晴朗、季節、早晚與時間有關。' },
  },
  {
    id: 'roof', glyph: '宀', variants: ['宀'], kind: 'semantic', color: '#7c3aed',
    spotExclude: ['han/向', 'han/最'],
    spotExcludeHans: ['han/写'],
    title: { en: 'Roof & Home', 'zh-Hans': '屋顶与家园', 'zh-Hant': '屋頂與家園' },
    clue: { en: '宀 pictures a roof over a home — family, peace, guests, and treasures inside.', 'zh-Hans': '宝盖头（宀）像屋顶，常与家、安全、客人、宝物有关。', 'zh-Hant': '寶蓋頭（宀）像屋頂，常與家、安全、客人、寶物有關。' },
  },
  {
    id: 'woman', glyph: '女', variants: ['女'], kind: 'semantic', color: '#e11d48',
    title: { en: 'Family & Care', 'zh-Hans': '家人与美好', 'zh-Hant': '家人與美好' },
    clue: { en: '女 connects family members (mom, sisters, grandma) and warmth (好, 安).', 'zh-Hans': '「女」常出现在妈妈、姐妹、奶奶以及「好、安」等字中。', 'zh-Hant': '「女」常出現在媽媽、姐妹、奶奶以及「好、安」等字中。' },
  },
  {
    id: 'hand', glyph: '手', variants: ['手', '扌'], kind: 'semantic', color: '#2563eb',
    spotExclude: ['han/看'],
    title: { en: 'Hands & Doing', 'zh-Hans': '手与动作', 'zh-Hant': '手與動作' },
    clue: { en: '手 and side hand (扌) indicate actions done by hand: push, catch, hold, find.', 'zh-Hans': '「手」与提手旁（扌）表示拍打、寻找、接住、推开等手上动作。', 'zh-Hant': '「手」與提手旁（扌）表示拍打、尋找、接住、推開等手上動作。' },
  },
  {
    id: 'eye', glyph: '目', variants: ['目'], kind: 'semantic', color: '#0891b2',
    spotExcludeHans: ['han/见'],
    title: { en: 'Eyes & Seeing', 'zh-Hans': '眼睛与观察', 'zh-Hant': '眼睛與觀察' },
    clue: { en: '目 pictures an eye — looking, sleeping, straight sight, and eyeballs.', 'zh-Hans': '「目」像一只眼睛，常与看、睡眠、直视和眼睛有关。', 'zh-Hant': '「目」像一隻眼睛，常與看、睡眠、直視和眼睛有關。' },
  },
  {
    id: 'walk', glyph: '辶', variants: ['辵', '辶'], kind: 'semantic', color: '#059669',
    title: { en: 'Walking & Paths', 'zh-Hans': '行走与道路', 'zh-Hant': '行走與道路' },
    clue: { en: '辶 (road + foot) appears in moving forward, passing by, returning, and distance.', 'zh-Hans': '走之底（辶）像脚步走在路上，常表示前进、经过、返回与远近。', 'zh-Hant': '走之底（辶）像腳步走在路上，常表示前進、經過、返回與遠近。' },
  },
  {
    id: 'earth', glyph: '土', variants: ['土'], kind: 'semantic', color: '#b45309',
    spotExclude: ['han/对'],
    title: { en: 'Earth & Ground', 'zh-Hans': '土地与大地', 'zh-Hant': '土地與大地' },
    clue: { en: '土 links to ground, sitting on the earth, chunks of soil, and places.', 'zh-Hans': '「土」常表示大地、坐落、土块与地面相关的事物。', 'zh-Hant': '「土」常表示大地、坐落、土塊與地面相關的事物。' },
  },
  {
    id: 'rain', glyph: '雨', variants: ['雨'], kind: 'semantic', color: '#0369a1',
    spotExcludeHans: ['han/电'],
    title: { en: 'Rain & Weather', 'zh-Hans': '雨水与天气', 'zh-Hant': '雨水與天氣' },
    clue: { en: '雨 sits at the top of sky and weather words like snow, thunder, and lightning.', 'zh-Hans': '雨字头（雨）常在字上方，表示雪、雷、电等天气现象。', 'zh-Hant': '雨字頭（雨）常在字上方，表示雪、雷、電等天氣現象。' },
  },
  {
    id: 'grass', glyph: '艹', variants: ['艹', '艸'], kind: 'semantic', color: '#16a34a',
    spotExclude: ['han/春'],
    title: { en: 'Grass & Plants', 'zh-Hans': '草木与植物', 'zh-Hant': '草木與植物' },
    clue: { en: '艹 pictures two sprouts — flowers, grass, tea, and leafy plants.', 'zh-Hans': '草字头（艹）像两株嫩芽，常与花草、植物有关。', 'zh-Hant': '草字頭（艹）像兩株嫩芽，常與花草、植物有關。' },
  },
  {
    id: 'qing', glyph: '青', variants: ['青'], kind: 'phonetic', color: '#0f766e',
    title: { en: 'The “qīng” Sound Family', 'zh-Hans': '「青」字族（声旁家族）', 'zh-Hant': '「青」字族（聲旁家族）' },
    clue: { en: 'Add a meaning radical to 青 to switch meaning while keeping a qing/jing sound: 晴, 清, 睛, 请.', 'zh-Hans': '给「青」换上不同偏旁，读音相近、意思却清晰变化：晴、清、睛、请。', 'zh-Hant': '給「青」換上不同偏旁，讀音相近、意思卻清晰變化：晴、清、睛、請。' },
  },
  {
    id: 'ye', glyph: '也', variants: ['也'], kind: 'phonetic', color: '#9333ea',
    title: { en: 'The “也” Character Family', 'zh-Hans': '「也」字族', 'zh-Hant': '「也」字族' },
    clue: { en: 'Pair 也 with 亻 (he), 女 (she), or 土 (earth) to unlock 3 everyday words at once!', 'zh-Hans': '用「也」搭配 亻（他）、女（她）、土（地），一次记住三个高频字！', 'zh-Hant': '用「也」搭配 亻（他）、女（她）、土（地），一次記住三個高頻字！' },
  },
];

/** Some historic components cannot be spotted in the learner's modern glyph. */
export function visibleMembers(family: RadicalFamilyDef, keys: readonly string[], script: 'Hans' | 'Hant'): string[] {
  const omitted = script === 'Hans' ? family.spotExcludeHans : family.spotExcludeHant;
  return keys.filter(key => !family.spotExclude?.includes(key) && !omitted?.includes(key));
}

function shuffleWith<T>(items: readonly T[], rng: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function findSignForVariants(coll: CollectionBundle, variants: readonly string[]): SignSummary | undefined {
  const set = new Set(variants);
  for (const sum of Object.values(coll.signs)) {
    if (set.has(sum.id) || Object.values(sum.text).some((ch) => set.has(ch))) return sum;
  }
  return undefined;
}

/**
 * Derive all playable semantic & phonetic radical families from a collection's real component graph.
 * Only families with >= 3 member characters in `coll` are returned.
 */
export function buildRadicalFamilies(
  coll: CollectionBundle,
  cards: Record<string, CardProgress> = {},
  completedIds: readonly string[] = [],
): RadicalFamily[] {
  const doneSet = new Set(completedIds);
  const allKeys = coll.units.flatMap((u) => u.signs).filter((k) => !!coll.signs[k]);
  const families: RadicalFamily[] = [];

  for (const def of RADICAL_FAMILY_DEFS) {
    const varSet = new Set(def.variants);
    const members = allKeys.filter((k) => coll.signs[k]?.parts?.some((p) => varSet.has(p)));
    if (members.length < 3) continue;
    const learnedCount = members.filter((k) => !!cards[k]).length;
    const masteredCount = members.filter((k) => (cards[k]?.box ?? 0) >= 4).length;
    const linked = findSignForVariants(coll, def.variants);
    families.push({
      ...def,
      partKey: linked?.key,
      partReading: linked?.reading,
      members,
      learnedCount,
      masteredCount,
      pct: Math.round((learnedCount / members.length) * 100),
      questDone: doneSet.has(def.id),
    });
  }
  return families;
}

/**
 * Build a targeted 6-tile Component Detective round for one specific RadicalFamily.
 * Picks visually transparent targets for the active script (`Hans` or `Hant`) and guarantees
 * distractors never contain ANY variant or etymological member of this radical family.
 */
export function buildFamilyQuestRound(
  coll: CollectionBundle,
  family: RadicalFamily,
  rng: () => number = Math.random,
  script: 'Hans' | 'Hant' = 'Hans',
): ComponentRound | null {
  const allKeys = coll.units.flatMap((u) => u.signs).filter((k) => !!coll.signs[k]);
  const memberSet = new Set(family.members);
  const varSet = new Set(family.variants);
  const linked = family.partKey ? coll.signs[family.partKey] : undefined;
  if (linked) {
    for (const ch of Object.values(linked.text)) varSet.add(ch);
  }

  const targets = shuffleWith(visibleMembers(family, family.members, script), rng).slice(0, 3);
  if (targets.length < 2) return null;

  const distractors = shuffleWith(
    allKeys.filter((k) => {
      if (memberSet.has(k)) return false;
      const sum = coll.signs[k];
      if (!sum) return false;
      if (Object.values(sum.text).some((ch) => varSet.has(ch))) return false;
      return !sum.parts?.some((p) => varSet.has(p));
    }),
    rng,
  ).slice(0, 6 - targets.length);
  if (distractors.length < 2) return null;

  return {
    part: family.variants.length > 1 ? family.variants.join(' / ') : family.glyph,
    partKey: family.partKey,
    partReading: family.partReading,
    partMeaning: family.title,
    targets,
    options: shuffleWith([...targets, ...distractors], rng),
  };
}

/**
 * Build "Use the radical clue to infer meaning" quiz questions for Stage 3 of a family quest.
 * Distractors come from OUTSIDE the family with distinct English meanings so the radical clue truly helps.
 */
export function buildFamilyInferenceQuestions(
  coll: CollectionBundle,
  family: RadicalFamily,
  count = 3,
  rng: () => number = Math.random,
): RadicalInferenceQuestion[] {
  const allKeys = coll.units.flatMap((u) => u.signs).filter((k) => !!coll.signs[k]);
  const memberSet = new Set(family.members);
  const outsidePool = allKeys.filter((k) => !memberSet.has(k));
  const pickedTargets = shuffleWith(family.members, rng).slice(0, Math.min(count, family.members.length));
  const questions: RadicalInferenceQuestion[] = [];

  for (const targetKey of pickedTargets) {
    const target = coll.signs[targetKey];
    if (!target) continue;
    const seenMeanings = new Set<string>([target.meaning.en.toLowerCase()]);
    const distractors: string[] = [];
    for (const dk of shuffleWith(outsidePool, rng)) {
      const m = coll.signs[dk]?.meaning.en.toLowerCase();
      if (!m || seenMeanings.has(m)) continue;
      seenMeanings.add(m);
      distractors.push(dk);
      if (distractors.length === 3) break;
    }
    if (distractors.length < 3) continue;
    questions.push({
      targetKey,
      optionKeys: shuffleWith([targetKey, ...distractors], rng),
      parts: target.parts ?? [family.glyph],
    });
  }
  return questions;
}
