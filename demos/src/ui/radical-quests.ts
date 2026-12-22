// Semantic-Radical & Phonetic Family Quests modal ("字族探索"):
// Guides learners through 3 pedagogical stages per radical family (水/氵, 木, 火, 心/忄, 青, etc.):
// 1. Discover the radical meaning & tap family characters to hear real pronunciations
// 2. Spot the building block across a 6-character board (reusing Component Spotter)
// 3. Infer character meanings using the highlighted radical clue
import { cancelSpeech, chime, prepareSection, speakLine, type Section } from '../audio';
import { loadCollection } from '../content';
import { h } from '../dom';
import { signText, t, textScript, tx } from '../i18n';
import { completeRadicalQuest, habitState, onProgressChange, progress } from '../progress';
import {
  buildFamilyInferenceQuestions,
  buildFamilyQuestRound,
  buildRadicalFamilies,
  type RadicalFamilyKind,
} from '../radical-families';
import type { CollectionBundle } from '../../shared/bundle-types.ts';
import { confetti, mascot, speakerButton } from './common';
import { renderComponentSpotter } from './component-spotter';
import { progressRing } from './daily-quests';
import { theaterHref } from './etymology';
import { attachLightDismiss } from './pack-inspector';
import { chooseByNumber } from './recall';
import { loadingStudy, studyError } from './study';

let activeRadicalDialog: HTMLDialogElement | null = null;

/** Compact horizontal family launcher strip embedded in Review Studio's Radical Detective mode. */
export function renderRadicalFamilyStrip(
  coll: CollectionBundle,
  onPick: (familyId: string) => void,
): { el: HTMLElement; cleanup: () => void } | null {
  const doneIds = habitState().radicalQuests ?? [];
  const families = buildRadicalFamilies(coll, progress().cards, doneIds);
  if (families.length === 0) return null;

  const el = h('div', { class: 'radical-strip-wrap' },
    h('div', { class: 'radical-strip-head' },
      h('span', { class: 'radical-strip-label' }, `🌳 ${t('radicalFamiliesTitle')}`),
      h('button', {
        type: 'button',
        class: 'btn btn-ghost small',
        onclick: () => { chime('tap'); openRadicalQuestsDialog(); },
      }, `${t('radicalExploreAll')} →`)),
    h('div', { class: 'radical-strip' },
      ...families.slice(0, 10).map((f) =>
        h('button', {
          type: 'button',
          class: `radical-pill${f.questDone ? ' is-done' : ''}`,
          style: { '--u': f.color },
          'data-family': f.id,
          onclick: () => { chime('tap'); onPick(f.id); },
        },
          h('span', { class: 'radical-pill-glyph', lang: 'zh' }, f.variants.length > 1 ? f.variants.join('·') : f.glyph),
          h('span', { class: 'radical-pill-meta' },
            `${tx(f.title)} (${f.members.length})`),
          h('span', { class: 'radical-pill-check', hidden: !f.questDone, 'aria-label': t('radicalQuestDone') }, '✓')))));

  // Keep the launch button mounted so the dialog can restore focus to it.
  const cleanup = onProgressChange(() => {
    const done = new Set(habitState().radicalQuests);
    for (const pill of el.querySelectorAll<HTMLElement>('.radical-pill')) {
      const complete = done.has(pill.dataset.family!);
      pill.classList.toggle('is-done', complete);
      pill.querySelector<HTMLElement>('.radical-pill-check')!.hidden = !complete;
    }
  });
  return { el, cleanup };
}

/** Open the Semantic-Radical Family Quests gallery or jump directly into a specific family quest. */
export function openRadicalQuestsDialog(initialFamilyId?: string): void {
  activeRadicalDialog?.close();
  activeRadicalDialog?.remove();

  let secPromise: Promise<Section | null> | null = null;
  let stageCleanup: (() => void) | null = null;
  let filter: 'all' | RadicalFamilyKind = 'all';

  const clearStage = () => {
    stageCleanup?.();
    stageCleanup = null;
    cancelSpeech();
  };

  const titleEl = h('h1', { id: 'radical-quests-title' }, t('radicalFamiliesTitle'));
  const kickerEl = h('div', { class: 'guide-unit-kicker' }, t('radicalFamiliesKicker'));
  const headEl = h('div', { class: 'guide-head', style: { '--u': '#0f766e' } },
    h('div', {}, kickerEl, titleEl),
    h('button', {
      type: 'button',
      class: 'icon-close',
      'aria-label': t('close'),
      autofocus: true,
      onclick: () => { chime('tap'); dialog.close(); },
    }, '✕'));
  const body = h('div', { class: 'guide-body radical-body' }, loadingStudy());

  const dialog = h('dialog', {
    class: 'guide-dialog radical-dialog',
    'aria-labelledby': 'radical-quests-title',
  }, headEl, body);

  attachLightDismiss(dialog);
  dialog.addEventListener('close', () => {
    clearStage();
    dialog.remove();
    if (activeRadicalDialog === dialog) activeRadicalDialog = null;
  });

  activeRadicalDialog = dialog;
  document.body.appendChild(dialog);
  dialog.showModal();
  chime('pop');

  void loadCollection('first-500').then((coll) => {
    if (!dialog.open) return;

    const hearSign = (key: string) => {
      const sum = coll.signs[key];
      if (!sum) return;
      secPromise ??= prepareSection(coll.audio);
      void secPromise.then((sec) => speakLine(sec, sum.clip, signText(sum.text), 'zh'));
    };

    const getFamilies = () => buildRadicalFamilies(coll, progress().cards, habitState().radicalQuests ?? []);

    const renderGallery = () => {
      clearStage();
      const families = getFamilies();
      const doneTotal = families.filter((f) => f.questDone).length;
      headEl.style.setProperty('--u', '#0f766e');
      kickerEl.textContent = `${t('radicalFamiliesKicker')} · ${doneTotal} / ${families.length} ${t('radicalCompleted')}`;
      titleEl.textContent = t('radicalFamiliesTitle');

      const visible = filter === 'all' ? families : families.filter((f) => f.kind === filter);
      const filterBar = h('div', { class: 'seg radical-filters', role: 'group', 'aria-label': t('radicalFamiliesTitle') },
        ...([
          ['all', t('radicalFilterAll')],
          ['semantic', t('radicalFilterSemantic')],
          ['phonetic', t('radicalFilterPhonetic')],
        ] as const).map(([id, label]) =>
          h('button', {
            type: 'button',
            class: `chip ${filter === id ? 'on' : ''}`,
            'aria-pressed': String(filter === id),
            onclick: () => { chime('tap'); filter = id; renderGallery(); },
          }, label)));

      const grid = h('div', { class: 'radical-grid' },
        ...visible.map((f) => {
          const previewChars = f.members.slice(0, 7).map((k) => signText(coll.signs[k].text)).join(' ');
          return h('article', {
            class: `radical-card${f.questDone ? ' is-done' : ''}`,
            style: { '--u': f.color },
            'data-family': f.id,
          },
            h('div', { class: 'radical-card-top' },
              h('div', { class: 'radical-emblem', lang: 'zh' },
                h('span', { class: 'radical-emblem-main' }, f.glyph),
                f.variants.length > 1 ? h('span', { class: 'radical-emblem-var' }, f.variants.slice(1).join(' ')) : null),
              h('div', { class: 'radical-card-info' },
                h('div', { class: 'radical-card-title-row' },
                  h('strong', {}, tx(f.title)),
                  f.questDone ? h('span', { class: 'radical-done-pill' }, `✓ ${t('radicalQuestDone')}`) : null),
                h('p', { class: 'radical-card-clue' }, tx(f.clue))),
              progressRing(f.pct, `${tx(f.title)} ${f.learnedCount}/${f.members.length}`, `${f.learnedCount}/${f.members.length}`, 46)),
            h('div', { class: 'radical-card-foot' },
              h('span', { class: 'radical-preview-chars', lang: 'zh' },
                previewChars,
                f.members.length > 7 ? ` +${f.members.length - 7}` : ''),
              h('button', {
                type: 'button',
                class: `btn ${f.questDone ? 'btn-secondary' : 'btn-primary'} small`,
                onclick: () => { chime('tap'); runFamilyQuest(f.id); },
              }, f.questDone ? t('radicalReplayQuest') : `${t('radicalStartQuest')} →`)));
        }));

      body.replaceChildren(
        h('p', { class: 'study-note radical-intro' }, t('radicalFamiliesSubtitle')),
        filterBar,
        grid,
      );
    };

    const runFamilyQuest = (familyId: string) => {
      const families = getFamilies();
      const family = families.find((f) => f.id === familyId);
      if (!family) { renderGallery(); return; }

      headEl.style.setProperty('--u', family.color);
      kickerEl.textContent = `${t('radicalQuestKicker')} · ${family.variants.join(' / ')}`;
      titleEl.textContent = tx(family.title);

      let mistakes = 0;
      const practicedKeys = new Set<string>();

      const questNav = (stepNo: 1 | 2 | 3) => h('div', { class: 'radical-quest-nav' },
        h('button', {
          type: 'button',
          class: 'btn btn-ghost small',
          onclick: () => { chime('tap'); renderGallery(); },
        }, `← ${t('radicalBackAll')}`),
        h('ol', { class: 'radical-steps', 'aria-label': t('radicalQuestKicker') },
          ...([
            [1, t('radicalStageDiscover')],
            [2, t('radicalStageSpot')],
            [3, t('radicalStageInfer')],
          ] as const).map(([n, label]) =>
            h('li', {
              class: `radical-step${stepNo === n ? ' on' : stepNo > n ? ' done' : ''}`,
              ...(stepNo === n ? { 'aria-current': 'step' } : {}),
            }, `${n}. ${label}`))));

      // ---- Stage 1: Discover the Family ----
      const showDiscover = () => {
        clearStage();
        const p = progress();
        const sampleMembers = family.members.slice(0, 12);
        const memberCards = sampleMembers.map((k) => {
          const sum = coll.signs[k];
          const learned = !!p.cards[k];
          return h('button', {
            type: 'button',
            class: `radical-member-btn${learned ? ' is-learned' : ''}`,
            onclick: () => { chime('tap'); hearSign(k); },
          },
            h('span', { class: 'radical-member-char', lang: 'zh' }, signText(sum.text)),
            h('span', { class: 'radical-member-py', lang: 'zh-Latn' }, sum.reading),
            h('span', { class: 'radical-member-en' }, tx(sum.meaning)),
            sum.parts?.length ? h('span', { class: 'comp-formula', lang: 'zh' }, sum.parts.join(' + ')) : null);
        });

        const nextBtn = h('button', {
          type: 'button',
          class: 'btn btn-primary',
          onclick: () => { chime('tap'); showSpot(); },
        }, `${t('radicalStageSpot')} →`);

        body.replaceChildren(
          questNav(1),
          h('div', { class: 'radical-hero-banner', style: { '--u': family.color } },
            h('div', { class: 'radical-hero-glyph-wrap' },
              h('span', { class: 'radical-hero-glyph', lang: 'zh' }, family.glyph),
              family.variants.length > 1
                ? h('span', { class: 'radical-hero-alt', lang: 'zh' }, `${t('radicalSideForm')}: ${family.variants.slice(1).join(' ')}`)
                : null,
              family.partKey ? speakerButton(() => hearSign(family.partKey!)) : null),
            h('div', { class: 'radical-hero-copy' },
              h('p', { class: 'radical-hero-clue' }, tx(family.clue)),
              h('p', { class: 'study-note' }, t('radicalTapMembers')))),
          h('div', { class: 'radical-member-grid' }, ...memberCards),
          h('div', { class: 'radical-stage-foot' },
            family.partKey
              ? h('a', {
                href: theaterHref(family.partKey),
                class: 'btn btn-ghost small',
                onclick: () => dialog.close(),
              }, `${t('lookCloser')} (${family.glyph}) →`)
              : null,
            nextBtn),
        );
      };

      // ---- Stage 2: Spot the Building Block ----
      const showSpot = () => {
        clearStage();
        const round = buildFamilyQuestRound(coll, family, Math.random, textScript());
        if (!round) { showInfer(); return; }

        const feedback = h('div', { class: 'review-feedback', hidden: true });
        const nextBtn = h('button', {
          type: 'button',
          class: 'btn btn-primary',
          onclick: () => { chime('tap'); showInfer(); },
        }, `${t('radicalStageInfer')} →`);

        const widget = renderComponentSpotter({
          coll,
          round,
          onSpeak: (k) => hearSign(k),
          onComplete: (exact, targetKeys) => {
            targetKeys.forEach((k) => practicedKeys.add(k));
            if (!exact) mistakes++;
            chime(exact ? 'correct' : 'wrong');
            const listText = targetKeys.map((k) => signText(coll.signs[k].text)).join(' · ');
            feedback.hidden = false;
            feedback.replaceChildren(
              h('p', { class: 'info-fact' },
                `${exact ? '✔ ' + t('correct') : '✖ ' + t('wrong')} ${round.part} → ${listText}`),
              nextBtn,
            );
            nextBtn.focus();
          },
        });
        stageCleanup = widget.cleanup;

        body.replaceChildren(
          questNav(2),
          h('h2', { class: 'prompt radical-stage-prompt' }, t('qSpotComponent')),
          widget.el,
          feedback,
        );
      };

      // ---- Stage 3: Infer Meanings Using the Radical Clue ----
      const showInfer = () => {
        const questions = buildFamilyInferenceQuestions(coll, family, 3);
        if (questions.length === 0) { showComplete(); return; }
        let qIdx = 0;

        const renderQ = () => {
          clearStage();
          if (qIdx >= questions.length) { showComplete(); return; }
          const q = questions[qIdx];
          const target = coll.signs[q.targetKey];
          practicedKeys.add(q.targetKey);
          const disp = signText(target.text);
          const varSet = new Set(family.variants);
          let answered = false;

          const feedback = h('div', { class: 'review-feedback', hidden: true });
          const nextBtn = h('button', {
            type: 'button',
            class: 'btn btn-primary',
            onclick: () => { chime('tap'); qIdx++; renderQ(); },
          }, qIdx + 1 < questions.length ? `${t('continue')} →` : `${t('radicalFinishQuest')} 🎉`);

          const formulaRow = h('div', { class: 'radical-clue-formula', lang: 'zh' },
            ...q.parts.flatMap((part, idx) => {
              const chip = h('span', {
                class: `radical-part-chip${varSet.has(part) ? ' is-focus' : ''}`,
              }, part);
              return idx > 0 ? [h('span', { class: 'radical-plus', 'aria-hidden': 'true' }, '+'), chip] : [chip];
            }));

          const grid = h('div', { class: 'choices' });
          const btns = new Map<string, HTMLButtonElement>();
          q.optionKeys.forEach((optKey, idx) => {
            const opt = coll.signs[optKey];
            const b = h('button', {
              type: 'button',
              class: 'choice',
              'data-key': String(idx + 1),
              'data-sign': optKey,
              onclick: () => {
                if (answered) return;
                answered = true;
                const ok = optKey === q.targetKey;
                if (!ok) mistakes++;
                chime(ok ? 'correct' : 'wrong');
                hearSign(q.targetKey);
                for (const [k, btn] of btns) {
                  btn.disabled = true;
                  if (k === q.targetKey) btn.classList.add('right');
                  else if (k === optKey && !ok) btn.classList.add('wrong');
                }
                feedback.hidden = false;
                feedback.replaceChildren(
                  h('p', { class: 'info-fact' },
                    `${ok ? '✔ ' + t('correct') : '✖ ' + t('wrong')} ${disp} (${target.reading}) — ${tx(target.meaning)}`),
                  nextBtn,
                );
                nextBtn.focus();
              },
            }, tx(opt.meaning));
            btns.set(optKey, b);
            grid.appendChild(b);
          });

          const onKey = (e: KeyboardEvent) => {
            if (e.target instanceof HTMLInputElement) return;
            if (!answered) chooseByNumber(grid, e);
          };
          dialog.addEventListener('keydown', onKey);
          stageCleanup = () => dialog.removeEventListener('keydown', onKey);

          body.replaceChildren(
            questNav(3),
            h('div', { class: 'today-top' },
              h('h2', { class: 'prompt radical-stage-prompt' }, t('radicalInferPrompt')),
              h('span', { class: 'lesson-step-count num' }, `${qIdx + 1} / ${questions.length}`)),
            h('div', { class: 'prompt-card radical-infer-card' },
              h('div', { class: 'comp-hero-row' },
                h('span', { class: 'radical-infer-glyph', lang: 'zh' }, disp),
                speakerButton(() => hearSign(q.targetKey))),
              h('div', { class: 'prompt-sub', lang: 'zh-Latn' }, target.reading),
              formulaRow),
            grid,
            feedback,
          );
          hearSign(q.targetKey);
        };
        renderQ();
      };

      // ---- Quest Complete ----
      const showComplete = () => {
        clearStage();
        const award = completeRadicalQuest(family.id, [...practicedKeys], mistakes);
        chime('complete');
        const updatedFamilies = getFamilies();
        const nextFamily = updatedFamilies.find((f) => !f.questDone && f.id !== family.id)
          ?? updatedFamilies[(updatedFamilies.findIndex((f) => f.id === family.id) + 1) % updatedFamilies.length];

        body.replaceChildren(
          h('div', { class: 'results radical-complete' },
            mascot(116, 'cheer'),
            h('h2', {}, t('radicalQuestComplete')),
            h('p', { class: 'study-note' }, `${family.variants.join(' / ')} · ${tx(family.title)}`),
            h('div', { class: 'award-row' },
              h('div', { class: 'award xp num' }, `+${award.xp} XP`),
              h('div', { class: 'award streak num' }, `🔥 ${award.streak} ${t('streak')}`),
              award.freezeEarned ? h('div', { class: 'award freeze' }, `🧊 ${t('streakFreezeEarned')}`) : null),
            h('div', { class: 'hero-cta-row' },
              nextFamily
                ? h('button', {
                  type: 'button',
                  class: 'btn btn-primary',
                  onclick: () => { chime('tap'); runFamilyQuest(nextFamily.id); },
                }, `${t('radicalNextFamily')}: ${nextFamily.glyph} →`)
                : null,
              h('button', {
                type: 'button',
                class: 'btn btn-secondary',
                onclick: () => { chime('tap'); renderGallery(); },
              }, t('radicalBackAll')))),
        );
        confetti(dialog);
      };

      showDiscover();
    };

    if (initialFamilyId) runFamilyQuest(initialFamilyId);
    else renderGallery();
  }).catch(() => {
    if (dialog.open) body.replaceChildren(studyError());
  });
}
