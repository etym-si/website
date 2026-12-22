// Interactive Radical / Component Detective widget: spotlights one semantic/phonetic building block
// and asks the learner to tap all characters on the board containing it, then reveals each character formula.
import { chime } from '../audio';
import { gradeComponentSelection, type ComponentRound } from '../components-game';
import { h } from '../dom';
import { signText, t, tx } from '../i18n';
import type { CollectionBundle } from '../../shared/bundle-types.ts';
import { speakerButton } from './common';

export interface ComponentSpotterOpts {
  coll: CollectionBundle;
  round: ComponentRound;
  onSpeak?: (signKey: string) => void;
  onComplete: (exact: boolean, targetKeys: string[]) => void;
}

export function renderComponentSpotter(opts: ComponentSpotterOpts): { el: HTMLElement; cleanup: () => void } {
  const { coll, round } = opts;
  const selected = new Set<string>();
  const targetSet = new Set(round.targets);
  let locked = false;

  const countPill = h('span', { class: 'lesson-step-count num', role: 'status' });
  const checkBtn = h('button', {
    type: 'button',
    class: 'btn btn-primary',
    disabled: true,
    onclick: () => submit(),
  }, t('checkAnswer'));

  const btns = new Map<string, HTMLButtonElement>();
  const grid = h('div', {
    class: 'component-grid',
    'data-targets': round.targets.join(','),
  });

  const updateMeta = () => {
    countPill.textContent = `${selected.size} / ${round.targets.length} ${t('selectedCount')}`;
    checkBtn.disabled = locked || selected.size === 0;
  };

  const toggle = (key: string) => {
    if (locked) return;
    chime('tap');
    if (selected.has(key)) selected.delete(key);
    else selected.add(key);
    const btn = btns.get(key);
    if (btn) {
      btn.classList.toggle('sel', selected.has(key));
      btn.setAttribute('aria-pressed', String(selected.has(key)));
    }
    updateMeta();
  };

  const submit = () => {
    if (locked || selected.size === 0) return;
    locked = true;
    const grade = gradeComponentSelection([...selected], round.targets);
    checkBtn.disabled = true;

    for (const key of round.options) {
      const btn = btns.get(key);
      const sum = coll.signs[key];
      if (!btn || !sum) continue;
      btn.disabled = true;
      const isTarget = targetSet.has(key);
      const wasPicked = selected.has(key);
      btn.classList.remove('sel');
      if (isTarget && wasPicked) btn.classList.add('right');
      else if (isTarget && !wasPicked) btn.classList.add('missed');
      else if (!isTarget && wasPicked) btn.classList.add('wrong');

      if (sum.parts?.length) {
        btn.appendChild(h('span', { class: 'comp-formula', lang: 'zh' }, sum.parts.join(' + ')));
      }
    }
    opts.onComplete(grade.exact, round.targets);
  };

  round.options.forEach((key, idx) => {
    const sum = coll.signs[key];
    if (!sum) return;
    const disp = signText(sum.text);
    const b = h('button', {
      type: 'button',
      class: 'choice comp-tile',
      'data-key': String(idx + 1),
      'data-sign': key,
      'aria-pressed': 'false',
      onclick: () => toggle(key),
    },
      h('span', { class: 'choice-char', lang: 'zh' }, disp),
      h('span', { class: 'comp-sub' }, `${sum.reading} · ${tx(sum.meaning)}`),
    );
    btns.set(key, b);
    grid.appendChild(b);
  });

  const onKey = (e: KeyboardEvent) => {
    const openDlg = document.querySelector('dialog[open]');
    if (locked || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || (openDlg && !openDlg.contains(grid))) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (/^[1-6]$/.test(e.key)) {
      const key = round.options[Number(e.key) - 1];
      if (key) { e.preventDefault(); toggle(key); }
    } else if (e.key === 'Enter' && selected.size > 0) {
      if (e.target instanceof Element && e.target.closest('button,a,summary')) return;
      e.preventDefault();
      submit();
    }
  };
  window.addEventListener('keydown', onKey);

  const partSpeak = round.partKey && opts.onSpeak
    ? speakerButton(() => opts.onSpeak!(round.partKey!))
    : null;

  const headerCard = h('div', { class: 'prompt-card comp-banner' },
    h('span', { class: 'comp-kicker' }, t('buildingBlock')),
    h('div', { class: 'comp-hero-row' },
      h('span', { class: 'comp-hero-glyph', lang: 'zh' }, round.variants?.join(' / ') ?? round.part),
      partSpeak),
    round.partReading || round.partMeaning
      ? h('div', { class: 'prompt-sub' },
        [round.partReading, round.partMeaning ? tx(round.partMeaning) : ''].filter(Boolean).join(' · '))
      : null,
  );

  const el = h('div', { class: 'comp-spotter' },
    headerCard,
    grid,
    h('div', { class: 'phrase-actions' }, countPill, checkBtn),
  );

  updateMeta();
  return { el, cleanup: () => window.removeEventListener('keydown', onKey) };
}
