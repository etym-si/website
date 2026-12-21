// Interactive lesson runner: multi-modal active recall (evolution meet, meaning, pinyin/tones,
// components, listening with slow replay, matching pairs, timeline ordering, stroke tracing),
// rich comparative feedback, combo streaks, missed-item retry loop, and SRS mastery updates.
import { h, s } from '../dom';
import { signText, t, tx } from '../i18n';
import { settings } from '../settings';
import { button, confetti, mascot, setPageTitle, speakerButton, timeline } from '../ui/common';
import { completeLesson, isUnlocked, progress, todayReviewedCount, type Award } from '../progress';
import { staticGlyph } from '../glyphs';
import { buildPicture } from '../picture';
import { buildPinyinOptions } from '../pinyin';
import { Stage } from '../engine/stage';
import { Player } from '../engine/player';
import { chime, hasPronunciations, prepareSection, setSpeechSpeed, speakLine, type Section } from '../audio';
import { storyPlayer } from './story';
import { artifactCard, artifactList, cardItems } from '../ui/artifact';
import { buildCharLookup, componentBreakdown, originBadge } from '../ui/etymology';
import { createWritingPad } from '../ui/writing-pad';
import { loadCollection, loadSign, loadStory, stageMeta, system } from '../content';
import { firstGlyph, signGlyph, signSource } from '../play-source';
import type { CollectionBundle, GlyphData, LessonB, SignBundle, SignSummary, SystemB, UnitB } from '../../shared/bundle-types.ts';

type ExKind =
  | 'meet'
  | 'picture'
  | 'ancient'
  | 'parts'
  | 'meaningToChar'
  | 'charToMeaning'
  | 'charToPinyin'
  | 'listen'
  | 'order'
  | 'match'
  | 'trace';

interface Ex {
  kind: ExKind;
  chars: string[]; // sign keys; chars[0] is the target; `match` uses all
}

interface ExResult {
  correct: boolean;
  targetKey: string;
  pickedKey?: string;
  pickedLabel?: string;
}

interface ExApi {
  done: (res: ExResult) => void;
  miss: (key: string) => void;
  setFooter: (el: HTMLElement | null) => void;
}

interface Ctx {
  coll: CollectionBundle;
  sys: SystemB;
  unit: UnitB;
  lesson: LessonB;
  bundles: Map<string, SignBundle>;
  lookup: Map<string, SignSummary>;
  section: Section | null;
}

const shuffle = <T>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const disp = (ctx: Ctx, key: string) => signText(ctx.coll.signs[key]?.text ?? {});
const reading = (ctx: Ctx, key: string) => ctx.coll.signs[key]?.reading ?? '';
const meaning = (ctx: Ctx, key: string) => tx(ctx.coll.signs[key]?.meaning ?? {});
const hasAncient = (ctx: Ctx, key: string) => (ctx.bundles.get(key)?.forms.length ?? 0) > 0;
const hasParts = (ctx: Ctx, key: string) => (ctx.bundles.get(key)?.origin?.parts?.length ?? 0) >= 2;
const hasPicture = (ctx: Ctx, key: string) => !!ctx.bundles.get(key)?.picture;

const say = (ctx: Ctx, key: string, slow = false): Promise<void> => {
  if (slow) setSpeechSpeed(0.7);
  return speakLine(ctx.section, ctx.coll.signs[key]?.clip, disp(ctx, key), 'zh').finally(() => {
    if (slow) setSpeechSpeed(1);
  });
};

const ancientGlyphOf = (ctx: Ctx, key: string): GlyphData | undefined => {
  const b = ctx.bundles.get(key);
  return b && b.forms.length > 0 ? firstGlyph(b, ctx.sys) : undefined;
};

function orderStagesCount(ctx: Ctx, key: string): number {
  const b = ctx.bundles.get(key);
  if (!b) return 0;
  const stages = [...new Set(b.forms.map((f) => f.stage))].filter((st) => stageMeta(b.system, st)?.quiz !== false);
  const modern = ctx.sys.stages.find((st) => st.kind === 'strokes');
  return stages.slice(0, 3).length + (modern && signGlyph(b, ctx.sys, { stage: modern.id }) ? 1 : 0);
}

/** Pick the strongest visual recognition exercise this specific sign genuinely supports. */
function visualRecKind(ctx: Ctx, key: string): ExKind {
  if (hasPicture(ctx, key)) return 'picture';
  if (hasParts(ctx, key)) return 'parts';
  if (hasAncient(ctx, key)) return 'ancient';
  return 'meaningToChar';
}

function buildQueue(ctx: Ctx): Ex[] {
  const canListen = settings().sound && hasPronunciations(ctx.coll.audio);
  const { lesson, unit } = ctx;

  if (lesson.kind === 'learn') {
    const [a, b] = lesson.signs;
    const extra = shuffle(unit.signs.filter((c) => c !== a && c !== b))[0];
    if (!b) {
      const q: Ex[] = [
        { kind: 'meet', chars: [a] },
        { kind: visualRecKind(ctx, a), chars: [a] },
        { kind: 'charToMeaning', chars: [a] },
        { kind: 'charToPinyin', chars: [a] },
        { kind: canListen ? 'listen' : 'meaningToChar', chars: [a] },
      ];
      if (orderStagesCount(ctx, a) >= 3) q.push({ kind: 'order', chars: [a] });
      if (extra) q.push({ kind: 'match', chars: shuffle([a, extra]) });
      q.push({ kind: 'trace', chars: [a] });
      return q;
    }

    const q: Ex[] = [
      { kind: 'meet', chars: [a] },
      { kind: visualRecKind(ctx, a), chars: [a] },
      { kind: 'meet', chars: [b] },
      { kind: visualRecKind(ctx, b), chars: [b] },
      { kind: 'charToMeaning', chars: [a] },
      { kind: 'charToPinyin', chars: [b] },
      { kind: canListen ? 'listen' : 'meaningToChar', chars: [a] },
      { kind: orderStagesCount(ctx, b) >= 3 ? 'order' : 'meaningToChar', chars: [b] },
      { kind: 'match', chars: shuffle(extra ? [a, b, extra] : [a, b]) },
      { kind: 'trace', chars: [a] },
    ];
    return q;
  }

  // Unit Review lesson: mixed active recall across every sign in the unit
  const cs = shuffle(lesson.signs);
  const singles: Ex[] = cs.map((c, i) => {
    const mod = i % 5;
    if (mod === 0) return { kind: 'meaningToChar', chars: [c] };
    if (mod === 1) return { kind: 'charToMeaning', chars: [c] };
    if (mod === 2) return { kind: 'charToPinyin', chars: [c] };
    if (mod === 3) return { kind: canListen ? 'listen' : visualRecKind(ctx, c), chars: [c] };
    return { kind: visualRecKind(ctx, c), chars: [c] };
  });
  const matches: Ex[] = [];
  for (let i = 0; i + 1 < cs.length; i += 3) matches.push({ kind: 'match', chars: cs.slice(i, i + 3) });
  return [...shuffle<Ex>([...singles, ...matches.slice(0, 1)]), ...matches.slice(1), { kind: 'trace', chars: [cs[0]] }];
}

function signPoolFor(ctx: Ctx, target: string, n = 4): string[] {
  const sameUnit = ctx.unit.signs.filter((c) => c !== target && ctx.coll.signs[c]);
  const learned = progress().stickers.filter((c) => c !== target && ctx.coll.signs[c] && !sameUnit.includes(c));
  const fallbackAll = Object.keys(ctx.coll.signs).filter((c) => c !== target && !sameUnit.includes(c) && !learned.includes(c));
  const distractors = [...shuffle(sameUnit), ...shuffle(learned), ...shuffle(fallbackAll)].slice(0, Math.max(1, n - 1));
  return shuffle([target, ...distractors]);
}

const promptEl = (text: string) => h('h2', { class: 'prompt' }, text);

/** Multiple choice of characters (1-4 keyboard shortcuts supported via data-key). */
function charChoices(ctx: Ctx, target: string, api: ExApi, count = 4): HTMLElement {
  const opts = signPoolFor(ctx, target, count);
  const btns: HTMLButtonElement[] = [];
  const row = h('div', { class: `choices ${opts.length === 3 ? 'cols-3' : ''}`, 'data-answer': disp(ctx, target) });
  opts.forEach((c, idx) => {
    const b = h('button', {
      type: 'button',
      class: 'choice',
      'data-key': String(idx + 1),
      lang: 'zh',
      'aria-label': `${disp(ctx, c)} ${reading(ctx, c)}`,
      onclick: () => {
        btns.forEach((x) => { x.disabled = true; });
        const ok = c === target;
        b.classList.add(ok ? 'right' : 'wrong');
        btns[opts.indexOf(target)].classList.add('right');
        void say(ctx, target);
        api.done({ correct: ok, targetKey: target, pickedKey: c });
      },
    }, h('span', { class: 'choice-char' }, disp(ctx, c)));
    btns.push(b);
    row.appendChild(b);
  });
  return row;
}

/** Multiple choice of localized text strings (meanings or pinyin). */
function textChoices(
  items: { label: string; isTarget: boolean; cls: string }[],
  targetKey: string,
  api: ExApi,
  ctx: Ctx,
): HTMLElement {
  const targetLabel = items.find((i) => i.isTarget)?.label ?? '';
  const btns: HTMLButtonElement[] = [];
  const row = h('div', { class: 'choices text-choices', 'data-answer': targetLabel });
  items.forEach((item, idx) => {
    const b = h('button', {
      type: 'button',
      class: 'choice',
      'data-key': String(idx + 1),
      onclick: () => {
        btns.forEach((x) => { x.disabled = true; });
        b.classList.add(item.isTarget ? 'right' : 'wrong');
        const rightIdx = items.findIndex((x) => x.isTarget);
        if (rightIdx >= 0) btns[rightIdx].classList.add('right');
        void say(ctx, targetKey);
        api.done({ correct: item.isTarget, targetKey, pickedLabel: item.label });
      },
    }, h('span', { class: item.cls }, item.label));
    btns.push(b);
    row.appendChild(b);
  });
  return row;
}

function renderExercise(ex: Ex, host: HTMLElement, api: ExApi, ctx: Ctx): () => void {
  const key = ex.chars[0];
  switch (ex.kind) {
    case 'meet': return meet(ctx, key, host, api);
    case 'picture': {
      const pic = ctx.bundles.get(key)?.picture;
      if (!pic) return renderExercise({ ...ex, kind: 'meaningToChar' }, host, api, ctx);
      const art = s('svg', { viewBox: '0 0 300 300', width: 205, height: 205, class: 'pic-svg ambient-on', role: 'img', 'aria-label': meaning(ctx, key) }, buildPicture(pic.tree));
      host.append(promptEl(t('qPicture')), h('div', { class: 'q-art' }, art), charChoices(ctx, key, api, 4));
      return () => {};
    }
    case 'ancient': {
      const g = ancientGlyphOf(ctx, key);
      if (!g) return renderExercise({ ...ex, kind: 'meaningToChar' }, host, api, ctx);
      const art = h('div', { class: 'q-art ink-card' }, staticGlyph(g, 184));
      host.append(promptEl(t('qAncient')), art, charChoices(ctx, key, api, 4));
      return () => {};
    }
    case 'parts': {
      const b = ctx.bundles.get(key);
      const parts = b?.origin?.parts;
      if (!b || !parts || parts.length < 2) return renderExercise({ ...ex, kind: 'meaningToChar' }, host, api, ctx);
      const eq = h('div', { class: 'parts-eq' });
      parts.forEach((p, idx) => {
        if (idx > 0) eq.appendChild(h('span', { class: 'parts-op', 'aria-hidden': 'true' }, '+'));
        const linked = ctx.lookup.get(p.char);
        const gloss = p.gloss ? tx(p.gloss) : linked ? tx(linked.meaning) : '';
        eq.appendChild(h('span', { class: `part-chip role-${p.role}` },
          h('span', { class: 'part-char', lang: 'zh' }, p.char),
          gloss ? h('span', { class: 'part-gloss' }, gloss) : null));
      });
      host.append(
        promptEl(t('qParts')),
        h('div', { class: 'prompt-card' }, eq, h('div', { class: 'prompt-sub' }, meaning(ctx, key))),
        charChoices(ctx, key, api, 4),
      );
      return () => {};
    }
    case 'meaningToChar': {
      host.append(
        promptEl(t('qMeaningToChar')),
        h('div', { class: 'prompt-card' }, h('div', { class: 'prompt-big-text' }, meaning(ctx, key))),
        charChoices(ctx, key, api, 4),
      );
      return () => {};
    }
    case 'charToMeaning': {
      const poolKeys = signPoolFor(ctx, key, 4);
      const seenLabels = new Set<string>();
      const items: { label: string; isTarget: boolean; cls: string }[] = [];
      for (const k of poolKeys) {
        const m = meaning(ctx, k);
        if (!m || seenLabels.has(m.toLowerCase())) continue;
        seenLabels.add(m.toLowerCase());
        items.push({ label: m, isTarget: k === key, cls: 'choice-text' });
      }
      if (items.length < 2) return renderExercise({ ...ex, kind: 'meaningToChar' }, host, api, ctx);
      const play = () => void say(ctx, key);
      host.append(
        promptEl(t('qCharToMeaning')),
        h('div', { class: 'prompt-card' },
          h('div', { class: 'prompt-big-char', lang: 'zh' }, disp(ctx, key)),
          h('div', { class: 'listen-row' },
            speakerButton(play),
            h('span', { class: 'meet-pinyin' }, reading(ctx, key)))),
        textChoices(items, key, api, ctx),
      );
      const timer = setTimeout(play, 280);
      return () => clearTimeout(timer);
    }
    case 'charToPinyin': {
      const targetReading = reading(ctx, key);
      const poolReadings = signPoolFor(ctx, key, 8).map((k) => reading(ctx, k));
      const opts = shuffle(buildPinyinOptions(targetReading, poolReadings, 4));
      if (opts.length < 2) return renderExercise({ ...ex, kind: 'charToMeaning' }, host, api, ctx);
      const items = opts.map((r) => ({ label: r, isTarget: r === targetReading, cls: 'choice-pinyin' }));
      host.append(
        promptEl(t('qCharToPinyin')),
        h('div', { class: 'prompt-card' },
          h('div', { class: 'prompt-big-char', lang: 'zh' }, disp(ctx, key)),
          h('div', { class: 'prompt-sub' }, meaning(ctx, key))),
        textChoices(items, key, api, ctx),
      );
      return () => {};
    }
    case 'listen': {
      const playNormal = () => void say(ctx, key, false);
      const playSlow = () => void say(ctx, key, true);
      host.append(
        promptEl(t('qListen')),
        h('div', { class: 'q-art listen-row' },
          speakerButton(playNormal, true),
          h('button', { type: 'button', class: 'btn btn-secondary small', 'aria-label': t('listenSlow'), onclick: playSlow }, `🐢 ${t('listenSlow')}`)),
        charChoices(ctx, key, api, 4),
      );
      const timer = setTimeout(playNormal, 320);
      return () => clearTimeout(timer);
    }
    case 'order': return order(ctx, key, host, api);
    case 'match': return match(ctx, ex.chars, host, api);
    case 'trace': return trace(ctx, key, host, api);
  }
}

function meet(ctx: Ctx, key: string, host: HTMLElement, api: ExApi): () => void {
  const b = ctx.bundles.get(key)!;
  const shown = disp(ctx, key);
  const stageBox = h('div', { class: 'stage-box meet' });
  const cap = h('div', { class: 'caption' });
  const tlHost = h('div', { class: 'tl-host' });
  const breakdown = componentBreakdown(b.origin, shown, ctx.lookup, true);
  const card = h('div', { class: 'meet-card' },
    h('div', { class: 'meet-card-top' },
      h('div', { class: 'meet-char', lang: 'zh' }, shown),
      h('div', { class: 'meet-title-col' },
        h('div', { class: 'meet-head' },
          h('span', { class: 'meet-pinyin' }, b.reading),
          speakerButton(() => void say(ctx, key)),
          h('button', {
            type: 'button',
            class: 'btn btn-secondary small',
            'aria-label': t('listenSlow'),
            onclick: () => void say(ctx, key, true),
          }, `🐢 ${t('listenSlow')}`)),
        h('div', { class: 'meet-meaning-row' },
          h('span', { class: 'meet-meaning' }, tx(b.meaning)),
          originBadge(b.origin?.type)))),
    h('div', { class: 'meet-info' },
      breakdown,
      h('p', { class: 'meet-fact' }, tx(b.fact))));

  const grid = h('div', { class: 'meet-grid' },
    h('div', { class: 'meet-stage-col' }, stageBox, cap, tlHost),
    card);
  host.append(promptEl(`✨ ${t('newChar')}`), grid);

  const stage = new Stage(stageBox, { label: b.reading });
  let pausedByModal = false;
  const seen: Record<string, number> = {};
  const tl = timeline(b.stages, ctx.sys);
  tlHost.replaceChildren(tl.el);
  const onModal = (open: boolean) => {
    if (open && !player.paused) { player.pause(); pausedByModal = true; }
    else if (!open && pausedByModal) { pausedByModal = false; player.resume(); }
  };
  const artCard = artifactCard(onModal);
  stageBox.appendChild(artCard.el);
  const player = new Player(stage, {
    onCaption: (text) => { cap.textContent = text ?? ''; cap.classList.toggle('show', !!text); },
    onStage: (id, v) => {
      tl.set(id, v);
      cap.textContent = '';
      cap.classList.remove('show');
      const n = seen[id] ?? 0;
      seen[id] = n + 1;
      artCard.show(b.cards[id]?.[n] ?? null, b);
    },
  });
  const items = cardItems(b, (st) => stageMeta(b.system, st)?.icon ?? '');
  if (items.length) card.appendChild(artifactList(items, b, onModal));
  const cont = button(t('continue'), () => api.done({ correct: true, targetKey: key }));
  cont.disabled = true;
  api.setFooter(cont);
  const unlock = setTimeout(() => { cont.disabled = false; }, 2200);
  void player.play(b.scripts.compact, signSource(b, ctx.sys)).then(() => {
    card.classList.add('show');
    cont.disabled = false;
    cont.focus();
  }, () => {
    card.classList.add('show');
    cont.disabled = false;
  });
  return () => { clearTimeout(unlock); player.stop(); };
}

function order(ctx: Ctx, key: string, host: HTMLElement, api: ExApi): () => void {
  const b = ctx.bundles.get(key)!;
  const wrap = h('div', { class: 'order' });
  host.append(promptEl(t('qOrder')), wrap);
  const stages = [...new Set(b.forms.map((f) => f.stage))].filter((st) => stageMeta(b.system, st)?.quiz !== false).slice(0, 3);
  const modern = ctx.sys.stages.find((st) => st.kind === 'strokes');
  const forms = [...stages.map((st) => signGlyph(b, ctx.sys, { stage: st })), modern ? signGlyph(b, ctx.sys, { stage: modern.id }) : undefined]
    .filter((g): g is GlyphData => !!g);
  if (forms.length < 3) {
    host.replaceChildren();
    return renderExercise({ kind: 'meaningToChar', chars: [key] }, host, api, ctx);
  }
  const cards = forms.map((g, i) => h('button', { type: 'button', class: 'order-card', 'data-i': String(i) }, staticGlyph(g, 82)));
  let pool = shuffle(cards.map((_, i) => i));
  if (pool.every((v, i) => v === i)) pool = [...pool.slice(1), pool[0]];
  const slots: (number | null)[] = forms.map(() => null);
  const slotRow = h('div', { class: 'order-slots' });
  const poolRow = h('div', { class: 'order-pool' });
  const labels = h('div', { class: 'order-labels' }, h('span', {}, `⬅ ${t('oldest')}`), h('span', {}, `${t('today')} ➡`));
  wrap.append(labels, slotRow, poolRow);
  let locked = false;
  const draw = () => {
    slotRow.replaceChildren(...slots.map((v, k) => {
      const slot = h('div', { class: 'order-slot' });
      if (v !== null) slot.appendChild(cards[v]);
      else slot.appendChild(h('span', { class: 'slot-n num' }, String(k + 1)));
      return slot;
    }));
    poolRow.replaceChildren(...pool.map((v) => cards[v]));
  };
  cards.forEach((c, i) => c.addEventListener('click', () => {
    if (locked) return;
    chime('tap');
    const at = slots.indexOf(i);
    if (at >= 0) { slots[at] = null; pool.push(i); }
    else {
      const empty = slots.indexOf(null);
      if (empty < 0) return;
      slots[empty] = i;
      pool = pool.filter((x) => x !== i);
    }
    draw();
    if (slots.every((x) => x !== null)) {
      locked = true;
      const ok = slots.every((x, k) => x === k);
      [...slotRow.children].forEach((el, k) => el.classList.add(slots[k] === k ? 'right' : 'wrong'));
      if (!ok) {
        setTimeout(() => {
          slots.forEach((_, k) => { slots[k] = k; });
          draw();
          [...slotRow.children].forEach((el) => el.classList.add('right', 'fixed'));
        }, 850);
      }
      api.done({ correct: ok, targetKey: key });
    }
  }));
  draw();
  return () => {};
}

function match(ctx: Ctx, keys: string[], host: HTMLElement, api: ExApi): () => void {
  const allAncient = keys.every((k) => hasAncient(ctx, k));
  const left = h('div', { class: 'match-col' });
  const right = h('div', { class: 'match-col' });
  host.append(promptEl(allAncient ? t('qMatch') : t('qMatchMeaning')), h('div', { class: 'match' }, left, right));
  let selL: HTMLButtonElement | null = null;
  let selR: HTMLButtonElement | null = null;
  let matched = 0;
  const tryPair = () => {
    if (!selL || !selR) return;
    const a = selL;
    const b = selR;
    selL = selR = null;
    if (a.dataset.c === b.dataset.c) {
      [a, b].forEach((x) => { x.classList.remove('sel'); x.classList.add('right'); x.disabled = true; });
      chime('pop');
      const key = b.dataset.c ?? keys[0];
      const spoken = say(ctx, key);
      if (++matched === keys.length) void spoken.then(() => { setTimeout(() => api.done({ correct: true, targetKey: keys[0] }), 220); });
    } else {
      [a, b].forEach((x) => { x.classList.remove('sel'); x.classList.add('shake'); setTimeout(() => x.classList.remove('shake'), 450); });
      api.miss(a.dataset.c ?? keys[0]);
    }
  };
  const pick = (b: HTMLButtonElement, side: 'L' | 'R') => {
    chime('tap');
    if (side === 'L') { selL?.classList.remove('sel'); selL = b; } else { selR?.classList.remove('sel'); selR = b; }
    b.classList.add('sel');
    tryPair();
  };
  for (const c of shuffle(keys)) {
    if (allAncient) {
      const b = h('button', { type: 'button', class: 'match-card ancient', 'data-c': c, 'aria-label': `ancient ${reading(ctx, c)}` });
      b.addEventListener('click', () => pick(b, 'L'));
      const g = ancientGlyphOf(ctx, c);
      if (g) b.appendChild(staticGlyph(g, 62));
      left.appendChild(b);
    } else {
      const b = h('button', { type: 'button', class: 'match-card meaning', 'data-c': c }, meaning(ctx, c));
      b.addEventListener('click', () => pick(b, 'L'));
      left.appendChild(b);
    }
  }
  for (const c of shuffle(keys)) {
    const b = h('button', { type: 'button', class: 'match-card modern', 'data-c': c, lang: 'zh' }, disp(ctx, c));
    b.addEventListener('click', () => pick(b, 'R'));
    right.appendChild(b);
  }
  return () => {};
}

function trace(ctx: Ctx, key: string, host: HTMLElement, api: ExApi): () => void {
  const shown = disp(ctx, key);
  const strokes = ctx.bundles.get(key)?.strokes[shown];
  if (!strokes) return renderExercise({ kind: 'meaningToChar', chars: [key] }, host, api, ctx);
  host.append(
    promptEl(`${t('qTrace')} ${shown} (${reading(ctx, key)} · ${meaning(ctx, key)})`),
  );
  const pad = createWritingPad({
    char: shown,
    strokes,
    size: 260,
    allowRecallToggle: false,
    allowSkip: true,
    onComplete: () => {
      void say(ctx, key).then(() => { setTimeout(() => api.done({ correct: true, targetKey: key }), 200); });
    },
    onSkip: () => api.done({ correct: true, targetKey: key }),
  });
  host.appendChild(pad.el);
  return () => pad.destroy();
}

/** `#/lesson/<collection>/<lesson>` — loads collection, unit sign bundles, and pronunciations first. */
export function renderLesson(root: HTMLElement, collectionId: string, lessonId: string): () => void {
  let alive = true;
  let inner: (() => void) | null = null;
  setPageTitle(t('navLearn'));
  root.replaceChildren(h('main', { id: 'main-content', class: 'lesson' }, h('div', { class: 'lesson-body' })));
  void (async () => {
    const coll = await loadCollection(collectionId).catch(() => null);
    const lesson = coll?.lessons.find((l) => l.id === `${collectionId}/${lessonId}`);
    const unit = lesson && coll?.units.find((u) => u.n === lesson.unit);
    if (!alive) return;
    if (!coll || !lesson || !unit || !unit.playable || !isUnlocked(lesson, coll.lessons)) {
      location.hash = `#/learn/${collectionId}`;
      return;
    }
    const entries = await Promise.all(unit.signs.map(async (k) => [k, await loadSign(coll.signs[k])] as const));
    const section = await prepareSection(coll.audio);
    if (!alive) return;
    inner = runLesson(root, { coll, sys: system(coll.system), unit, lesson, bundles: new Map(entries), lookup: buildCharLookup(coll), section });
  })();
  return () => {
    alive = false;
    inner?.();
  };
}

function runLesson(root: HTMLElement, ctx: Ctx): () => void {
  const { lesson, unit, coll } = ctx;
  setPageTitle(`${t('unit')} ${unit.n} · ${tx(unit.title)}`);

  const fill = h('div', { class: 'fill' });
  const comboBadge = h('span', { class: 'combo-pill num', hidden: true });
  const stepCounter = h('span', { class: 'lesson-step-count num' });
  const body = h('div', { class: 'lesson-body' });
  const footer = h('div', { class: 'lesson-footer' });
  root.replaceChildren(
    h('main', { id: 'main-content', class: 'lesson', style: { '--u': unit.color } },
      h('div', { class: 'lesson-top' },
        h('a', { href: `#/learn/${coll.id}`, class: 'quit', 'aria-label': t('quit') }, '✕'),
        h('div', { class: 'lesson-progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, fill),
        comboBadge,
        stepCounter),
      body,
      footer),
  );

  const progressBar = root.querySelector('.lesson-progress')!;
  let exCleanup: (() => void) | null = null;
  let currentTargetKey = lesson.signs[0] ?? '';

  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === 'Enter') {
      const btn = footer.querySelector('.btn:not([disabled])') as HTMLButtonElement | null;
      if (btn) { e.preventDefault(); btn.click(); }
      return;
    }
    if (e.key === 'r' || e.key === 'R') {
      if (currentTargetKey) void say(ctx, currentTargetKey);
      return;
    }
    if (e.key >= '1' && e.key <= '4') {
      const btn = body.querySelector(`.choice[data-key="${e.key}"]:not([disabled])`) as HTMLButtonElement | null;
      btn?.click();
    }
  };
  window.addEventListener('keydown', onKey);
  const cleanupAll = () => { exCleanup?.(); window.removeEventListener('keydown', onKey); };

  function results(award: Award) {
    exCleanup?.();
    exCleanup = null;
    fill.style.width = '100%';
    progressBar.setAttribute('aria-valuenow', '100');
    chime('complete');
    const goal = settings().dailyGoal;
    const todayDone = todayReviewedCount();
    const goalPct = Math.min(100, Math.round((todayDone / Math.max(1, goal)) * 100));

    const curIdx = coll.lessons.findIndex((l) => l.id === lesson.id);
    const nextLesson = curIdx >= 0 ? coll.lessons[curIdx + 1] : undefined;
    const nextLessonHref = nextLesson ? `#/lesson/${coll.id}/${nextLesson.id.slice(coll.id.length + 1)}` : null;

    body.replaceChildren(h('div', { class: 'results' },
      mascot(140, 'cheer'),
      h('h2', {}, lesson.kind === 'story' ? t('storyDone') : t('lessonDone')),
      h('div', { class: 'stars', 'aria-label': `${award.stars} / 3` },
        ...[1, 2, 3].map((i) => h('span', { class: `star ${i <= award.stars ? 'on' : ''}`, style: { '--i': String(i) } }, '★'))),
      h('div', { class: 'award-row' },
        h('div', { class: 'award xp num' }, `+${award.xp} XP`),
        h('div', { class: 'award streak num' }, `🔥 ${award.streak} ${t('streak')}`)),
      h('div', { class: 'today-card', style: { width: '100%' } },
        h('div', { class: 'today-top' },
          h('span', { class: 'today-title' }, t('dailyGoal')),
          h('span', { class: 'num' }, `${todayDone} / ${goal}`)),
        h('div', { class: 'goal-bar' }, h('div', { class: 'goal-fill', style: { width: `${goalPct}%` } }))),
      award.newStickers.length
        ? h('div', { class: 'new-stickers' },
          h('div', { class: 'label' }, t('newStickers')),
          h('div', { class: 'sticker-row' }, ...award.newStickers.map((c) => h('span', { class: 'sticker got pop', lang: 'zh' }, disp(ctx, c)))))
        : null));

    footer.className = 'lesson-footer good';
    footer.replaceChildren(
      h('a', { href: `#/learn/${coll.id}`, class: 'btn btn-secondary' }, t('navLearn')),
      nextLessonHref
        ? button(`${t('continue')} →`, () => { location.hash = nextLessonHref; }, 'primary')
        : button(t('continue'), () => { location.hash = `#/learn/${coll.id}`; }, 'primary'),
    );
    confetti(root);
  }

  if (lesson.kind === 'story') {
    const sp = storyPlayer(body, {
      withScript: false,
      onDone: () => {
        fill.style.width = '100%';
        footer.replaceChildren(button(t('continue'), () => results(completeLesson(lesson, 0))));
      },
    });
    exCleanup = () => sp.stop();
    const ref = coll.stories.find((st) => st.unit === lesson.unit);
    if (!ref) { location.hash = `#/learn/${coll.id}`; return cleanupAll; }
    void loadStory(ref).then((b) => sp.run(b));
    return cleanupAll;
  }

  const queue = buildQueue(ctx);
  const total = queue.length;
  let correctCount = 0;
  let mistakes = 0;
  let combo = 0;
  const signMistakes: Record<string, number> = {};

  function updateProgress() {
    const pct = Math.min(100, Math.round((correctCount / Math.max(1, total)) * 100));
    fill.style.width = `${pct}%`;
    progressBar.setAttribute('aria-valuenow', String(pct));
    stepCounter.textContent = `${Math.min(correctCount + 1, total)} / ${total}`;
    if (combo >= 2) {
      comboBadge.hidden = false;
      comboBadge.textContent = `🔥 ${combo}×`;
    } else {
      comboBadge.hidden = true;
    }
  }

  function next() {
    exCleanup?.();
    exCleanup = null;
    footer.className = 'lesson-footer';
    footer.replaceChildren();
    body.replaceChildren();
    const ex = queue.shift();
    if (!ex) { results(completeLesson(lesson, mistakes, signMistakes)); return; }
    currentTargetKey = ex.chars[0] ?? '';
    updateProgress();

    let answered = false;
    const api: ExApi = {
      done(res) {
        if (answered) return;
        answered = true;
        if (ex.kind === 'meet') {
          correctCount++;
          updateProgress();
          next();
          return;
        }
        if (res.correct) {
          correctCount++;
          combo++;
          chime('correct');
        } else {
          mistakes++;
          combo = 0;
          signMistakes[res.targetKey] = (signMistakes[res.targetKey] ?? 0) + 1;
          chime('wrong');
          queue.push(ex);
        }
        updateProgress();

        const targetChar = disp(ctx, res.targetKey);
        const targetReading = reading(ctx, res.targetKey);
        const targetMeaning = meaning(ctx, res.targetKey);
        const targetBundle = ctx.bundles.get(res.targetKey);
        const factSnippet = targetBundle ? tx(targetBundle.fact) : '';
        const compareLine = !res.correct && res.pickedKey && res.pickedKey !== res.targetKey
          ? `${t('youPicked')} ${disp(ctx, res.pickedKey)} (${reading(ctx, res.pickedKey)} · ${meaning(ctx, res.pickedKey)})`
          : '';

        const headlineText = res.correct
          ? (combo >= 3 ? `🔥 ${combo} ${t('comboGreat')}` : t('correct'))
          : t('wrong');

        footer.className = `lesson-footer ${res.correct ? 'good' : 'bad'}`;
        footer.replaceChildren(
          h('div', { class: 'fb-wrap' },
            mascot(46, res.correct ? 'cheer' : 'idle'),
            h('div', { class: 'fb-copy' },
              h('div', { class: 'fb-headline' },
                h('strong', {}, headlineText),
                h('span', { lang: 'zh' }, targetChar),
                h('span', {}, `${targetReading} · ${targetMeaning}`)),
              factSnippet ? h('div', { class: 'fb-detail' }, factSnippet) : null,
              compareLine
                ? h('div', { class: 'fb-compare' }, compareLine)
                : !res.correct ? h('div', { class: 'fb-compare' }, t('tryAgainGentle')) : null)),
          button(t('continue'), next, res.correct ? 'primary' : 'danger'),
        );
        (footer.querySelector('.btn') as HTMLButtonElement | null)?.focus();
      },
      miss(k) {
        mistakes++;
        combo = 0;
        signMistakes[k] = (signMistakes[k] ?? 0) + 1;
        chime('wrong');
        updateProgress();
      },
      setFooter(el) { footer.replaceChildren(...(el ? [el] : [])); },
    };
    exCleanup = renderExercise(ex, body, api, ctx);
    if (ex.kind !== 'meet' && ex.kind !== 'trace') {
      body.appendChild(h('p', { class: 'kbd-hint' }, t('keyboardHint')));
    }
  }
  next();
  return cleanupAll;
}
