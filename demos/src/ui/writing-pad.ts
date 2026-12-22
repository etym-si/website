// Reusable HanziWriter stroke-order practice pad: supports guided outline mode,
// blind recall mode, stroke counter, animated demo, and light/dark theme adaptation.
import HanziWriter from 'hanzi-writer';
import { h } from '../dom';
import { t } from '../i18n';
import { chime } from '../audio';
import { isDarkEffective, settings } from '../settings';
import type { StrokesB } from '../../shared/bundle-types.ts';

export interface WritingPadOptions {
  char: string;
  strokes: StrokesB;
  size?: number;
  allowRecallToggle?: boolean;
  initialRecall?: boolean;
  allowSkip?: boolean;
  onComplete?: (mistakes: number) => void;
  onMistake?: () => void;
  onSkip?: () => void;
}

export interface WritingPadHandle {
  el: HTMLElement;
  reset: () => void;
  destroy: () => void;
}

export function createWritingPad(opts: WritingPadOptions): WritingPadHandle {
  const size = opts.size ?? 260;
  const totalStrokes = opts.strokes.strokes.length;
  let recall = opts.initialRecall ?? false;
  let finished = false;
  let doneStrokes = 0;
  let totalMistakes = 0;

  const target = h('div', { class: 'trace-box', style: { width: `${size}px`, height: `${size}px` } });
  const counter = h('div', { class: 'trace-counter num', 'aria-live': 'polite' }, `0 / ${totalStrokes} ${t('strokeCount')}`);
  const feedback = h('div', { class: 'trace-feedback', 'aria-live': 'polite' });

  const dark = isDarkEffective();
  const kidMode = settings().learnerMode === 'kid';
  const writer = HanziWriter.create(target, opts.char, {
    width: size,
    height: size,
    padding: 14,
    showOutline: !recall,
    showCharacter: false,
    renderer: 'svg',
    strokeColor: dark ? '#f3ead9' : '#2b2522',
    outlineColor: dark ? '#4b433b' : '#e0d3b8',
    drawingColor: '#e8453c',
    highlightColor: '#3b95d6',
    drawingWidth: kidMode ? 28 : 24,
    showHintAfterMisses: kidMode ? (recall ? 2 : 1) : (recall ? 3 : 2),
    highlightOnComplete: true,
    strokeAnimationSpeed: kidMode ? 0.9 : 1.15,
    delayBetweenStrokes: kidMode ? 220 : 140,
    charDataLoader: (_c: string, onLoad: (d: { strokes: string[]; medians: number[][][] }) => void) => onLoad(opts.strokes),
  });

  const updateCounter = () => {
    counter.textContent = `${doneStrokes} / ${totalStrokes} ${t('strokeCount')}`;
  };

  const startQuiz = () => {
    finished = false;
    doneStrokes = 0;
    totalMistakes = 0;
    feedback.textContent = '';
    feedback.classList.remove('ok');
    updateCounter();
    if (recall) writer.hideOutline();
    else writer.showOutline();
    writer.quiz({
      onMistake: () => {
        totalMistakes++;
        opts.onMistake?.();
      },
      onCorrectStroke: () => {
        doneStrokes++;
        chime('tap');
        updateCounter();
      },
      onComplete: () => {
        if (finished) return;
        finished = true;
        doneStrokes = totalStrokes;
        updateCounter();
        feedback.textContent = `✔ ${t('traceSuccess')}`;
        feedback.classList.add('ok');
        opts.onComplete?.(totalMistakes);
      },
    });
  };

  const showBtn = h('button', {
    type: 'button',
    class: 'btn btn-secondary small',
    onclick: () => {
      chime('tap');
      writer.cancelQuiz();
      void writer.animateCharacter({
        onComplete: () => {
          if (!finished) startQuiz();
        },
      });
    },
  }, `👀 ${t('showMe')}`);

  const clearBtn = h('button', {
    type: 'button',
    class: 'btn btn-ghost small',
    onclick: () => {
      chime('tap');
      writer.cancelQuiz();
      startQuiz();
    },
  }, `⟲ ${t('clearPractice')}`);

  let modeToggle: HTMLElement | null = null;
  if (opts.allowRecallToggle) {
    const guidedBtn = h('button', {
      type: 'button',
      class: `chip ${!recall ? 'on' : ''}`,
      'aria-pressed': String(!recall),
      onclick: () => {
        if (!recall) return;
        chime('tap');
        recall = false;
        guidedBtn.classList.add('on');
        guidedBtn.setAttribute('aria-pressed', 'true');
        recallBtn.classList.remove('on');
        recallBtn.setAttribute('aria-pressed', 'false');
        writer.cancelQuiz();
        startQuiz();
      },
    }, t('guidedMode'));
    const recallBtn = h('button', {
      type: 'button',
      class: `chip ${recall ? 'on' : ''}`,
      'aria-pressed': String(recall),
      onclick: () => {
        if (recall) return;
        chime('tap');
        recall = true;
        recallBtn.classList.add('on');
        recallBtn.setAttribute('aria-pressed', 'true');
        guidedBtn.classList.remove('on');
        guidedBtn.setAttribute('aria-pressed', 'false');
        writer.cancelQuiz();
        startQuiz();
      },
    }, t('recallMode'));
    modeToggle = h('div', { class: 'seg', role: 'group', 'aria-label': t('tabWrite') }, guidedBtn, recallBtn);
  }

  const skipBtn = opts.allowSkip
    ? h('button', {
      type: 'button',
      class: 'btn btn-ghost small',
      onclick: () => {
        chime('tap');
        writer.cancelQuiz();
        opts.onSkip?.();
      },
    }, t('skipTrace'))
    : null;

  const el = h('div', { class: 'writing-pad' },
    modeToggle,
    h('div', { class: 'q-art' }, target),
    counter,
    feedback,
    h('div', { class: 'trace-tools' }, showBtn, clearBtn, skipBtn),
  );

  startQuiz();

  return {
    el,
    reset() {
      writer.cancelQuiz();
      startQuiz();
    },
    destroy() {
      try { writer.cancelQuiz(); } catch { /* already torn down */ }
    },
  };
}
