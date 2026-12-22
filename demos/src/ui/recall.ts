import { toneGuide } from './study';
import { h } from '../dom';
import { t } from '../i18n';
import { matchesReading } from '../pinyin';

/** Give recall a chance before recognition. Both paths submit to the same grader. */
export function pinyinForm(reading: string, choices: HTMLElement, answer: (correct: boolean, attempt: string) => void): HTMLElement {
  const input = h('input', {
    id: 'reading-answer', type: 'text', required: true, autocomplete: 'off', autocapitalize: 'none',
    spellcheck: 'false', maxlength: '24', 'aria-describedby': 'reading-help', lang: 'zh-Latn',
  });
  const check = h('button', { type: 'submit', class: 'btn btn-primary' }, t('checkAnswer'));
  const help = h('details', {}, h('summary', {}, t('needChoices')), choices);
  const form = h('form', { class: 'recall-form' },
    h('label', { for: input.id }, t('practiceTones')),
    h('div', { class: 'recall-input' }, input, check),
    h('p', { class: 'study-note', id: 'reading-help' }, t('typeHint')), help, toneGuide());
  const lock = () => { input.disabled = check.disabled = true; };
  choices.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('.choice')) lock();
  }, true);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (input.disabled || !input.value.trim()) return;
    lock();
    help.hidden = true;
    answer(matchesReading(input.value, reading), input.value.trim());
  });
  return form;
}

/** Use only visible options, not those behind a closed hint or another dialog. */
export function chooseByNumber(host: HTMLElement, e: KeyboardEvent): void {
  if (!/^[1-4]$/.test(e.key) || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || e.repeat) return;
  const dialog = document.querySelector('dialog[open]');
  if (dialog && !dialog.contains(host)) return;
  const choice = host.querySelector<HTMLButtonElement>(`.choice[data-key="${e.key}"]:not([disabled])`);
  if (choice?.getClientRects().length) choice.click();
}
