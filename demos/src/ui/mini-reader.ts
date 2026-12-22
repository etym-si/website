// Unit Mini-Reader modal ("Read Together"): bridges isolated character learning into immediate
// reading of the unit's passage with tap-to-hear character spotlights, toggleable pinyin ruby,
// and an optional English meaning reveal.
import { chime, localMandarin, prepareSection, speakLine, speakPhrase, type Section } from '../audio';
import { h } from '../dom';
import { signText, t, textScript, tx } from '../i18n';
import type { CollectionBundle, SignSummary, UnitB } from '../../shared/bundle-types.ts';
import { buildCharLookup, theaterHref } from './etymology';
import { attachLightDismiss } from './pack-inspector';
import { toneContourSvg } from './tone-contour';
import { parsePinyinTone } from '../pinyin';

let activeReader: HTMLDialogElement | null = null;

export function openUnitMiniReader(coll: CollectionBundle, unit: UnitB): void {
  const passage = unit.passage;
  if (!passage) return;

  activeReader?.close();
  activeReader?.remove();

  const script = textScript();
  const text = passage[script];
  const syllables = passage.pinyin.trim().split(/\s+/);
  const lookup = buildCharLookup(coll);
  const unitSet = new Set(unit.signs);
  let secPromise: Promise<Section | null> | null = null;

  const hearSign = (sum: SignSummary) => {
    secPromise ??= prepareSection(coll.audio);
    void secPromise.then((sec) => speakLine(sec, sum.clip, signText(sum.text), 'zh'));
  };

  let showPinyin = true;
  let showEnglish = false;

  const passageHost = h('div', { class: 'reader-passage', lang: `zh-${script}` });
  const spotlight = h('div', { class: 'reader-spotlight', 'aria-live': 'polite' },
    h('p', { class: 'study-note' }, t('unitReaderHint')));
  const translation = h('p', { class: 'reader-en', lang: 'en', hidden: true }, passage.en);

  const inspectChar = (ch: string, syll: string, sum?: SignSummary) => {
    chime('tap');
    if (sum) {
      hearSign(sum);
      const { tone } = parsePinyinTone(sum.reading);
      spotlight.replaceChildren(
        h('div', { class: 'reader-spot-main' },
          h('span', { class: 'reader-spot-char', lang: `zh-${script}` }, signText(sum.text)),
          toneContourSvg(tone, { width: 46, height: 28 }),
          h('div', { class: 'reader-spot-meta' },
            h('strong', { class: 'guide-pinyin', lang: 'zh-Latn' }, sum.reading),
            h('span', { class: 'guide-meaning' }, tx(sum.meaning)))),
        h('a', {
          href: theaterHref(sum.key),
          class: 'btn btn-ghost small',
          onclick: () => dialog.close(),
        }, `${t('lookCloser')} →`),
      );
    } else {
      if (localMandarin()) speakPhrase(ch);
      spotlight.replaceChildren(
        h('div', { class: 'reader-spot-main' },
          h('span', { class: 'reader-spot-char', lang: `zh-${script}` }, ch),
          syll ? h('strong', { class: 'guide-pinyin', lang: 'zh-Latn' }, syll) : null),
      );
    }
  };

  const renderPassage = () => {
    let sIdx = 0;
    const nodes = [...text].map((ch) => {
      if (!/\p{Script=Han}/u.test(ch)) {
        return h('span', { class: 'reader-punct', 'aria-hidden': 'true' }, ch);
      }
      const syll = syllables[sIdx++] ?? '';
      const sum = lookup.get(ch);
      const isUnit = !!(sum && unitSet.has(sum.key));
      return h('button', {
        type: 'button',
        class: `reader-char-btn${isUnit ? ' is-unit' : ''}`,
        'aria-label': `${ch}${syll ? ` ${syll}` : ''}${sum ? ` ${tx(sum.meaning)}` : ''}`,
        onclick: () => inspectChar(ch, syll, sum),
      },
        showPinyin && syll ? h('small', { class: 'reader-rt', lang: 'zh-Latn' }, syll) : null,
        h('span', { class: 'reader-glyph' }, ch));
    });
    passageHost.replaceChildren(...nodes);
  };

  const pinyinCheck = h('input', { type: 'checkbox' });
  pinyinCheck.checked = showPinyin;
  pinyinCheck.addEventListener('change', () => {
    showPinyin = pinyinCheck.checked;
    renderPassage();
  });

  const enCheck = h('input', { type: 'checkbox' });
  enCheck.checked = showEnglish;
  enCheck.addEventListener('change', () => {
    showEnglish = enCheck.checked;
    translation.hidden = !showEnglish;
  });

  const listenAllBtn = localMandarin()
    ? h('button', {
      type: 'button',
      class: 'btn btn-secondary small',
      onclick: () => { chime('tap'); speakPhrase(text); },
    }, `🔊 ${t('listenPhrase')}`)
    : null;

  const titleId = 'unit-reader-title';
  const dialog = h('dialog', { class: 'guide-dialog reader-dialog', 'aria-labelledby': titleId },
    h('div', { class: 'guide-head', style: { '--u': unit.color } },
      h('div', {},
        h('div', { class: 'guide-unit-kicker' }, `${t('unit')} ${unit.n} · ${t('unitReaderTitle')}`),
        h('h1', { id: titleId }, tx(unit.title))),
      h('button', {
        type: 'button',
        class: 'icon-close',
        'aria-label': t('close'),
        autofocus: true,
        onclick: () => { chime('tap'); dialog.close(); },
      }, '✕')),
    h('div', { class: 'guide-body reader-body' },
      passageHost,
      translation,
      h('div', { class: 'reader-controls' },
        listenAllBtn,
        h('label', { class: 'reader-toggle' }, pinyinCheck, t('showPronunciation')),
        h('label', { class: 'reader-toggle' }, enCheck, t('showTranslation'))),
      spotlight),
  );

  renderPassage();
  attachLightDismiss(dialog);
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (activeReader === dialog) activeReader = null;
  });
  activeReader = dialog;
  document.body.appendChild(dialog);
  dialog.showModal();
  chime('pop');
}
