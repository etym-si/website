// 30-second Quick Level Check modal: samples 5 graduated characters from the 500-character course
// and recommends the best starting collection and unit so learners never feel bored or overwhelmed.
import { chime } from '../audio';
import { CATALOG, defaultCollectionId, loadCollection } from '../content';
import { h } from '../dom';
import { signText, t, tx } from '../i18n';
import { buildPlacementQuestions, recommendStartingPoint } from '../placement';
import { attachLightDismiss } from './pack-inspector';

let activePlacement: HTMLDialogElement | null = null;

export function openPlacementDialog(): void {
  activePlacement?.close();
  activePlacement?.remove();

  const body = h('div', { class: 'guide-body placement-body' },
    h('p', { class: 'study-note' }, t('studyLoading')));

  const titleId = 'placement-dialog-title';
  const dialog = h('dialog', { class: 'guide-dialog placement-dialog', 'aria-labelledby': titleId },
    h('div', { class: 'guide-head', style: { '--u': '#1b7f55' } },
      h('div', {},
        h('div', { class: 'guide-unit-kicker' }, t('quickCheck')),
        h('h1', { id: titleId }, t('placementTitle'))),
      h('button', {
        type: 'button',
        class: 'icon-close',
        'aria-label': t('close'),
        autofocus: true,
        onclick: () => { chime('tap'); dialog.close(); },
      }, '✕')),
    body,
  );

  attachLightDismiss(dialog);
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (activePlacement === dialog) activePlacement = null;
  });
  activePlacement = dialog;
  document.body.appendChild(dialog);
  dialog.showModal();
  chime('pop');

  const targetCollId = CATALOG.collections.some((c) => c.id === 'first-500') ? 'first-500' : defaultCollectionId();
  const hasStarter = CATALOG.collections.some((c) => c.id === 'film-36');

  void loadCollection(targetCollId).then((coll) => {
    if (!dialog.isConnected) return;
    const questions = buildPlacementQuestions(coll, { count: 5 });
    if (questions.length === 0) { dialog.close(); return; }
    const answers: { unit: number; correct: boolean }[] = [];
    let idx = 0;

    const showResult = () => {
      const rec = recommendStartingPoint(coll, answers, hasStarter);
      const unitObj = !rec.useStarter ? coll.units.find((u) => u.n === rec.unit) : null;
      const destHash = `#/lesson/${rec.collectionId}/${rec.lessonId}`;
      const desc = rec.useStarter
        ? t('placementTryStarter')
        : `${t('unit')} ${rec.unit}${unitObj ? ` · ${tx(unitObj.title)}` : ''}`;

      chime('complete');
      body.replaceChildren(
        h('div', { class: 'placement-result' },
          h('div', { class: 'placement-score num' }, `${t('placementScore')}: ${rec.score} / ${rec.total}`),
          h('h2', {}, t('placementResult')),
          h('p', { class: 'placement-rec-title' }, desc),
          h('div', { class: 'hero-cta-row' },
            h('button', {
              type: 'button',
              class: 'btn btn-primary',
              onclick: () => {
                chime('tap');
                dialog.close();
                location.hash = destHash;
              },
            }, `▶ ${t('placementGo')}`),
            h('button', {
              type: 'button',
              class: 'btn btn-secondary',
              onclick: () => {
                chime('tap');
                dialog.close();
                location.hash = `#/learn/${rec.collectionId}`;
              },
            }, t('courseMap')))),
      );
    };

    const showQuestion = () => {
      if (idx >= questions.length) { showResult(); return; }
      const q = questions[idx];
      const target = coll.signs[q.targetKey];
      const pct = Math.round((idx / questions.length) * 100);
      const record = (correct: boolean) => {
        chime(correct ? 'correct' : 'tap');
        answers.push({ unit: q.unit, correct });
        idx++;
        showQuestion();
      };

      const choices = h('div', { class: 'choices text-choices', 'data-answer': tx(target.meaning) },
        ...q.optionKeys.map((k, i) => {
          const sum = coll.signs[k];
          return h('button', {
            type: 'button',
            class: 'choice',
            'data-key': String(i + 1),
            onclick: () => record(k === q.targetKey),
          }, h('span', { class: 'choice-text' }, tx(sum.meaning)));
        }),
      );

      body.replaceChildren(
        h('p', { class: 'study-note' }, t('placementSubtitle')),
        h('div', { class: 'placement-prog-row' },
          h('div', { class: 'goal-bar' }, h('div', { class: 'goal-fill', style: { width: `${pct}%` } })),
          h('span', { class: 'lesson-step-count num' }, `${idx + 1} / ${questions.length}`)),
        h('div', { class: 'prompt-card' },
          h('div', { class: 'prompt-big-char', lang: 'zh' }, signText(target.text))),
        choices,
        h('button', {
          type: 'button',
          class: 'btn btn-ghost small',
          onclick: () => record(false),
        }, t('placementSkip')),
      );
    };

    showQuestion();
  }).catch(() => {
    if (dialog.isConnected) body.replaceChildren(h('p', { role: 'alert' }, t('studyError')));
  });
}
