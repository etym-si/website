// Story Time (#/story): animated folk-art stories where historical glyphs act out scenes,
// plus a clickable character cast bar underneath so kids can immediately inspect & trace any character.
import { h } from '../dom';
import { signText, t, tx } from '../i18n';
import { stagePresentation } from '../ui/stage-presentation';
import { header, mobileTabBar, scriptViewer, setPageTitle, siteFooter } from '../ui/common';
import { Stage } from '../engine/stage';
import { Player } from '../engine/player';
import { withoutNarration } from '../engine/narration';
import { loadCollection, loadStory } from '../content';
import { storySource } from '../play-source';
import { theaterHref } from '../ui/etymology';
import type { StoryBundle } from '../../shared/bundle-types.ts';

let narration = true;
let speed = 1;

/** Story player, used both standalone (#/story) and as a lesson node. */
export function storyPlayer(host: HTMLElement, opts: { onDone?: () => void; withScript?: boolean } = {}) {
  const stageBox = h('div', { class: 'stage-box wide' });
  const caption = h('div', { class: 'caption', 'aria-live': 'polite' });
  const viewer = scriptViewer(false);
  const stage = new Stage(stageBox, { label: t('storyTitle') });
  const player = new Player(stage, {
    onStep: (i) => { presentation.step(i); viewer.highlight(i); },
    onCaption: (text) => {
      caption.textContent = text ?? '';
      caption.classList.toggle('show', !!text);
    },
  });
  player.setSpeed(speed);
  const presentation = stagePresentation(stageBox, stage, player, () => {
    if (current) void run(current);
  });
  const speedBtns = [0.5, 1, 1.5, 2].map((x) => h('button', {
    type: 'button',
    class: `chip num ${x === speed ? 'on' : ''}`,
    onclick: () => {
      speed = x;
      player.setSpeed(x);
      speedBtns.forEach((b, i) => b.classList.toggle('on', [0.5, 1, 1.5, 2][i] === x));
    },
  }, `${x}×`));
  let current: StoryBundle | null = null;
  const narrBtn = h('button', {
    type: 'button',
    class: `chip ${narration ? 'on' : ''}`,
    'aria-pressed': String(narration),
    onclick: () => {
      narration = !narration;
      narrBtn.classList.toggle('on', narration);
      narrBtn.setAttribute('aria-pressed', String(narration));
      if (current && !presentation.replay.disabled) void run(current);
    },
  }, `🗣️ ${t('narration')}`);
  const controls = h('div', { class: 'controls' },
    presentation.play, presentation.replay,
    h('div', { class: 'seg', role: 'group', 'aria-label': t('speed') }, ...speedBtns),
    narrBtn);
  host.append(stageBox, caption, controls);
  if (opts.withScript === true) host.appendChild(viewer.el);

  async function run(bundle: StoryBundle) {
    current = bundle;
    const steps = narration ? bundle.script : withoutNarration(bundle.script);
    viewer.load(steps);
    stageBox.querySelector('.start-overlay')?.remove();
    presentation.begin(bundle, steps);
    const finished = await player.play(steps, storySource(bundle));
    if (finished) opts.onDone?.();
  }
  function preview(bundle: StoryBundle) {
    current = bundle;
    presentation.preview(bundle);
    const start = h('button', { type: 'button', class: 'start-overlay', 'aria-label': t('play') }, h('span', {}, '▶'));
    start.addEventListener('click', () => void run(bundle));
    stageBox.append(start);
  }
  return { run, preview, fail: presentation.fail, stop: () => player.stop() };
}

export function renderStory(root: HTMLElement, r: { collection: string; story: string | null; index: number }): () => void {
  let alive = true;
  setPageTitle(t('storyTitle'));
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const topicBar = h('div', { class: 'story-topic' });
  const castBar = h('section', { class: 'story-cast-bar', hidden: true });
  const body = h('section', { class: 'story-main' }, topicBar);
  root.replaceChildren(
    header({ active: 'story' }),
    h('main', { id: 'main-content', class: 'story', tabindex: '-1' },
      h('h1', { class: 'page-title' }, `🎬 ${t('storyTitle')}`),
      tabs,
      body,
      castBar),
    siteFooter(),
    mobileTabBar('story'),
  );
  const sp = storyPlayer(body);
  void loadCollection(r.collection).then((coll) => {
    if (!alive) return;
    if (!coll.stories.length) return sp.fail();
    const byId = r.story ? coll.stories.findIndex((s) => s.id === r.story) : -1;
    const at = byId >= 0 ? byId : Math.min(Math.max(r.index, 1), coll.stories.length) - 1;
    const ref = coll.stories[at];
    setPageTitle(`${tx(ref.title)} · ${t('storyTitle')}`);
    tabs.replaceChildren(...coll.stories.map((s, i) => h('a', {
      href: `#/story/${coll.id}/${s.id}`,
      role: 'tab',
      class: `tab ${i === at ? 'on' : ''}`,
      'aria-selected': String(i === at),
    }, `${t('chapter')} ${i + 1}${t('chapter') === '第' ? '章' : ''} · ${tx(s.title)}`)));
    topicBar.textContent = `📖 ${tx(ref.title)} — ${tx(ref.topic)}`;

    // Show clickable characters from this chapter's unit so learners can practice them directly
    const unit = coll.units.find((u) => u.n === ref.unit);
    if (unit) {
      const chips = unit.signs
        .map((k) => coll.signs[k])
        .filter(Boolean)
        .map((s) => h('a', { href: theaterHref(s.key), class: 'family-chip' },
          h('span', { class: 'family-char', lang: 'zh' }, signText(s.text)),
          h('span', { class: 'family-meta' },
            h('span', { class: 'family-pinyin' }, s.reading),
            h('span', { class: 'family-meaning' }, tx(s.meaning)))));
      if (chips.length) {
        castBar.hidden = false;
        castBar.replaceChildren(
          h('h2', {}, `✨ ${t('unit')} ${unit.n} · ${t('pickChar')}`),
          h('div', { class: 'story-cast-list' }, ...chips),
        );
      }
    }

    return loadStory(ref).then((bundle) => { if (alive) sp.preview(bundle); });
  }).catch(() => { if (alive) sp.fail(); });
  return () => {
    alive = false;
    sp.stop();
  };
}
