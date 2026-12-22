// Dedicated Review Studio practice runners for Tone Trainer, Phrase Builder, and Radical Detective.
// Keeps review.ts compact while sharing real SRS scheduling, audio, and daily quest signals.
import { chime } from '../audio';
import { buildComponentRounds } from '../components-game';
import { CATALOG, loadSign } from '../content';
import { h } from '../dom';
import { signText, t, textScript, tx } from '../i18n';
import { buildPhrasePuzzle } from '../phrase-builder';
import { recordPractice } from '../progress';
import { settings } from '../settings';
import type { CollectionBundle } from '../../shared/bundle-types.ts';
import { button } from '../ui/common';
import { renderComponentSpotter } from '../ui/component-spotter';
import { renderPhraseBuilder } from '../ui/phrase-builder';
import { openRadicalQuestsDialog, renderRadicalFamilyStrip } from '../ui/radical-quests';
import { chooseByNumber } from '../ui/recall';
import { exampleLine, studyError, toneNote } from '../ui/study';
import { renderToneExercise } from '../ui/tone-contour';

export interface ReviewGameDeps {
  coll: CollectionBundle;
  allKeys: string[];
  stageHost: HTMLElement;
  isAlive: () => boolean;
  nextTicket: () => number;
  isCurrent: (ticket: number) => boolean;
  setCleanup: (fn: (() => void) | null) => void;
  say: (key: string, slow?: boolean) => Promise<void>;
  showSessionComplete: (count: number) => void;
}

/** Run Tone Trainer session with visual pitch-contour curves + normal/slow Mandarin audio. */
export async function runToneSession(queue: string[], deps: ReviewGameDeps): Promise<void> {
  let idx = 0;
  let answered = 0;
  let combo = 0;

  const show = async () => {
    const ticket = deps.nextTicket();
    if (idx >= queue.length) {
      deps.showSessionComplete(answered);
      return;
    }
    const key = queue[idx];
    const bundle = await loadSign(deps.coll.signs[key]).catch(() => null);
    if (!deps.isAlive() || !deps.isCurrent(ticket)) return;
    if (!bundle) { deps.stageHost.replaceChildren(studyError()); return; }

    const disp = signText(bundle.text);
    const feedback = h('div', { class: 'review-feedback', hidden: true });
    const nextBtn = button(t('continue'), () => { idx++; void show(); }, 'primary');

    const ex = renderToneExercise({
      char: disp,
      reading: bundle.reading,
      meaning: tx(bundle.meaning),
      playNormal: () => void deps.say(key, false),
      playSlow: () => void deps.say(key, true),
      onAnswer: (ok) => {
        if (!feedback.hidden || !deps.isCurrent(ticket)) return;
        combo = ok ? combo + 1 : 0;
        recordPractice(key, ok ? 'good' : 'again', { combo });
        if (ok) answered++;
        else queue.push(key);
        chime(ok ? 'correct' : 'wrong');
        feedback.hidden = false;
        feedback.replaceChildren(
          h('p', { class: 'info-fact' },
            `${ok ? '✔ ' + t('correct') : '✖ ' + t('wrong')} ${disp} (${bundle.reading}) — ${toneNote(bundle.reading)}`),
          ...(bundle.example ? [exampleLine(bundle)!] : []),
          nextBtn,
        );
        nextBtn.focus();
      },
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'Enter' && !feedback.hidden && e.target === document.body) { nextBtn.click(); return; }
      chooseByNumber(ex.el, e);
    };
    window.addEventListener('keydown', onKey);
    deps.setCleanup(() => { ex.cleanup(); window.removeEventListener('keydown', onKey); });

    deps.stageHost.replaceChildren(
      h('div', { class: 'today-top', style: { width: '100%' } },
        h('h2', { class: 'prompt', style: { margin: '0' } }, t('qTonePick')),
        h('span', { class: 'lesson-step-count num' }, `${idx + 1} / ${queue.length}`)),
      ex.el,
      feedback,
    );
  };
  await show();
}

/** Run Phrase Builder session: assemble contextual Chinese phrases from scrambled character tiles. */
export async function runPhraseSession(queue: string[], deps: ReviewGameDeps): Promise<void> {
  let idx = 0;
  let answered = 0;
  let combo = 0;
  const script = textScript();
  const distractorPool = deps.allKeys.map((k) => ({
    char: signText(deps.coll.signs[k].text),
    pinyin: deps.coll.signs[k].reading,
  }));

  const show = async () => {
    const ticket = deps.nextTicket();
    if (idx >= queue.length) {
      deps.showSessionComplete(answered);
      return;
    }
    const key = queue[idx];
    const bundle = await loadSign(deps.coll.signs[key]).catch(() => null);
    if (!deps.isAlive() || !deps.isCurrent(ticket)) return;
    if (!bundle) { deps.stageHost.replaceChildren(studyError()); return; }

    const disp = signText(bundle.text);
    const puzzle = buildPhrasePuzzle(key, disp, bundle.example, script, distractorPool);
    if (!puzzle) { idx++; void show(); return; }

    const feedback = h('div', { class: 'review-feedback', hidden: true });
    const nextBtn = button(t('continue'), () => { idx++; void show(); }, 'primary');

    const widget = renderPhraseBuilder({
      puzzle,
      initialShowPinyin: settings().learnerMode === 'kid',
      onComplete: (ok) => {
        if (!feedback.hidden || !deps.isCurrent(ticket)) return;
        combo = ok ? combo + 1 : 0;
        recordPractice(key, ok ? 'good' : 'again', { xp: ok ? 4 : 1, combo });
        if (ok) answered++;
        else queue.push(key);
        chime(ok ? 'correct' : 'wrong');
        feedback.hidden = false;
        feedback.replaceChildren(
          h('p', { class: 'info-fact' },
            `${ok ? '✔ ' + t('correct') : '✖ ' + t('wrong')} ${disp} (${bundle.reading}) — ${tx(bundle.meaning)}`),
          ...(bundle.example ? [exampleLine(bundle, false, true)!] : []),
          nextBtn,
        );
        nextBtn.focus();
      },
    });
    deps.setCleanup(widget.cleanup);

    deps.stageHost.replaceChildren(
      h('div', { class: 'today-top', style: { width: '100%' } },
        h('h2', { class: 'prompt', style: { margin: '0' } }, t('qBuildPhrase')),
        h('span', { class: 'lesson-step-count num' }, `${idx + 1} / ${queue.length}`)),
      widget.el,
      feedback,
    );
  };
  await show();
}

/** Run Radical / Component Detective session across shared building blocks in the course. */
export function runComponentSession(preferredKeys: string[], deps: ReviewGameDeps): void {
  const rounds = buildComponentRounds(deps.coll, { preferredKeys, script: textScript(), maxRounds: 5, boardSize: 6 });
  if (rounds.length === 0) {
    // The starter stories have no decompositions. Retrying the same deck cannot generate a board.
    deps.nextTicket();
    const course = CATALOG.collections.find(c => c.id === 'first-500' && c.system === deps.coll.system && c.id !== deps.coll.id);
    deps.stageHost.replaceChildren(h('div', { class: 'review-empty' },
      h('h2', {}, t('modeComponents')),
      h('p', { class: 'study-note' }, t('noComponentRounds')),
      course ? h('a', { class: 'btn btn-primary', href: '#/review/' + course.id + '?mode=components' }, tx(course.title) + ' →')
        : h('a', { class: 'btn btn-secondary', href: '#/learn/' + deps.coll.id }, t('navLearn'))));
    return;
  }
  let idx = 0;
  let solved = 0;
  let combo = 0;

  const show = () => {
    const ticket = deps.nextTicket();
    if (idx >= rounds.length) {
      deps.showSessionComplete(solved);
      return;
    }
    const round = rounds[idx];
    const feedback = h('div', { class: 'review-feedback', hidden: true });
    const nextBtn = button(t('continue'), () => { idx++; show(); }, 'primary');

    const widget = renderComponentSpotter({
      coll: deps.coll,
      round,
      onSpeak: (k) => void deps.say(k),
      onComplete: (exact, targetKeys) => {
        if (!feedback.hidden || !deps.isCurrent(ticket)) return;
        combo = exact ? combo + 1 : 0;
        for (const k of targetKeys) {
          recordPractice(k, exact ? 'good' : 'again', { xp: exact ? 3 : 1, combo });
        }
        if (exact) solved++;
        chime(exact ? 'correct' : 'wrong');
        const listText = targetKeys.map((k) => signText(deps.coll.signs[k].text)).join(' · ');
        feedback.hidden = false;
        feedback.replaceChildren(
          h('p', { class: 'info-fact' },
            `${exact ? '✔ ' + t('correct') : '✖ ' + t('wrong')} ${round.variants?.join(' / ') ?? round.part} → ${listText}`),
          nextBtn,
        );
        nextBtn.focus();
      },
    });
    const strip = renderRadicalFamilyStrip(deps.coll, (id) => openRadicalQuestsDialog(id));
    deps.setCleanup(() => { widget.cleanup(); strip?.cleanup(); });
    deps.stageHost.replaceChildren(
      ...(strip ? [strip.el] : []),
      h('div', { class: 'today-top', style: { width: '100%' } },
        h('h2', { class: 'prompt', style: { margin: '0' } }, t('qSpotComponent')),
        h('span', { class: 'lesson-step-count num' }, `${idx + 1} / ${rounds.length}`)),
      widget.el,
      feedback,
    );
  };
  show();
}
