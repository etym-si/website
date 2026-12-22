// Interactive character-tile Phrase Builder widget: tap scrambled character tiles in order
// to construct a real Chinese phrase from its English meaning and spoken audio.
import { chime, localMandarin, speakPhrase } from '../audio';
import { h } from '../dom';
import { t, textScript } from '../i18n';
import { checkPhraseAnswer, type PhrasePuzzle, type PhraseTile } from '../phrase-builder';
import { speakerButton } from './common';

export interface PhraseBuilderOpts {
  puzzle: PhrasePuzzle;
  initialShowPinyin?: boolean;
  onComplete: (correct: boolean, attempt: string) => void;
}

export function renderPhraseBuilder(opts: PhraseBuilderOpts): { el: HTMLElement; cleanup: () => void } {
  const { puzzle } = opts;
  const fullText = puzzle.expected.join('');
  let placed: PhraseTile[] = [];
  let locked = false;
  let showPinyin = opts.initialShowPinyin ?? false;

  const tray = h('div', { class: 'phrase-tray', role: 'group', 'aria-label': t('qBuildPhrase') });
  const bank = h('div', { class: 'phrase-bank', role: 'group', 'aria-label': t('pickChar') });
  const status = h('p', { class: 'study-note num', role: 'status' });

  const pinyinCheck = h('input', { type: 'checkbox' });
  pinyinCheck.checked = showPinyin;
  pinyinCheck.addEventListener('change', () => {
    showPinyin = pinyinCheck.checked;
    draw();
  });

  const clearBtn = h('button', {
    type: 'button',
    class: 'btn btn-ghost small',
    onclick: () => {
      if (locked || placed.length === 0) return;
      chime('tap');
      placed = [];
      draw();
    },
  }, `⟲ ${t('clearTiles')}`);

  const checkBtn = h('button', {
    type: 'button',
    class: 'btn btn-primary',
    disabled: true,
    onclick: () => submit(),
  }, t('checkAnswer'));

  const submit = () => {
    if (locked || placed.length !== puzzle.expected.length) return;
    locked = true;
    const ok = checkPhraseAnswer(placed, puzzle.expected);
    const attempt = placed.map((tile) => tile.char).join('');
    showPinyin = true;
    pinyinCheck.checked = true;
    pinyinCheck.disabled = true;
    clearBtn.disabled = true;
    checkBtn.disabled = true;
    draw(ok ? 'right' : 'wrong');
    if (localMandarin()) speakPhrase(fullText);
    opts.onComplete(ok, attempt);
  };

  const placeTile = (tile: PhraseTile) => {
    if (locked) return;
    if (placed.length >= puzzle.expected.length) return;
    if (placed.some((p) => p.id === tile.id)) return;
    chime('tap');
    placed.push(tile);
    draw();
  };

  const removeAt = (idx: number) => {
    if (locked) return;
    chime('tap');
    placed.splice(idx, 1);
    draw();
  };

  const draw = (graded?: 'right' | 'wrong') => {
    const usedIds = new Set(placed.map((p) => p.id));
    tray.replaceChildren(...puzzle.expected.map((expChar, i) => {
      const tile = placed[i];
      if (!tile) {
        return h('div', { class: 'phrase-slot empty', 'aria-hidden': 'true' },
          h('span', { class: 'slot-n num' }, String(i + 1)));
      }
      const slotState = graded ? (tile.char === expChar ? 'right' : 'wrong') : 'filled';
      return h('button', {
        type: 'button',
        class: `phrase-tile placed ${slotState}${tile.isTarget ? ' is-target' : ''}`,
        disabled: locked,
        'aria-label': `${tile.char} ${tile.pinyin}`,
        onclick: () => removeAt(i),
      },
        showPinyin ? h('small', { class: 'tile-pinyin', lang: 'zh-Latn' }, tile.pinyin) : null,
        h('span', { class: 'tile-char', lang: `zh-${textScript()}` }, tile.char));
    }));

    bank.replaceChildren(...puzzle.tiles.map((tile, idx) => {
      const used = usedIds.has(tile.id);
      return h('button', {
        type: 'button',
        class: `phrase-tile bank-tile${used ? ' used' : ''}`,
        'data-tile-key': String(idx + 1),
        disabled: locked || used,
        'aria-label': `${tile.char}${showPinyin ? ` ${tile.pinyin}` : ''}`,
        onclick: () => placeTile(tile),
      },
        showPinyin ? h('small', { class: 'tile-pinyin', lang: 'zh-Latn' }, tile.pinyin) : null,
        h('span', { class: 'tile-char', lang: `zh-${textScript()}` }, tile.char));
    }));

    status.textContent = `${placed.length} / ${puzzle.expected.length}`;
    clearBtn.disabled = locked || placed.length === 0;
    checkBtn.disabled = locked || placed.length !== puzzle.expected.length;
  };

  const onKey = (e: KeyboardEvent) => {
    if (locked || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || document.querySelector('dialog[open]')) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === 'Backspace' && placed.length > 0) {
      e.preventDefault();
      removeAt(placed.length - 1);
    } else if (e.key === 'Enter' && placed.length === puzzle.expected.length) {
      if (e.target instanceof Element && e.target.closest('button,a,summary')) return;
      e.preventDefault();
      submit();
    } else if (/^[1-9]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      const tile = puzzle.tiles[idx];
      if (tile && !placed.some((p) => p.id === tile.id)) {
        e.preventDefault();
        placeTile(tile);
      }
    }
  };
  window.addEventListener('keydown', onKey);

  const hearBtn = localMandarin()
    ? speakerButton(() => speakPhrase(fullText), false, t('listenPhrase'))
    : null;

  const el = h('div', { class: 'phrase-builder', 'data-expected': fullText },
    h('div', { class: 'prompt-card phrase-prompt' },
      h('div', { class: 'prompt-big-text', lang: 'en' }, puzzle.en),
      h('div', { class: 'listen-row' },
        hearBtn,
        h('label', { class: 'phrase-pinyin-toggle' }, pinyinCheck, t('showPronunciation')))),
    tray,
    h('p', { class: 'study-note' }, t('tapTileHint')),
    bank,
    h('div', { class: 'phrase-actions' }, status, clearBtn, checkBtn),
  );

  draw();
  return { el, cleanup: () => window.removeEventListener('keydown', onKey) };
}
