// Visual Mandarin pitch-contour SVG renderer and interactive Tone Trainer exercise.
// Pairs distinct curve shapes, tone numbers, and high-contrast colors (never color alone).
import { h, s } from '../dom';
import { t } from '../i18n';
import { applyPinyinTone, parsePinyinTone } from '../pinyin';
import { speakerButton } from './common';
import { transcript } from './study';

const CONTOUR_PATHS: Record<1 | 2 | 3 | 4, string> = {
  1: 'M 8 10 L 56 10',
  2: 'M 8 26 Q 32 22 56 8',
  3: 'M 8 22 Q 24 35 38 28 Q 48 22 56 14',
  4: 'M 8 8 Q 30 16 56 32',
};

const TONE_KEYS = ['toneOne', 'toneTwo', 'toneThree', 'toneFour', 'toneFive'] as const;

/** Render a compact accessible SVG pitch contour curve for tones 1..5. */
export function toneContourSvg(
  tone: 1 | 2 | 3 | 4 | 5,
  opts: { width?: number; height?: number; decorative?: boolean } = {},
): SVGSVGElement {
  const width = opts.width ?? 56;
  const height = opts.height ?? 34;
  const attrs: Record<string, string | number> = {
    viewBox: '0 0 64 40',
    width,
    height,
    class: `tone-svg tone-c${tone}`,
  };
  if (opts.decorative !== false) {
    attrs['aria-hidden'] = 'true';
  } else {
    attrs.role = 'img';
    attrs['aria-label'] = t(TONE_KEYS[tone - 1]);
  }
  const shape = tone === 5
    ? s('circle', { cx: 32, cy: 20, r: 5, class: 'tone-dot' })
    : s('path', { d: CONTOUR_PATHS[tone], class: 'tone-path', fill: 'none' });

  return s('svg', attrs,
    s('line', { x1: 6, y1: 10, x2: 58, y2: 10, class: 'tone-guide-line' }),
    s('line', { x1: 6, y1: 21, x2: 58, y2: 21, class: 'tone-guide-line' }),
    s('line', { x1: 6, y1: 32, x2: 58, y2: 32, class: 'tone-guide-line' }),
    shape,
  );
}

export interface ToneExerciseOpts {
  char: string;
  reading: string;
  meaning: string;
  playNormal: () => void;
  playSlow: () => void;
  onAnswer: (correct: boolean, pickedLabel: string) => void;
}

/**
 * Interactive Tone Picker: plays audio (normal + slow) and displays 4 visual pitch-contour buttons
 * so learners directly connect what they hear with each Mandarin tone's pitch melody.
 */
export function renderToneExercise(opts: ToneExerciseOpts): { el: HTMLElement; cleanup: () => void } {
  const { base, tone } = parsePinyinTone(opts.reading);
  const candidates: { label: string; tone: 1 | 2 | 3 | 4 | 5; isTarget: boolean }[] =
    tone === 5
      ? [
        { label: applyPinyinTone(base, 1), tone: 1, isTarget: false },
        { label: applyPinyinTone(base, 2), tone: 2, isTarget: false },
        { label: applyPinyinTone(base, 4), tone: 4, isTarget: false },
        { label: opts.reading, tone: 5, isTarget: true },
      ]
      : ([1, 2, 3, 4] as const).map((tn) => ({
        label: applyPinyinTone(base, tn),
        tone: tn,
        isTarget: tn === tone,
      }));

  const targetLabel = candidates.find((c) => c.isTarget)?.label ?? opts.reading;
  const btns: HTMLButtonElement[] = [];
  const grid = h('div', { class: 'choices tone-choices', 'data-answer': targetLabel });

  candidates.forEach((item, idx) => {
    const b = h('button', {
      type: 'button',
      class: `choice tone-choice tone-c${item.tone}`,
      'data-key': String(idx + 1),
      'aria-label': `${item.label}, ${t(TONE_KEYS[item.tone - 1])}`,
      onclick: () => {
        btns.forEach((x) => { x.disabled = true; });
        b.classList.add(item.isTarget ? 'right' : 'wrong');
        const rightIdx = candidates.findIndex((c) => c.isTarget);
        if (rightIdx >= 0) btns[rightIdx].classList.add('right');
        opts.playNormal();
        opts.onAnswer(item.isTarget, item.label);
      },
    },
      toneContourSvg(item.tone, { width: 64, height: 38 }),
      h('span', { class: 'choice-pinyin', lang: 'zh-Latn' }, item.label),
      h('span', { class: 'tone-choice-tag num' }, item.tone === 5 ? '·' : `T${item.tone}`),
    );
    btns.push(b);
    grid.appendChild(b);
  });

  const el = h('div', { class: 'tone-exercise' },
    h('div', { class: 'prompt-card' },
      h('div', { class: 'prompt-big-char', lang: 'zh' }, opts.char),
      h('div', { class: 'prompt-sub' }, opts.meaning),
      h('div', { class: 'listen-row' },
        speakerButton(opts.playNormal, true),
        h('button', {
          type: 'button',
          class: 'btn btn-secondary small',
          'aria-label': t('listenSlow'),
          onclick: opts.playSlow,
        }, `🐢 ${t('listenSlow')}`))),
    transcript(opts.reading),
    grid,
  );

  const timer = setTimeout(opts.playNormal, 280);
  return { el, cleanup: () => clearTimeout(timer) };
}
