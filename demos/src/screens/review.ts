// Spaced Review Studio (#/review): active-recall Practice Hub with reading and pinyin production,
// Flashcards (SM-2 self-grading), Recall Quiz (meaning/pinyin/listening), Match Game, Writing Drill (blind recall),
// and Weak Spots clinic. Works for any learned characters plus a zero-friction starter deck for brand-new learners.
import { h } from '../dom';
import { signText, t, tx } from '../i18n';
import { kidDefaults } from '../kid-week';
import { finishDay, stopLink, weekMeter } from '../ui/kid-week';
import { settings } from '../settings';
import { button, confetti, header, mascot, mobileTabBar, setPageTitle, siteFooter, speakerButton } from '../ui/common';
import { CATALOG, defaultCollectionId, loadCollection, loadSign, system } from '../content';
import { chime, hasPronunciations } from '../audio';
import { studyAudio } from '../study-audio';
import { buildPinyinOptions } from '../pinyin';
import { cardOf, onProgressChange, progress, recordPractice, recordQuestMilestone, todayReviewedCount } from '../progress';
import { isDue, isWeak, masterySummary, previewIntervalLabel, sortReviewQueue, type ReviewQuality } from '../srs';
import { buildCharLookup, componentBreakdown, originBadge, theaterHref } from '../ui/etymology';
import { createWritingPad, type WritingPadHandle } from '../ui/writing-pad';
import { staticGlyph } from '../glyphs';
import { firstGlyph } from '../play-source';
import { exampleLine, toneNote, transcript, dateLabel, loadingStudy, studyError } from '../ui/study';
import { chooseByNumber, pinyinForm } from '../ui/recall';
import { distinctChoices } from '../lesson-plan';
import { reviewModes, type ReviewMode } from '../route';
import { runComponentSession, runPhraseSession, runToneSession, type ReviewGameDeps } from './review-games';
import type { CollectionBundle } from '../../shared/bundle-types.ts';

type FlashPrompt = 'char' | 'meaning' | 'audio';

const shuffle = <T>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/** Resolve the best collection to review: honor explicit URL slugs, otherwise pick whichever course has due/learned cards. */
async function resolveReviewCollection(requestedId: string): Promise<CollectionBundle> {
  const hashPath = location.hash.replace(/^#\/?/, '').split('?', 1)[0];
  const segs = hashPath.split('/').filter(Boolean);
  const explicitSlug = segs.length >= 2 && !reviewModes.includes(segs[1] as ReviewMode);
  if (explicitSlug || CATALOG.collections.length <= 1) {
    return loadCollection(requestedId).catch(() => loadCollection(defaultCollectionId()));
  }
  const p = progress();
  const loaded = (await Promise.all(CATALOG.collections.map((c) => loadCollection(c.id).catch(() => null))))
    .filter((c): c is CollectionBundle => !!c);
  if (loaded.length === 0) return loadCollection(defaultCollectionId());
  let best = loaded.find((c) => c.id === requestedId) ?? loaded[0];
  let bestDue = -1;
  let bestLearned = -1;
  for (const coll of loaded) {
    const keys = coll.units.flatMap((u) => u.signs).filter((k) => !!coll.signs[k]);
    const sum = masterySummary(p.cards, keys);
    if (sum.due > bestDue || (sum.due === bestDue && sum.learned > bestLearned)) {
      bestDue = sum.due;
      bestLearned = sum.learned;
      best = coll;
    }
  }
  return best;
}

export function renderReview(root: HTMLElement, collectionId: string, initialMode: ReviewMode): () => void {
  let alive = true;
  let revision = 0;
  let audio: ReturnType<typeof studyAudio> | undefined;
  const loading = loadingStudy();
  let mode: ReviewMode = initialMode;
  let flashPrompt: FlashPrompt = 'char';
  let writePad: WritingPadHandle | null = null;
  let keyCleanup: (() => void) | null = null;
  let unsubProgress: (() => void) | null = null;

  setPageTitle(t('reviewHeading'));
  const headRow = h('div', { class: 'review-head-row' },
    h('div', {},
      h('h1', { class: 'page-title', style: { margin: '0' } }, `🧠 ${t('reviewHeading')}`),
      h('p', { class: 'review-sub' }, t('reviewSubtitle'))));
  const main = h('main', { id: 'main-content', class: 'review-page', tabindex: '-1' }, headRow, loading);
  root.replaceChildren(header({ showStats: true, active: 'review' }), main, siteFooter(), mobileTabBar('review'));

  const clearInteractive = () => {
    revision++;
    audio?.stop();
    writePad?.destroy();
    writePad = null;
    keyCleanup?.();
    keyCleanup = null;
  };

  void resolveReviewCollection(collectionId).then(async (coll) => {
    if (!alive) return;
    const kid = settings().learnerMode === 'kid';
    const sys = system(coll.system);
    const lookup = buildCharLookup(coll);
    const allKeys = coll.units.flatMap((u) => u.signs).filter((k) => !!coll.signs[k]);
    audio = studyAudio((key) => loadSign(coll.signs[key]));
    const { say } = audio;

    if (CATALOG.collections.length > 1) {
      headRow.appendChild(
        h('div', { class: 'tabs', role: 'tablist', style: { marginBottom: '0' } }, ...CATALOG.collections.map((c) =>
          h('a', {
            href: `#/review/${c.id}?mode=${mode}`,
            role: 'tab',
            class: `tab ${c.id === coll.id ? 'on' : ''}`,
            'aria-selected': String(c.id === coll.id),
          }, tx(c.title)))),
      );
    }

    const kpiHost = h('div', { class: 'review-kpis' });
    const goalHost = h('div', { class: 'today-card compact' });
    const modeHost = h('div', { class: 'review-modes', role: 'tablist' });
    const stageHost = h('section', { class: 'review-stage', 'aria-live': 'polite' });

    loading.remove();
    main.append(kpiHost, goalHost, modeHost, stageHost);

    const renderHeaderStats = () => {
      const p = progress();
      const sum = masterySummary(p.cards, allKeys);
      kpiHost.replaceChildren(
        h('div', { class: 'review-kpi due' },
          h('span', { class: 'review-kpi-num num' }, String(sum.due)),
          h('span', { class: 'review-kpi-label' }, t('dueCount'))),
        h('div', { class: 'review-kpi' },
          h('span', { class: 'review-kpi-num num' }, String(sum.weak)),
          h('span', { class: 'review-kpi-label' }, t('weakCount'))),
        h('div', { class: 'review-kpi' },
          h('span', { class: 'review-kpi-num num' }, `${sum.learned}/${sum.total}`),
          h('span', { class: 'review-kpi-label' }, t('learnedCount'))),
        h('div', { class: 'review-kpi mastered' },
          h('span', { class: 'review-kpi-num num' }, String(sum.mastered)),
          h('span', { class: 'review-kpi-label' }, t('masteredCount'))),
      );
      if (kid) { goalHost.replaceChildren(weekMeter()); return; }
      const goal = settings().dailyGoal;
      const doneToday = todayReviewedCount();
      const pct = Math.min(100, Math.round((doneToday / Math.max(1, goal)) * 100));
      goalHost.replaceChildren(
        h('div', { class: 'today-top' },
          h('span', { class: 'today-title' }, `🎯 ${t('dailyGoal')}`),
          h('strong', { class: 'num' }, `${doneToday} / ${goal}`)),
        h('div', { class: 'goal-bar' }, h('div', { class: 'goal-fill', style: { width: `${pct}%` } })),
      );
    };

    const modeDefs: { id: ReviewMode; icon: string; label: string }[] = [
      { id: 'flashcards', icon: '🃏', label: t('modeFlashcards') },
      { id: 'quiz', icon: '⚡', label: t('modeQuiz') },
      ...(coll.system === 'han' ? [
        { id: 'tones' as const, icon: '🎵', label: t('modeTones') },
        { id: 'phrases' as const, icon: '🧩', label: t('modePhrases') },
        { id: 'components' as const, icon: '🔍', label: t('modeComponents') },
        { id: 'reading' as const, icon: '文', label: t('practiceReading') },
        { id: 'pinyin' as const, icon: 'ā', label: t('practiceTones') },
      ] : []),
      { id: 'match', icon: '🎮', label: t('modeMatch') },
      { id: 'writing', icon: '✍️', label: t('modeWriting') },
      { id: 'weak', icon: '🎯', label: t('modeWeak') },
    ];

    const renderModeTabs = () => {
      modeHost.replaceChildren(...modeDefs.map((m) =>
        h('button', {
          type: 'button',
          role: 'tab',
          class: `tab ${mode === m.id ? 'on' : ''}`,
          'aria-selected': String(mode === m.id),
          onclick: () => {
            chime('tap');
            mode = m.id;
            history.replaceState(null, '', `#/review/${coll.id}?mode=${mode}`);
            renderModeTabs();
            startSession(false);
          },
        }, `${m.icon} ${m.label}`),
      ));
    };

    const pickQueue = (forceAll: boolean): string[] => {
      const p = progress();
      const learned = allKeys.filter((k) => !!p.cards[k]);
      const allowPractice = forceAll || mode !== 'flashcards';
      if (mode === 'weak') {
        const weak = learned.filter((k) => isWeak(p.cards[k]));
        if (weak.length) return sortReviewQueue(p.cards, weak).slice(0, 12);
        return forceAll ? sortReviewQueue(p.cards, learned).slice(0, 10) : [];
      }
      if (learned.length === 0) return allowPractice ? allKeys.slice(0, mode === 'match' ? 8 : 6) : [];
      const due = learned.filter((k) => isDue(p.cards[k]));
      if (due.length >= (mode === 'match' ? 4 : 1)) return sortReviewQueue(p.cards, due).slice(0, 15);
      if (mode === 'match' && learned.length < 4) {
        const fill = allKeys.filter((k) => !learned.includes(k)).slice(0, 4 - learned.length);
        return [...learned, ...fill];
      }
      return allowPractice ? sortReviewQueue(p.cards, learned).slice(0, 12) : [];
    };

    const showEmptyState = () => {
      clearInteractive();
      const p = progress();
      const hasAny = allKeys.some((k) => !!p.cards[k]);
      const due = Math.min(...allKeys.flatMap((k) => p.cards[k] ? [p.cards[k].dueAt] : []));
      stageHost.replaceChildren(
        h('div', { class: 'review-empty' },
          mascot(115, hasAny ? 'cheer' : 'idle'),
          h('h2', {}, hasAny ? t('allCaughtUp') : t('reviewEmpty')),
          hasAny && due > Date.now() ? h('p', { class: 'study-note' }, t('reviewAt'), ': ', dateLabel(due)) : null,
          h('div', { class: 'hero-cta-row' },
            hasAny
              ? button(`▶ ${t('practiceAnyway')}`, () => startSession(true), 'primary')
              : button(`✨ ${t('reviewStarter')}`, () => startSession(true), 'primary'),
            h('a', { href: `#/learn/${coll.id}`, class: 'btn btn-secondary' }, `🧭 ${t('navLearn')}`))),
      );
    };

    const showSessionComplete = (count: number) => {
      clearInteractive();
      if (!kid || count > 0) recordQuestMilestone({ lesson: 1 });
      chime('complete');
      stageHost.replaceChildren(
        h('div', { class: 'results' },
          mascot(130, 'cheer'),
          h('h2', {}, t('reviewDone')),
          kid && count > 0 ? finishDay() : null,
          h('div', { class: 'award-row' },
            h('div', { class: 'award xp num' }, `✔ ${count}`),
            h('div', { class: 'award streak num' }, `🔥 ${progress().streak} ${t('streak')}`)),
          h('div', { class: 'hero-cta-row' },
            kid ? stopLink() : button(`⟲ ${t('practiceAnyway')}`, () => startSession(true), 'primary'),
            h('a', { href: `#/learn/${coll.id}`, class: 'btn btn-secondary' }, `🧭 ${t('navLearn')}`))),
      );
      confetti(root);
    };

    async function runFlashcards(queue: string[]) {
      let idx = 0;
      let reviewed = 0;

      const showCard = async () => {
        clearInteractive();
        if (idx >= queue.length) { showSessionComplete(reviewed); return; }
        const key = queue[idx];
        const sum = coll.signs[key];
        const ticket = revision;
        const bundle = await loadSign(sum).catch(() => null);
        if (!alive || ticket !== revision) return;
        if (!bundle) { stageHost.replaceChildren(studyError()); return; }
        const disp = signText(bundle.text);
        const cardState = cardOf(key);
        let revealed = false;

        const promptBar = h('div', { class: 'seg', role: 'group', 'aria-label': t('modeFlashcards') },
          ...(['char', 'meaning', 'audio'] as FlashPrompt[]).map((pm) => {
            const lbl = pm === 'char' ? t('promptChar') : pm === 'meaning' ? t('promptMeaning') : t('promptAudio');
            return h('button', {
              type: 'button',
              class: `chip ${flashPrompt === pm ? 'on' : ''}`,
              'aria-pressed': String(flashPrompt === pm),
              onclick: () => {
                chime('tap');
                flashPrompt = pm;
                void showCard();
              },
            }, lbl);
          }),
        );

        const front = h('div', { class: 'flashcard-front' });
        if (flashPrompt === 'char') {
          front.append(
            h('div', { class: 'flashcard-char', lang: 'zh' }, disp),
            speakerButton(() => void say(key)));
        } else if (flashPrompt === 'meaning') {
          front.append(h('div', { class: 'prompt-big-text' }, tx(bundle.meaning)));
        } else {
          front.append(
            h('div', { class: 'listen-row' },
              speakerButton(() => void say(key), true),
              h('button', { type: 'button', class: 'btn btn-secondary small', onclick: () => void say(key, true) }, `🐢 ${t('listenSlow')}`)),
          );
          front.append(transcript(bundle.reading));
          setTimeout(() => { if (alive && ticket === revision && !revealed) void say(key); }, 250);
        }

        const back = h('div', { class: 'flashcard-back', hidden: true });
        const lang = settings().lang;
        const ratings: { q: ReviewQuality; cls: string; label: string; k: string }[] = [
          { q: 'again', cls: 'rate-again', label: t('rateAgain'), k: '1' },
          { q: 'hard', cls: 'rate-hard', label: t('rateHard'), k: '2' },
          { q: 'good', cls: 'rate-good', label: t('rateGood'), k: '3' },
          { q: 'easy', cls: 'rate-easy', label: t('rateEasy'), k: '4' },
        ];
        const rateRow = h('div', { class: 'rate-row' }, ...ratings.map((r) =>
          h('button', {
            type: 'button',
            class: `rate-btn ${r.cls}`,
            'data-rate': r.k,
            onclick: () => {
              chime(r.q === 'again' ? 'wrong' : 'correct');
              recordPractice(key, r.q);
              reviewed++;
              if (r.q === 'again') queue.push(key);
              idx++;
              void showCard();
            },
          },
            h('span', {}, r.label),
            h('span', { class: 'rate-int num' }, previewIntervalLabel(cardState, r.q, lang))),
        ));

        const g = bundle.forms.length > 0 ? firstGlyph(bundle, sys) : undefined;
        const breakdown = componentBreakdown(bundle.origin, disp, lookup, true);
        back.append(
          h('div', { class: 'info-head' },
            h('span', { class: 'meet-char', lang: 'zh' }, disp),
            h('span', { class: 'info-pinyin' }, bundle.reading),
            h('span', { class: 'info-meaning' }, tx(bundle.meaning)),
            speakerButton(() => void say(key)),
            originBadge(bundle.origin?.type)),
          ...(g ? [h('div', { class: 'evo-glyph-box' }, staticGlyph(g, 56))] : []),
          ...(breakdown ? [breakdown] : []),
          ...(bundle.example ? [exampleLine(bundle)!] : []),
          h('p', { class: 'info-fact' }, tx(bundle.fact)),
          rateRow,
          h('a', { href: theaterHref(key), class: 'btn btn-ghost small' }, `🎭 ${t('lookCloser')}`),
        );

        const revealBtn = button(t('tapToReveal'), () => doReveal(), 'primary');
        const doReveal = () => {
          if (revealed) return;
          revealed = true;
          revealBtn.hidden = true;
          back.hidden = false;
          void say(key);
        };

        const onKey = (e: KeyboardEvent) => {
          if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
          if (e.target instanceof Element && e.target.closest('button,summary,a') && [' ', 'Enter'].includes(e.key)) return;
          if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
            e.preventDefault();
            doReveal();
          } else if (revealed && e.key >= '1' && e.key <= '4') {
            (rateRow.querySelector(`[data-rate="${e.key}"]`) as HTMLButtonElement | null)?.click();
          } else if (e.key === 'r' || e.key === 'R') {
            void say(key);
          }
        };
        window.addEventListener('keydown', onKey);
        keyCleanup = () => window.removeEventListener('keydown', onKey);

        stageHost.replaceChildren(
          h('div', { class: 'today-top', style: { width: '100%' } },
            promptBar,
            h('span', { class: 'lesson-step-count num' }, `${idx + 1} / ${queue.length}`)),
          front,
          revealBtn,
          back,
        );
      };
      await showCard();
    }

    async function runQuiz(queue: string[]) {
      let idx = 0;
      let answered = 0;
      const canListen = settings().sound && hasPronunciations(coll.audio);

      const showQuestion = async () => {
        clearInteractive();
        if (idx >= queue.length) { showSessionComplete(answered); return; }
        const key = queue[idx];
        const sum = coll.signs[key];
        const ticket = revision;
        const bundle = await loadSign(sum).catch(() => null);
        if (!alive || ticket !== revision) return;
        if (!bundle) { stageHost.replaceChildren(studyError()); return; }
        const disp = signText(bundle.text);
        const distractors = distinctChoices(key, shuffle(allKeys), (k) => {
          const s = coll.signs[k];
          return [signText(s.text), tx(s.meaning).trim().toLowerCase(), s.reading];
        }).slice(1);
        const qTypes = ['meaningToChar', 'charToMeaning', 'charToPinyin', ...(canListen ? ['listen'] : [])] as const;
        const qType = mode === 'reading' && bundle.example ? 'reading' : mode === 'pinyin' && bundle.example ? 'charToPinyin' : qTypes[idx % qTypes.length];

        const feedbackBox = h('div', { class: 'review-feedback', hidden: true });
        const nextBtn = button(t('continue'), () => { idx++; void showQuestion(); }, 'primary');

        const finish = (ok: boolean) => {
          if (!feedbackBox.hidden || ticket !== revision) return;
          recordPractice(key, ok ? 'good' : 'again');
          if (ok) answered++;
          if (!ok) queue.push(key);
          chime(ok ? 'correct' : 'wrong');
          void say(key);
          feedbackBox.hidden = false;
          feedbackBox.replaceChildren(
            h('p', { class: 'info-fact' }, `${ok ? '✔ ' + t('correct') : '✖ ' + t('wrong')} ${disp} (${bundle.reading}) — ${tx(bundle.meaning)}. ${tx(bundle.fact)}`),
            ...(bundle.example ? [exampleLine(bundle)!] : []),
            ...(qType === 'charToPinyin' ? [h('p', { class: 'tone-note' }, toneNote(bundle.reading))] : []),
            nextBtn,
          );
          nextBtn.focus();
        };

        let promptNode: HTMLElement;
        let choicesNode: HTMLElement;

        if (qType === 'meaningToChar' || qType === 'listen' || qType === 'reading') {
          const opts = shuffle([key, ...distractors]);
          const btns: HTMLButtonElement[] = [];
          choicesNode = h('div', { class: 'choices', 'data-answer': disp });
          opts.forEach((c, i) => {
            const b = h('button', {
              type: 'button',
              class: 'choice',
              'data-key': String(i + 1),
              lang: 'zh',
              onclick: () => {
                btns.forEach((x) => { x.disabled = true; });
                b.classList.add(c === key ? 'right' : 'wrong');
                btns[opts.indexOf(key)].classList.add('right');
                finish(c === key);
              },
            }, h('span', { class: 'choice-char' }, signText(coll.signs[c].text)));
            btns.push(b);
            choicesNode.appendChild(b);
          });
          if (qType === 'listen') {
            promptNode = h('div', { class: 'listen-row' },
              speakerButton(() => void say(key), true),
              h('button', { type: 'button', class: 'btn btn-secondary small', onclick: () => void say(key, true) }, `🐢 ${t('listenSlow')}`));
            promptNode.append(transcript(bundle.reading));
            setTimeout(() => { if (alive && ticket === revision && feedbackBox.hidden) void say(key); }, 250);
          } else if (qType === 'reading') {
            promptNode = exampleLine(bundle, true)!;
          } else {
            promptNode = h('div', { class: 'prompt-card' }, h('div', { class: 'prompt-big-text' }, tx(bundle.meaning)));
          }
        } else if (qType === 'charToMeaning') {
          const opts = shuffle([key, ...distractors]);
          const btns: HTMLButtonElement[] = [];
          choicesNode = h('div', { class: 'choices text-choices', 'data-answer': tx(bundle.meaning) });
          opts.forEach((c, i) => {
            const b = h('button', {
              type: 'button',
              class: 'choice',
              'data-key': String(i + 1),
              onclick: () => {
                btns.forEach((x) => { x.disabled = true; });
                b.classList.add(c === key ? 'right' : 'wrong');
                btns[opts.indexOf(key)].classList.add('right');
                finish(c === key);
              },
            }, h('span', { class: 'choice-text' }, tx(coll.signs[c].meaning)));
            btns.push(b);
            choicesNode.appendChild(b);
          });
          promptNode = h('div', { class: 'prompt-card' },
            h('div', { class: 'prompt-big-char', lang: 'zh' }, disp),
            speakerButton(() => void say(key)));
        } else {
          const opts = shuffle(buildPinyinOptions(bundle.reading, distractors.map((k) => coll.signs[k].reading), 4));
          const btns: HTMLButtonElement[] = [];
          choicesNode = h('div', { class: 'choices text-choices', 'data-answer': bundle.reading });
          opts.forEach((r, i) => {
            const b = h('button', {
              type: 'button',
              class: 'choice',
              'data-key': String(i + 1),
              onclick: () => {
                btns.forEach((x) => { x.disabled = true; });
                b.classList.add(r === bundle.reading ? 'right' : 'wrong');
                btns[opts.indexOf(bundle.reading)].classList.add('right');
                finish(r === bundle.reading);
              },
            }, h('span', { class: 'choice-pinyin' }, r));
            btns.push(b);
            choicesNode.appendChild(b);
          });
          promptNode = h('div', { class: 'prompt-card' },
            h('div', { class: 'prompt-big-char', lang: 'zh' }, disp),
            h('div', { class: 'prompt-sub' }, tx(bundle.meaning)));
        }

        if (qType === 'charToPinyin' && bundle.example) choicesNode = pinyinForm(bundle.reading, choicesNode, finish);
        const heading = qType === 'reading' ? t('readingQuestion') :
          qType === 'meaningToChar' ? t('qMeaningToChar')
          : qType === 'charToMeaning' ? t('qCharToMeaning')
          : qType === 'charToPinyin' ? t('qCharToPinyin')
          : t('qListen');

        const onKey = (e: KeyboardEvent) => {
          if (e.target instanceof HTMLInputElement) return;
          if (e.key === 'Enter' && !feedbackBox.hidden && e.target === document.body) { nextBtn.click(); return; }
          chooseByNumber(choicesNode, e);
        };
        window.addEventListener('keydown', onKey);
        keyCleanup = () => window.removeEventListener('keydown', onKey);

        stageHost.replaceChildren(
          h('div', { class: 'today-top', style: { width: '100%' } },
            h('h2', { class: 'prompt', style: { margin: '0' } }, heading),
            h('span', { class: 'lesson-step-count num' }, `${idx + 1} / ${queue.length}`)),
          promptNode,
          choicesNode,
          feedbackBox,
        );
      };
      await showQuestion();
    }

    async function runWriting(queue: string[]) {
      let idx = 0;
      let doneCount = 0;

      const showNext = async () => {
        clearInteractive();
        if (idx >= queue.length) { showSessionComplete(doneCount); return; }
        const key = queue[idx];
        const sum = coll.signs[key];
        const ticket = revision;
        const bundle = await loadSign(sum).catch(() => null);
        if (!alive || ticket !== revision) return;
        if (!bundle) { stageHost.replaceChildren(studyError()); return; }
        const disp = signText(bundle.text);
        const strokes = bundle.strokes[disp] ?? Object.values(bundle.strokes)[0];
        if (!strokes) { idx++; void showNext(); return; }

        const nextBtn = button(`${t('continue')} →`, () => { idx++; void showNext(); }, 'primary');
        nextBtn.hidden = true;

        writePad = createWritingPad({
          char: disp,
          strokes,
          size: 270,
          allowRecallToggle: true,
          initialRecall: false,
          allowSkip: true,
          onComplete: (mistakes) => {
            recordPractice(key, mistakes === 0 ? 'good' : 'again', { traced: true });
            doneCount++;
            void say(key);
            nextBtn.hidden = false;
            nextBtn.focus();
          },
          onSkip: () => { idx++; void showNext(); },
        });

        stageHost.replaceChildren(
          h('div', { class: 'today-top', style: { width: '100%' } },
            h('span', { class: 'prompt-sub' }, `${bundle.reading} · ${tx(bundle.meaning)}`),
            speakerButton(() => void say(key)),
            h('span', { class: 'lesson-step-count num' }, `${idx + 1} / ${queue.length}`)),
          writePad.el,
          nextBtn,
        );
      };
      await showNext();
    }

    function runMatchGame(queue: string[]) {
      clearInteractive();
      const rounds: string[][] = [];
      const remaining = [...queue];
      while (remaining.length >= 2) {
        const round: string[] = [];
        const usedMeanings = new Set<string>();
        for (let i = 0; i < remaining.length && round.length < 4; ) {
          const k = remaining[i];
          const m = tx(coll.signs[k]?.meaning ?? {}).trim().toLowerCase();
          if (m && !usedMeanings.has(m)) {
            usedMeanings.add(m);
            round.push(k);
            remaining.splice(i, 1);
          } else {
            i++;
          }
        }
        if (round.length >= 2) rounds.push(round);
        else break;
      }
      if (rounds.length === 0) { showEmptyState(); return; }

      let roundIdx = 0;
      let totalMatched = 0;
      let combo = 0;

      const showRound = () => {
        clearInteractive();
        if (roundIdx >= rounds.length) { showSessionComplete(totalMatched); return; }
        const ticket = revision;
        const keys = rounds[roundIdx];
        const missedInRound = new Set<string>();
        let selL: HTMLButtonElement | null = null;
        let selR: HTMLButtonElement | null = null;
        let matched = 0;

        const comboPill = h('span', { class: 'combo-pill num', hidden: combo < 2 }, `🔥 ${combo}×`);
        const countLabel = h('span', { class: 'lesson-step-count num' }, `0 / ${keys.length} ${t('matchPairsLeft')}`);
        const left = h('div', { class: 'match-col' });
        const right = h('div', { class: 'match-col' });

        const tryPair = () => {
          if (!selL || !selR) return;
          const a = selL;
          const b = selR;
          selL = selR = null;
          if (a.dataset.c === b.dataset.c) {
            const key = a.dataset.c!;
            [a, b].forEach((x) => { x.classList.remove('sel'); x.classList.add('right'); x.disabled = true; });
            chime('pop');
            combo++;
            if (combo >= 2) { comboPill.hidden = false; comboPill.textContent = `🔥 ${combo}×`; }
            recordPractice(key, missedInRound.has(key) ? 'again' : 'good', { xp: 3, combo });
            totalMatched++;
            matched++;
            countLabel.textContent = `${matched} / ${keys.length} ${t('matchPairsLeft')}`;
            const spoken = say(key);
            if (matched === keys.length) {
              void spoken.then(() => {
                setTimeout(() => {
                  if (!alive || ticket !== revision) return;
                  roundIdx++;
                  showRound();
                }, 280);
              });
            }
          } else {
            const keyL = a.dataset.c ?? '';
            if (keyL) missedInRound.add(keyL);
            combo = 0;
            comboPill.hidden = true;
            chime('wrong');
            [a, b].forEach((x) => {
              x.classList.remove('sel');
              x.classList.add('shake');
              setTimeout(() => x.classList.remove('shake'), 420);
            });
          }
        };

        const pick = (btn: HTMLButtonElement, side: 'L' | 'R') => {
          chime('tap');
          if (side === 'L') { selL?.classList.remove('sel'); selL = btn; }
          else { selR?.classList.remove('sel'); selR = btn; }
          btn.classList.add('sel');
          tryPair();
        };

        for (const k of shuffle(keys)) {
          const sum = coll.signs[k];
          const b = h('button', {
            type: 'button',
            class: 'match-card modern',
            'data-c': k,
            lang: 'zh',
            'aria-label': `${signText(sum.text)} ${sum.reading}`,
          },
            h('span', {}, signText(sum.text)),
            h('span', { class: 'match-pinyin' }, sum.reading));
          b.addEventListener('click', () => pick(b, 'L'));
          left.appendChild(b);
        }
        for (const k of shuffle(keys)) {
          const sum = coll.signs[k];
          const b = h('button', {
            type: 'button',
            class: 'match-card meaning',
            'data-c': k,
          }, tx(sum.meaning));
          b.addEventListener('click', () => pick(b, 'R'));
          right.appendChild(b);
        }

        stageHost.replaceChildren(
          h('div', { class: 'today-top', style: { width: '100%' } },
            h('h2', { class: 'prompt', style: { margin: '0' } }, `🎮 ${t('matchPrompt')}`),
            h('div', { class: 'listen-row' }, comboPill, countLabel)),
          h('div', { class: 'match' }, left, right),
        );
      };
      showRound();
    }

    const gameDeps: ReviewGameDeps = {
      coll,
      allKeys,
      stageHost,
      isAlive: () => alive,
      nextTicket: () => { clearInteractive(); return revision; },
      isCurrent: (ticket) => ticket === revision,
      setCleanup: (fn) => { keyCleanup = fn; },
      say,
      showSessionComplete,
    };

    const startSession = (forceAll: boolean) => {
      const q = pickQueue(forceAll);
      // Keep the initial set short; wrong answers still return for a retry.
      if (kid && (mode === 'tones' || mode === 'reading' || mode === 'quiz')) q.splice(kidDefaults.reviewSize);
      if (q.length === 0) { showEmptyState(); return; }
      if (mode === 'flashcards') void runFlashcards(q);
      else if (mode === 'match') runMatchGame(q);
      else if (mode === 'writing') void runWriting(q);
      else if (mode === 'tones') void runToneSession(q, gameDeps);
      else if (mode === 'phrases') void runPhraseSession(q, gameDeps);
      else if (mode === 'components') runComponentSession(q, gameDeps);
      else void runQuiz(q);
    };

    renderHeaderStats();
    renderModeTabs();
    startSession(false);
    unsubProgress = onProgressChange(() => { if (alive) renderHeaderStats(); });
  }).catch(() => { if (alive) loading.replaceWith(studyError()); });

  return () => {
    alive = false;
    unsubProgress?.();
    clearInteractive();
  };
}
