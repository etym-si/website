// Unit Guidebook dialog: preview every character in a unit with pronunciation,
// meaning, component breakdown, and mastery status before or between lessons.
import { symbol } from './tracks';
import { h } from '../dom';
import { signText, t, tx } from '../i18n';
import { chime, prepareSection, speakLine, type Section } from '../audio';
import { cardOf } from '../progress';
import { masteryTier, isDue } from '../srs';
import { attachLightDismiss } from './pack-inspector';
import { originBadge, theaterHref } from './etymology';
import type { CollectionBundle, UnitB } from '../../shared/bundle-types.ts';

let activeGuide: HTMLDialogElement | null = null;

function tierBadge(key: string): HTMLElement {
  const c = cardOf(key);
  if (c && isDue(c)) return h('span', { class: 'tier-pill tier-due' }, t('tierDue'));
  const tier = masteryTier(c);
  const label =
    tier === 'mastered' ? t('tierMastered')
    : tier === 'familiar' ? t('tierFamiliar')
    : tier === 'learning' ? t('tierLearning')
    : t('tierNew');
  return h('span', { class: `tier-pill tier-${tier}` }, label);
}

export function openUnitGuidebook(coll: CollectionBundle, unit: UnitB): void {
  activeGuide?.close();
  activeGuide?.remove();
  let secPromise: Promise<Section | null> | null = null;
  const hear = (key: string, text: string) => {
    secPromise ??= prepareSection(coll.audio);
    void secPromise.then((sec) => speakLine(sec, coll.signs[key]?.clip, text, 'zh'));
  };

  const rows = unit.signs.map((key) => {
    const sum = coll.signs[key];
    if (!sum) return null;
    const disp = signText(sum.text);
    const parts = sum.parts?.length ? sum.parts.join(' + ') : '';
    const badge = originBadge(sum.originType);
    return h('li', { class: 'guide-row' },
      h('button', {
        type: 'button',
        class: 'guide-speak',
        'aria-label': `${t('tapToHear')} ${disp} ${sum.reading}`,
        onclick: () => hear(key, disp),
      },
        h('span', { class: 'guide-char', lang: 'zh' }, disp),
        h('span', { class: 'guide-audio-icon', 'aria-hidden': 'true' }, symbol('sound'))),
      h('div', { class: 'guide-info' },
        h('div', { class: 'guide-top' },
          h('strong', { class: 'guide-pinyin' }, sum.reading),
          h('span', { class: 'guide-meaning' }, tx(sum.meaning)),
          tierBadge(key)),
        badge || parts
          ? h('div', { class: 'guide-sub' },
            badge,
            parts ? h('span', { class: 'guide-parts', lang: 'zh' }, `${parts} → ${disp}`) : null)
          : null),
      h('a', {
        href: theaterHref(key),
        class: 'btn btn-ghost small guide-open',
        onclick: () => dialog.close(),
      }, `${t('lookCloser')} →`));
  });

  const firstLesson = coll.lessons.find((l) => l.unit === unit.n);
  const titleId = 'guidebook-title';
  const dialog = h('dialog', { class: 'guide-dialog', 'aria-labelledby': titleId },
    h('div', { class: 'guide-head', style: { '--u': unit.color } },
      h('div', {},
        h('div', { class: 'guide-unit-kicker' }, `${t('unit')} ${unit.n}`),
        h('h1', { id: titleId }, tx(unit.title))),
      h('button', {
        type: 'button',
        class: 'icon-close',
        'aria-label': t('close'),
        autofocus: true,
        onclick: () => { chime('tap'); dialog.close(); },
      }, '✕')),
    h('div', { class: 'guide-body' },
      h('ul', { class: 'guide-list', role: 'list' }, ...rows),
      firstLesson
        ? h('div', { class: 'guide-foot' },
          h('button', {
            type: 'button',
            class: 'btn btn-primary',
            onclick: () => {
              chime('tap');
              dialog.close();
              location.hash = `#/lesson/${coll.id}/${firstLesson.id.slice(coll.id.length + 1)}`;
            },
          }, `▶ ${t('start')} · ${t('unit')} ${unit.n}`))
        : null),
  );

  attachLightDismiss(dialog);
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (activeGuide === dialog) activeGuide = null;
  });
  activeGuide = dialog;
  document.body.appendChild(dialog);
  dialog.showModal();
  chime('pop');
}
