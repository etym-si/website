import type { SignBundle, Step, StoryBundle } from '../../shared/bundle-types.ts';
import { system } from '../content';
import { h, s } from '../dom';
import type { Player } from '../engine/player';
import type { Stage } from '../engine/stage';
import { staticGlyph } from '../glyphs';
import { signText, t, tx } from '../i18n';
import { buildPicture } from '../picture';
import { firstGlyph, storySource } from '../play-source';
import { button } from './common';
import { loadingStudy, studyError } from './study';
import './stage-presentation.css';

type Subject = StoryBundle | SignBundle;

/** Use the actual opening cast in script order, or a sign's illustration and oldest form. */
function artwork(bundle: Subject, stage: Stage) {
  const figures: SVGSVGElement[] = [];
  if ('script' in bundle) {
    const source = storySource(bundle);
    const cast = new Set<string>();
    const collect = (steps: Step[]) => {
      for (const step of steps) {
        if (figures.length >= 3) return;
        if (step.do === 'together') collect(step.steps);
        if (step.do !== 'draw' && step.do !== 'show') continue;
        if (cast.has(step.glyph.sign)) continue;
        const glyph = source.glyph(step.glyph);
        if (glyph) figures.push(staticGlyph(glyph, 180, step.color));
        cast.add(step.glyph.sign);
      }
    };
    collect(bundle.script);
  } else {
    if (bundle.picture) figures.push(s('svg', { viewBox: '0 0 300 300' }, buildPicture(bundle.picture.tree)));
    const glyph = firstGlyph(bundle, system(bundle.system));
    if (glyph) figures.push(staticGlyph(glyph, 180));
  }
  const title = 'script' in bundle ? tx(bundle.title) : `${signText(bundle.text)} · ${tx(bundle.meaning)}`;
  const drawing = s('svg', { viewBox: `0 0 ${figures.length * 240} 240`, role: 'img', 'aria-label': title });
  figures.forEach((figure, i) => {
    const x = i * 240;
    figure.setAttribute('x', String(x + 30));
    figure.setAttribute('y', '30');
    figure.setAttribute('width', '180');
    figure.setAttribute('height', '180');
    drawing.append(s('circle', { cx: x + 120, cy: 120, r: 100, class: 'preview-wash', filter: `url(#${stage.washFilter})` }), figure);
  });
  return drawing;
}

function draws(step: Step): boolean {
  return step.do === 'together' ? step.steps.some(draws) : step.do === 'draw' || step.do === 'show' || step.do === 'picture';
}

/** Loading ends at the first player step. A background or opening line can precede the first drawing. */
export function stagePresentation(box: HTMLElement, stage: Stage, player: Player, restart: () => void) {
  const poster = h('div', { class: 'stage-preview' });
  const progress = loadingStudy();
  const status = h('div', { class: 'stage-status' }, progress);
  box.append(status);
  let active = false;
  let firstDrawing: number | null = null;
  let subject: Subject | undefined;
  const play = button(`▶ ${t('play')}`, () => {
    if (!active) return restart();
    if (player.paused) player.resume();
    else player.pause();
    sync();
  }, 'secondary');
  const replay = button(`⟲ ${t('replay')}`, restart, 'secondary');

  function sync() {
    play.textContent = active && !player.paused ? `⏸ ${t('pause')}` : `▶ ${t('play')}`;
  }

  function loading() {
    active = false;
    firstDrawing = null;
    const caption = box.nextElementSibling;
    if (caption?.classList.contains('caption')) caption.textContent = '';
    if (!status.contains(progress)) status.replaceChildren(progress);
    play.disabled = replay.disabled = true;
    box.setAttribute('aria-busy', 'true');
    status.hidden = false;
    poster.remove();
    sync();
  }

  function ready() {
    box.setAttribute('aria-busy', 'false');
    status.hidden = true;
    play.disabled = false;
    sync();
  }

  function showPoster(bundle: Subject) {
    if (subject !== bundle) poster.replaceChildren(artwork(bundle, stage));
    subject = bundle;
    status.before(poster);
  }

  function inspect() {
    active = false;
    firstDrawing = null;
    poster.remove();
    ready();
  }

  loading();
  return {
    play, replay, loading, inspect, sync,
    preview(bundle: Subject) {
      showPoster(bundle);
      ready();
    },
    begin(bundle: Subject, steps: Step[]) {
      loading();
      showPoster(bundle);
      firstDrawing = steps.findIndex(draws);
    },
    step(i: number) {
      if (firstDrawing === null) return; // static inspection uses the same Player
      if (i === 0) {
        active = true;
        replay.disabled = false;
        ready();
      }
      if (i === firstDrawing) poster.remove();
      if (i < 0) inspect();
    },
    fail() {
      loading();
      box.querySelector('.start-overlay')?.remove();
      box.setAttribute('aria-busy', 'false');
      status.replaceChildren(studyError());
    },
  };
}
