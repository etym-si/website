import { h, s } from '../dom';
import { t } from '../i18n';
import { button, mascot } from './common';
import { dateLabel } from './study';
import landscape from '../art/valley-flight.svg';
import { reviewModes, type ReviewMode } from '../route';

const strokes: Record<ReviewMode, string> = {
  flashcards: 'M7 5h14v12H7zM3 8v13h14M11 9h6m-6 4h3',
  quiz: 'M14 2 4 14h7l-1 8 10-12h-7z',
  tones: 'M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4',
  phrases: 'M3 4h7v7H3zM14 4h7v7h-7zM3 15h18v5H3z',
  components: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6M7 10h6m-3-3v6',
  reading: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  pinyin: 'M7 4h10M16 10v10m0-5a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z',
  match: 'M3 6h7v12H3zM14 6h7v12h-7zM5 12h3m8 0h3',
  writing: 'm4 15 12-12q1-1 2 0l3 3q1 1 0 2L9 20l-6 1zM14 5l5 5M4 15l5 5',
  weak: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
};

const labels = {
  flashcards: 'modeFlashcards',
  quiz: 'modeQuiz',
  tones: 'modeTones',
  phrases: 'modePhrases',
  components: 'modeComponents',
  reading: 'practiceReading',
  pinyin: 'practiceTones',
  match: 'modeMatch',
  writing: 'modeWriting',
  weak: 'modeWeak',
} as const satisfies Record<ReviewMode, string>;

export function reviewChoices(han: boolean) {
  const shared = new Set<ReviewMode>(['flashcards', 'quiz', 'match', 'writing', 'weak']);
  return reviewModes.filter(id => han || shared.has(id)).map(id => ({ id, label: t(labels[id]) }));
}

export function modeIcon(mode: ReviewMode) {
  return s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, s('path', { d: strokes[mode] }));
}

export function reviewGuide(course: string, hasCards: boolean, due: number, start: () => void) {
  const backdrop = s('svg', { class: 'valley', viewBox: '0 0 1750 680', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' },
    s('use', { href: `${landscape}#valley` }));
  const hint = hasCards ? (due > Date.now() ? `${t('reviewAt')}: ${dateLabel(due)}` : null) : t('kidReviewHint');
  return h('div', { class: 'guide-scene review-empty' }, backdrop, mascot(214),
    h('div', { class: 'guide-copy' },
      h('h2', {}, t(hasCards ? 'kidReviewed' : 'kidFirstCards')),
      hint ? h('p', { class: 'study-note' }, hint) : null,
      h('div', { class: 'hero-cta-row' },
        button(t(hasCards ? 'kidReplayCards' : 'kidStartCards'), start),
        h('a', { href: `#/learn/${course}`, class: 'btn btn-secondary' }, t('courseMap')))));
}
