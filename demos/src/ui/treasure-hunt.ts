import { chime } from '../audio';
import { loadCollection, loadSign } from '../content';
import { h } from '../dom';
import { signText, t, tx } from '../i18n';
import { finishHunt, progress, todayKey } from '../progress';
import { studyAudio } from '../study-audio';
import { pictures, treasureHunt } from '../treasures';
import { confetti } from './common';
import { attachLightDismiss } from './pack-inspector';
import { loadingStudy, studyError } from './study';
import { symbol } from './tracks';

function stickerPos(index: number): string {
  return `${(index % 4) * 100 / 3}% ${Math.floor(index / 4) * 100 / 3}%`;
}

export function sticker(index: number): HTMLElement {
  return h('span', { class: 'collectible', 'aria-hidden': 'true',
    style: { backgroundPosition: stickerPos(index) } });
}

export function openHunt(startInAlbum = false): void {
  const board = h('div', { class: 'hunt-board' }, loadingStudy());
  const heading = h('h2', { id: 'hunt-title' }, t(startInAlbum ? 'myAlbum' : 'dailyTreasure'));
  const badge = sticker(startInAlbum ? 13 : 12);
  const dialog = h('dialog', { class: 'hunt', 'aria-labelledby': heading.id },
    h('div', { class: 'hunt-head' }, badge, heading,
      h('button', { type: 'button', class: 'icon-close', 'aria-label': t('close'), onclick: () => dialog.close() }, '✕')), board);
  attachLightDismiss(dialog);
  const close = () => dialog.close();
  window.addEventListener('hashchange', close);
  dialog.addEventListener('close', () => { dialog.remove(); window.removeEventListener('hashchange', close); });
  document.body.append(dialog);
  dialog.showModal();
  chime('pop');

  void loadCollection('film-36').then(coll => {
    if (!dialog.open) return;
    const audio = studyAudio(key => loadSign(coll.signs[key]));
    dialog.addEventListener('close', audio.stop);
    const say = (ch: string) => void audio.say(`han/${ch}`).catch(() => {});
    const sign = (ch: string) => coll.signs[`han/${ch}`];
    const date = todayKey();
    const hunt = treasureHunt(date, progress().album);
    const action = (text: string, click: () => void) => h('button', {
      type: 'button', class: 'btn btn-primary', onclick: click,
    }, text, symbol('arrow'));

    function album(): void {
      const { earned = [], lastHunt } = progress().album ?? {};
      const done = lastHunt === todayKey();
      badge.style.backgroundPosition = stickerPos(13);
      heading.textContent = `${t('myAlbum')} · ${earned.length}/${pictures.length}`;
      const caption = h('p', { role: 'status' }, earned.length ? t('stickerListen') : t('stickerHint'));
      board.replaceChildren(h('div', { class: 'album' }, ...pictures.map((ch, i) => {
        if (!earned.includes(ch)) return h('span', { class: 'unfound', 'aria-hidden': 'true' }, '?');
        const word = sign(ch);
        const label = `${signText(word.text)} · ${word.reading} · ${tx(word.meaning)}`;
        return h('button', { type: 'button', 'aria-label': label, title: label, onclick: () => {
          say(ch); caption.textContent = label;
        } }, sticker(i), h('span', { lang: 'zh' }, signText(word.text)));
      })), caption, action(t(done ? 'replay' : 'dailyTreasure'), () => show(0)));
      board.querySelector('button')?.focus();
    }

    function reward(): void {
      const xp = finishHunt(date);
      const prize = sign(hunt.prize);
      const label = xp && !hunt.completed ? t('stickerEarned') : t('stickerDone');
      badge.style.backgroundPosition = stickerPos(12);
      heading.textContent = t('dailyTreasure');
      const next = action(t('myAlbum'), album);
      const earned = progress().album?.earned.includes(hunt.prize);
      board.replaceChildren(h('h3', { role: 'status' }, label),
        h('div', { class: 'is-new' }, sticker(earned && !hunt.completed ? pictures.indexOf(hunt.prize) : 13)),
        ...(earned && xp ? [h('strong', {}, `${signText(prize.text)} · ${prize.reading} · ${tx(prize.meaning)}   +${xp} XP`)] : []),
        h('p', {}, t('stickerLater')), next);
      chime('complete');
      confetti(dialog, 26);
      next.focus();
    }

    function show(index: number): void {
      audio.stop();
      const { target, choices } = hunt.rounds[index];
      const word = sign(target);
      const last = index === hunt.rounds.length - 1;
      badge.style.backgroundPosition = stickerPos(12);
      heading.textContent = `${t('dailyTreasure')} · ${index + 1}/${hunt.rounds.length}`;
      const feedback = h('div', { role: 'status', class: 'hunt-feedback' }, t('stickerHint'));
      const answers = h('div', { class: 'hunt-options' });
      const next = action(t(last ? 'stickerOpen' : 'stickerNext'), () => last ? reward() : show(index + 1));
      next.hidden = true;
      const listen = h('button', { class: 'hunt-word', type: 'button', onclick: () => say(target) },
        sticker(pictures.indexOf(target)), h('span', {}, symbol('sound'), `${word.reading} · ${tx(word.meaning)}`));
      for (const ch of choices) {
        const tile = h('button', { type: 'button', lang: 'zh', onclick: () => {
          if (ch !== target) {
            chime('wrong'); tile.disabled = true;
            feedback.textContent = `${signText(sign(ch).text)} · ${tx(sign(ch).meaning)}. ${t('stickerRetry')}`;
            answers.querySelector('button:enabled')?.scrollIntoView({ block: 'nearest' });
            answers.querySelector<HTMLButtonElement>('button:enabled')?.focus();
            return;
          }
          chime('correct'); say(target);
          tile.classList.add('right');
          for (const option of answers.querySelectorAll('button')) option.disabled = true;
          feedback.textContent = `${t('correct')} ${signText(word.text)} · ${word.reading} · ${tx(word.meaning)}`;
          next.hidden = false;
          next.focus();
        } }, signText(sign(ch).text));
        answers.append(tile);
      }
      board.replaceChildren(h('h3', {}, t('stickerFind')), listen, answers, feedback, next);
      listen.focus();
      say(target);
    }
    if (startInAlbum) album(); else show(0);
  }).catch(() => { if (dialog.open) board.replaceChildren(studyError()); });
}
