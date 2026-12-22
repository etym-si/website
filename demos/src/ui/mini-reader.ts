// Unit Mini-Reader modal ("Read Together"): bridges isolated character learning into immediate
// reading of the unit's passage with tap-to-hear character spotlights, toggleable pinyin ruby,
// synchronized narrated read-aloud (Slow / Normal), and Parent/Teacher guided step-through mode
// (including "Child reads first" silent spotlight + sound check).
import { cancelSpeech, chime, localMandarin, prepareSection, setSpeechSpeed, speakLine, speakPhrase, type Section } from '../audio';
import { h } from '../dom';
import { signText, t, textScript, tx } from '../i18n';
import type { CollectionBundle, SignSummary, UnitB } from '../../shared/bundle-types.ts';
import { parsePinyinTone } from '../pinyin';
import { completeSharedReading } from '../progress';
import {
  adjacentSentenceHanIndex,
  parsePassageTokens,
  passageSentences,
  readAloudPlaybackRate,
  readAloudStepDelay,
  type PassageToken,
  type ReadAloudPace,
} from '../read-aloud';
import { buildCharLookup, theaterHref } from './etymology';
import { attachLightDismiss } from './pack-inspector';
import { toneContourSvg } from './tone-contour';

let activeReader: HTMLDialogElement | null = null;

/** Lightweight roving-tabindex fallback for role="toolbar" when native focusgroup is unavailable. */
function installToolbarFocusFallback(bar: HTMLElement): void {
  if ('focusGroup' in HTMLElement.prototype) return;
  const items = () => [...bar.querySelectorAll<HTMLButtonElement>('button')].filter((b) => !b.hidden);
  const init = items();
  init.forEach((b, i) => { b.tabIndex = i === 0 ? 0 : -1; });
  bar.addEventListener('focusin', (e) => {
    const list = items();
    if (e.target instanceof HTMLButtonElement && list.includes(e.target)) {
      list.forEach((b) => { b.tabIndex = b === e.target ? 0 : -1; });
    }
  });
  bar.addEventListener('keydown', (e) => {
    const list = items();
    const cur = document.activeElement instanceof HTMLButtonElement ? list.indexOf(document.activeElement) : -1;
    if (cur === -1 || list.length === 0) return;
    const rtl = getComputedStyle(bar).direction === 'rtl';
    let next = -1;
    if (e.key === 'ArrowRight') next = (cur + (rtl ? -1 : 1) + list.length) % list.length;
    else if (e.key === 'ArrowLeft') next = (cur + (rtl ? 1 : -1) + list.length) % list.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    if (next !== -1) {
      e.preventDefault();
      list.forEach((b, i) => { b.tabIndex = i === next ? 0 : -1; });
      list[next].focus();
    }
  });
}

export function openUnitMiniReader(coll: CollectionBundle, unit: UnitB): void {
  const passage = unit.passage;
  if (!passage) return;

  activeReader?.close();
  activeReader?.remove();

  const script = textScript();
  const text = passage[script];
  const tokens = parsePassageTokens(text, passage.pinyin);
  const hanTokens = tokens.filter((tk): tk is PassageToken => tk.kind === 'han');
  const sentences = passageSentences(tokens);
  const lookup = buildCharLookup(coll);
  const unitSet = new Set(unit.signs);
  let secPromise: Promise<Section | null> | null = null;

  let showPinyin = true;
  let showEnglish = false;
  let pace: ReadAloudPace = 'normal';
  let childFirst = false;
  let playing = false;
  let activeHanIdx = -1;
  let runTicket = 0;
  let pendingTimer = 0;
  let readingAwarded = false;

  const charBtns = new Map<number, HTMLButtonElement>();
  const passageHost = h('div', { class: 'reader-passage', id: 'unit-reader-passage', lang: `zh-${script}` });
  const statusRegion = h('p', { class: 'reader-status num', role: 'status', 'aria-live': 'polite' });
  const spotlight = h('div', { class: 'reader-spotlight', 'aria-live': 'polite' },
    h('p', { class: 'study-note' }, t('unitReaderHint')));
  const translation = h('p', { class: 'reader-en', lang: 'en', hidden: true }, passage.en);

  const clearPendingTimer = () => {
    if (pendingTimer) {
      window.clearTimeout(pendingTimer);
      pendingTimer = 0;
    }
  };

  const stopAutoPlay = () => {
    runTicket++;
    clearPendingTimer();
    if (playing) {
      playing = false;
      cancelSpeech();
      setSpeechSpeed(1);
    }
    syncToolbar();
  };

  const waitCancelable = (ms: number, ticket: number): Promise<boolean> =>
    new Promise((resolve) => {
      clearPendingTimer();
      pendingTimer = window.setTimeout(() => {
        pendingTimer = 0;
        resolve(ticket === runTicket);
      }, ms);
    });

  const speakToken = async (tok: PassageToken, rate: number): Promise<void> => {
    const sum = lookup.get(tok.text);
    setSpeechSpeed(rate);
    if (sum) {
      secPromise ??= prepareSection(coll.audio);
      const sec = await secPromise;
      await speakLine(sec, sum.clip, signText(sum.text), 'zh');
      return;
    }
    if (localMandarin()) {
      await speakLine(null, undefined, tok.text, 'zh');
      return;
    }
    await new Promise<void>((r) => { window.setTimeout(r, Math.round(360 / Math.max(0.5, rate))); });
  };

  const renderSpotlight = (tok: PassageToken, sum?: SignSummary, quiet = false) => {
    const checkSoundBtn = quiet
      ? h('button', {
        type: 'button',
        class: 'btn btn-primary small reader-check-sound-btn',
        onclick: () => {
          chime('tap');
          void speakToken(tok, readAloudPlaybackRate(pace));
        },
      }, `🔊 ${t('readAloudCheckSound')}`)
      : null;

    if (sum) {
      const { tone } = parsePinyinTone(sum.reading);
      spotlight.replaceChildren(
        h('div', { class: 'reader-spot-main' },
          h('span', { class: 'reader-spot-char', lang: `zh-${script}` }, signText(sum.text)),
          toneContourSvg(tone, { width: 46, height: 28 }),
          h('div', { class: 'reader-spot-meta' },
            h('strong', { class: 'guide-pinyin', lang: 'zh-Latn' }, sum.reading),
            h('span', { class: 'guide-meaning' }, tx(sum.meaning)))),
        h('div', { class: 'reader-spot-actions' },
          checkSoundBtn,
          h('a', {
            href: theaterHref(sum.key),
            class: 'btn btn-ghost small',
            onclick: () => dialog.close(),
          }, `${t('lookCloser')} →`)),
      );
    } else {
      spotlight.replaceChildren(
        h('div', { class: 'reader-spot-main' },
          h('span', { class: 'reader-spot-char', lang: `zh-${script}` }, tok.text),
          tok.syllable ? h('strong', { class: 'guide-pinyin', lang: 'zh-Latn' }, tok.syllable) : null),
        ...(checkSoundBtn ? [checkSoundBtn] : []),
      );
    }
  };

  const setActiveCharacter = (idx: number, opts: { speak: boolean; scroll?: boolean }) => {
    if (idx < 0 || idx >= hanTokens.length) return;
    if (activeHanIdx >= 0) {
      const prevBtn = charBtns.get(activeHanIdx);
      prevBtn?.classList.remove('is-reading');
      prevBtn?.removeAttribute('aria-current');
    }
    activeHanIdx = idx;
    const tok = hanTokens[idx];
    const btn = charBtns.get(idx);
    if (btn) {
      btn.classList.add('is-reading');
      btn.setAttribute('aria-current', 'step');
      if (opts.scroll) btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    const sum = lookup.get(tok.text);
    const silentPrompt = pace === 'guided' && childFirst && !opts.speak;
    renderSpotlight(tok, sum, silentPrompt);
    const sentIdx = sentences.findIndex((s) => idx >= s.startHanIndex && idx <= s.endHanIndex);
    const sentNo = sentIdx >= 0 ? sentIdx + 1 : 1;
    statusRegion.textContent = `${idx + 1} / ${hanTokens.length} · ${t('readAloudSentence')} ${sentNo}/${Math.max(1, sentences.length)}${silentPrompt ? ` · ${t('readAloudChildCue')}` : ''}`;
    if (opts.speak) {
      void speakToken(tok, readAloudPlaybackRate(pace));
    }
    syncToolbar();
  };

  const startAutoPlay = async () => {
    if (hanTokens.length === 0) return;
    if (pace === 'guided') pace = 'normal';
    const ticket = ++runTicket;
    playing = true;
    syncToolbar();
    const startIdx = activeHanIdx >= 0 && activeHanIdx < hanTokens.length - 1 ? activeHanIdx : 0;

    for (let i = startIdx; i < hanTokens.length; i++) {
      if (ticket !== runTicket || !playing) return;
      const tok = hanTokens[i];
      setActiveCharacter(i, { speak: false, scroll: true });
      await speakToken(tok, readAloudPlaybackRate(pace));
      if (ticket !== runTicket || !playing) return;
      if (i < hanTokens.length - 1) {
        const ok = await waitCancelable(readAloudStepDelay(pace, tok.trailingPunct), ticket);
        if (!ok || !playing) return;
      }
    }
    if (ticket !== runTicket) return;
    playing = false;
    setSpeechSpeed(1);
    chime('complete');
    statusRegion.textContent = t('readAloudFinished');
    syncToolbar();
  };

  const stepChar = (delta: -1 | 1) => {
    stopAutoPlay();
    chime('tap');
    const target = activeHanIdx === -1
      ? (delta > 0 ? 0 : hanTokens.length - 1)
      : Math.max(0, Math.min(hanTokens.length - 1, activeHanIdx + delta));
    setActiveCharacter(target, { speak: !(pace === 'guided' && childFirst), scroll: true });
  };

  const stepSentence = (delta: -1 | 1) => {
    stopAutoPlay();
    const nextIdx = adjacentSentenceHanIndex(sentences, Math.max(0, activeHanIdx), delta);
    if (nextIdx === null) return;
    chime('tap');
    setActiveCharacter(nextIdx, { speak: !(pace === 'guided' && childFirst), scroll: true });
  };

  const renderPassage = () => {
    charBtns.clear();
    const nodes = tokens.map((tok) => {
      if (tok.kind === 'punct') {
        return h('span', { class: 'reader-punct', 'aria-hidden': 'true' }, tok.text);
      }
      const sum = lookup.get(tok.text);
      const isUnit = !!(sum && unitSet.has(sum.key));
      const isReading = tok.hanIndex === activeHanIdx;
      const btn = h('button', {
        type: 'button',
        class: `reader-char-btn${isUnit ? ' is-unit' : ''}${isReading ? ' is-reading' : ''}`,
        'data-han-idx': String(tok.hanIndex),
        'aria-label': `${tok.text}${tok.syllable ? ` ${tok.syllable}` : ''}${sum ? ` ${tx(sum.meaning)}` : ''}`,
        ...(isReading ? { 'aria-current': 'step' } : {}),
        onclick: () => {
          stopAutoPlay();
          chime('tap');
          setActiveCharacter(tok.hanIndex, { speak: true });
        },
      },
        showPinyin && tok.syllable ? h('small', { class: 'reader-rt', lang: 'zh-Latn' }, tok.syllable) : null,
        h('span', { class: 'reader-glyph' }, tok.text));
      charBtns.set(tok.hanIndex, btn);
      return btn;
    });
    passageHost.replaceChildren(...nodes);
  };

  // ---- Accessible Read-Aloud Toolbar (role="toolbar" + focusgroup + fallback) ----
  const playBtn = h('button', {
    type: 'button',
    class: 'reader-tool-btn primary',
    'aria-pressed': 'false',
    onclick: () => {
      chime('tap');
      if (playing) stopAutoPlay();
      else void startAutoPlay();
    },
  }, `▶ ${t('readAloudPlay')}`);

  const paceBtns = (['slow', 'normal', 'guided'] as const).map((p) => {
    const label = p === 'slow' ? `🐢 ${t('readAloudSlow')}`
      : p === 'normal' ? `⚡ ${t('readAloudNormal')}`
      : `👩‍🏫 ${t('readAloudGuided')}`;
    return h('button', {
      type: 'button',
      class: 'reader-tool-btn',
      'data-pace': p,
      'aria-pressed': String(pace === p),
      onclick: () => {
        chime('tap');
        const wasPlaying = playing;
        if (p === 'guided') {
          stopAutoPlay();
          pace = 'guided';
          if (activeHanIdx === -1 && hanTokens.length > 0) {
            setActiveCharacter(0, { speak: !childFirst });
          } else {
            syncToolbar();
          }
          return;
        }
        pace = p;
        setSpeechSpeed(readAloudPlaybackRate(pace));
        syncToolbar();
        if (!wasPlaying && activeHanIdx === -1) statusRegion.textContent = label;
      },
    }, label);
  });

  const prevSentBtn = h('button', {
    type: 'button',
    class: 'reader-tool-btn icon',
    'aria-label': t('readAloudPrevSentence'),
    title: t('readAloudPrevSentence'),
    onclick: () => { if (prevSentBtn.getAttribute('aria-disabled') !== 'true') stepSentence(-1); },
  }, '⏮');

  const prevCharBtn = h('button', {
    type: 'button',
    class: 'reader-tool-btn icon',
    'aria-label': t('readAloudPrevChar'),
    title: t('readAloudPrevChar'),
    onclick: () => { if (prevCharBtn.getAttribute('aria-disabled') !== 'true') stepChar(-1); },
  }, '◀');

  const nextCharBtn = h('button', {
    type: 'button',
    class: 'reader-tool-btn icon',
    'aria-label': t('readAloudNextChar'),
    title: t('readAloudNextChar'),
    onclick: () => { if (nextCharBtn.getAttribute('aria-disabled') !== 'true') stepChar(1); },
  }, '▶');

  const nextSentBtn = h('button', {
    type: 'button',
    class: 'reader-tool-btn icon',
    'aria-label': t('readAloudNextSentence'),
    title: t('readAloudNextSentence'),
    onclick: () => { if (nextSentBtn.getAttribute('aria-disabled') !== 'true') stepSentence(1); },
  }, '⏭');

  const childFirstBtn = h('button', {
    type: 'button',
    class: 'reader-tool-btn',
    'aria-pressed': 'false',
    onclick: () => {
      chime('tap');
      childFirst = !childFirst;
      if (childFirst) {
        stopAutoPlay();
        pace = 'guided';
        if (activeHanIdx === -1 && hanTokens.length > 0) {
          setActiveCharacter(0, { speak: false });
        } else if (activeHanIdx >= 0) {
          renderSpotlight(hanTokens[activeHanIdx], lookup.get(hanTokens[activeHanIdx].text), true);
        }
      }
      syncToolbar();
    },
  }, `🗣️ ${t('readAloudChildFirst')}`);

  const fluentBtn = localMandarin()
    ? h('button', {
      type: 'button',
      class: 'reader-tool-btn',
      onclick: () => {
        stopAutoPlay();
        chime('tap');
        setSpeechSpeed(readAloudPlaybackRate(pace));
        speakPhrase(text);
      },
    }, `🔊 ${t('readAloudFullVoice')}`)
    : null;

  const toolbar = h('div', {
    class: 'reader-toolbar',
    role: 'toolbar',
    focusgroup: 'toolbar wrap',
    'aria-label': t('readAloudToolbar'),
    'aria-controls': 'unit-reader-passage',
  },
    h('div', { class: 'reader-tool-group', role: 'group', 'aria-label': t('readAloudPlay') },
      playBtn,
      fluentBtn),
    h('span', { class: 'reader-tool-sep', role: 'separator', 'aria-orientation': 'vertical' }),
    h('div', { class: 'reader-tool-group', role: 'group', 'aria-label': t('readAloudPaceGroup') },
      ...paceBtns),
    h('span', { class: 'reader-tool-sep', role: 'separator', 'aria-orientation': 'vertical' }),
    h('div', { class: 'reader-tool-group', role: 'group', 'aria-label': t('readAloudStepGroup') },
      prevSentBtn,
      prevCharBtn,
      nextCharBtn,
      nextSentBtn,
      childFirstBtn),
  );

  function syncToolbar(): void {
    playBtn.setAttribute('aria-pressed', String(playing));
    playBtn.textContent = playing ? `⏸ ${t('readAloudPause')}` : `▶ ${t('readAloudPlay')}`;
    for (const b of paceBtns) {
      b.setAttribute('aria-pressed', String(b.dataset.pace === pace));
    }
    childFirstBtn.setAttribute('aria-pressed', String(childFirst));
    const atStart = activeHanIdx <= 0;
    const atEnd = activeHanIdx >= hanTokens.length - 1;
    prevCharBtn.setAttribute('aria-disabled', String(atStart && activeHanIdx !== -1));
    nextCharBtn.setAttribute('aria-disabled', String(atEnd && hanTokens.length > 0));
    prevSentBtn.setAttribute('aria-disabled', String(adjacentSentenceHanIndex(sentences, Math.max(0, activeHanIdx), -1) === null));
    nextSentBtn.setAttribute('aria-disabled', String(adjacentSentenceHanIndex(sentences, Math.max(0, activeHanIdx), 1) === null));
  }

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

  const celebrateBtn = h('button', {
    type: 'button',
    class: 'btn btn-secondary small reader-finish-btn',
    onclick: () => {
      if (readingAwarded) return;
      readingAwarded = true;
      const res = completeSharedReading();
      chime('complete');
      celebrateBtn.disabled = true;
      celebrateBtn.textContent = `✔ ${t('readAloudCelebrated')} (+${res.xp} XP)`;
      statusRegion.textContent = `${t('readAloudCelebrated')} +${res.xp} XP`;
    },
  }, `🌟 ${t('readAloudFinishBtn')}`);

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
      toolbar,
      statusRegion,
      passageHost,
      translation,
      h('div', { class: 'reader-controls' },
        h('label', { class: 'reader-toggle' }, pinyinCheck, t('showPronunciation')),
        h('label', { class: 'reader-toggle' }, enCheck, t('showTranslation')),
        celebrateBtn),
      spotlight),
  );

  const onDialogKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target instanceof Element && e.target.closest('[role="toolbar"]')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); stepChar(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); stepChar(-1); }
    else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      if (pace === 'guided' && childFirst && activeHanIdx >= 0) {
        void speakToken(hanTokens[activeHanIdx], readAloudPlaybackRate(pace));
      } else if (playing) {
        stopAutoPlay();
      } else {
        void startAutoPlay();
      }
    }
  };
  dialog.addEventListener('keydown', onDialogKey);

  renderPassage();
  syncToolbar();
  installToolbarFocusFallback(toolbar);
  attachLightDismiss(dialog);
  dialog.addEventListener('close', () => {
    stopAutoPlay();
    setSpeechSpeed(1);
    dialog.removeEventListener('keydown', onDialogKey);
    dialog.remove();
    if (activeReader === dialog) activeReader = null;
  });
  activeReader = dialog;
  document.body.appendChild(dialog);
  dialog.showModal();
  chime('pop');
}
