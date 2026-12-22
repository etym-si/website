import { localMandarin, speakPhrase } from '../audio';
import type { Passage, SignBundle } from '../../shared/bundle-types.ts';
import { h } from '../dom';
import { locale, signText, t, textScript, tx } from '../i18n';
import { parsePinyinTone } from '../pinyin';
import { progress } from '../progress';
import { toneContourSvg } from './tone-contour';

export function toneNote(reading: string): string {
  const { tone, base } = parsePinyinTone(reading);
  const label = (['toneOne', 'toneTwo', 'toneThree', 'toneFour', 'toneFive'] as const)[tone - 1];
  return `${t(label)} (${base}${tone})`;
}

/** Tone note paired with its visual pitch-contour SVG curve. */
export function toneNoteEl(reading: string): HTMLElement {
  const { tone } = parsePinyinTone(reading);
  return h('p', { class: 'tone-note tone-inline-row' },
    toneContourSvg(tone, { width: 42, height: 24 }),
    h('span', {}, toneNote(reading)));
}

/** Keep a syllable with its character under zoom. The missing glyph is never exposed in the cloze. */
export function exampleLine(b: SignBundle, cloze = false, listen = false): HTMLElement | null {
  if (!b.example) return null;
  const text = b.example[textScript()];
  const glyphs = [...text];
  const readings = b.example.pinyin.split(' ');
  const line = h('div', { class: 'reading-line' }, ...glyphs.map((ch, i) => {
    const target = ch === signText(b.text);
    return h('span', { class: `reading-unit${target ? ' target' : ''}` },
      h('small', { lang: 'zh-Latn' }, readings[i]),
      h('span', { lang: `zh-${textScript()}` }, target && cloze ? '□' : ch));
  }));
  return h('div', { class: `reading-example${cloze ? ' reading-test' : ''}` }, line,
    h('span', { class: 'reading-gloss', lang: 'en' }, b.example.en),
    listen && localMandarin() ? h('button', { type: 'button', class: 'btn btn-secondary small', onclick: () => speakPhrase(text) }, t('listenPhrase')) : null);
}

export function transcript(reading: string): HTMLElement {
  return h('details', { class: 'audio-alternative' }, h('summary', {}, t('withoutAudio')),
    h('strong', { lang: 'zh-Latn' }, reading));
}

export function dateLabel(at: number): string {
  return new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(at);
}

export function recap(keys: string[], bundles: Map<string, SignBundle>, misses: Record<string, number>): HTMLElement {
  return h('ul', { class: 'study-recap', role: 'list' }, ...keys.map((key) => {
    const b = bundles.get(key)!;
    const due = progress().cards[key]?.dueAt;
    return h('li', {},
      h('div', {}, h('strong', { lang: 'zh' }, signText(b.text)), ` ${b.reading} · ${tx(b.meaning)}`,
        h('small', {}, misses[key] ? t('retryWord') : t('answeredFirst')),
        due ? h('small', { class: 'num' }, `${t('reviewAt')}: ${dateLabel(due)}`) : null),
      exampleLine(b));
  }));
}

export function loadingStudy(): HTMLElement {
  return h('div', { class: 'study-loading' }, t('studyLoading'), h('progress', { 'aria-label': t('studyLoading') }));
}

export function studyError(): HTMLElement {
  return h('div', { class: 'study-loading' }, h('p', { role: 'alert' }, t('studyError')),
    h('button', { class: 'btn btn-primary', type: 'button', onclick: () => location.reload() }, t('retryLoad')));
}

export function toneGuide(): HTMLElement {
  return h('details', { class: 'tone-guide' }, h('summary', {}, t('studyWithPinyin')),
    h('p', { class: 'tone-note' }, t('pinyinKey'), ' ', t('rememberTone')),
    h('ul', {}, ...(['mā', 'má', 'mǎ', 'mà', 'ma'] as const).map((syllable, idx) =>
      h('li', {},
        toneContourSvg((idx + 1) as 1 | 2 | 3 | 4 | 5, { width: 42, height: 24 }),
        h('strong', { lang: 'zh-Latn' }, syllable),
        toneNote(syllable)))));
}

export function readingCheck(passage: Passage): HTMLElement {
  const text = passage[textScript()];
  const line = h('p', { lang: `zh-${textScript()}` }, text);
  const show = h('input', { type: 'checkbox' });
  show.addEventListener('change', () => {
    if (!show.checked) { line.textContent = text; return; }
    const syllables = passage.pinyin.split(' ');
    line.replaceChildren(...[...text].map((ch) => /\p{Script=Han}/u.test(ch)
      ? h('ruby', {}, ch, h('rt', { lang: 'zh-Latn' }, syllables.shift())) : ch));
  });
  return h('div', { class: 'passage' }, line, h('label', {}, show, t('showPronunciation')),
    h('div', { class: 'passage-question' }, tx({ en: passage.ask, 'zh-Hans': passage.askHans, 'zh-Hant': passage.askHant })));
}
