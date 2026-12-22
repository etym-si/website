import { h, s } from '../dom';
import { t, tx, signText } from '../i18n';
import { loadCollection, loadSign } from '../content';
import { progress, todayKey } from '../progress';
import { studyAudio } from '../study-audio';
import { pictures } from '../treasures';
import { symbol } from './tracks';
import { sticker, openHunt } from './treasure-hunt';
import { openRadicalQuestsDialog } from './radical-quests';
import landscape from '../art/valley-flight.webp';
import portrait from '../art/sky-flight.webp';
import painting from '../art/mountains.webp';
import tiger from '../art/tiger.webp';
import book from '../art/story.webp';
import ink from '../art/ink.webp';
import panda from '../art/panda.webp';
import chest from '../art/treasure.webp';

export function adventureHero(kid: boolean, actions: HTMLElement[]) {
  const spoken = h('span', { class: 'word-caption', role: 'status' });
  const scene = h('picture', { class: 'hero-mascot' },
    kid ? h('source', { media: '(max-width: 680px)', srcset: portrait }) : null,
    h('img', { class: 'mascot scene', src: kid ? landscape : painting, width: kid ? 1750 : 1344,
      height: kid ? 680 : 756, fetchpriority: 'high', alt: '' }));
  const title = kid ? h('h1', {}, h('span', {}, t('questHanzi')), ' ', h('span', {}, t('questWorld')))
    : h('h1', {}, t('cultureTitle'), ' ', h('em', {}, t('cultureLine')));
  const el = h('section', { class: 'hero' }, scene,
    h('div', { class: 'hero-left' },
      kid ? null : h('div', { class: 'seal-line', lang: 'zh' }, '字 · 源'),
      title, h('p', { class: 'hero-sub' }, t(kid ? 'questTagline' : 'cultureTagline')),
      h('div', { class: 'hero-cta-row' }, ...actions)));
  let stop: (() => void) | undefined;
  let alive = true;
  if (kid) {
    el.append(s('svg', { class: 'shore', 'aria-hidden': 'true', viewBox: '0 0 1440 60', preserveAspectRatio: 'none' },
      s('path', { d: 'M0 30Q135 5 333 32T729 29T1142 30Q1324 53 1440 18V60H0Z', fill: 'var(--bg)' })));
    const words = h('div', { class: 'sky-words' }, spoken);
    el.append(words);
    void loadCollection('film-36').then(coll => {
      if (!alive) return;
      const audio = studyAudio(k => loadSign(coll.signs[k]));
      stop = audio.stop;
      for (const ch of pictures.slice(0, 3)) {
        const word = coll.signs[`han/${ch}`];
        const label = `${signText(word.text)} · ${word.reading} · ${tx(word.meaning)}`;
        const tile = h('button', { type: 'button', class: 'sky-word', lang: 'zh',
          'aria-label': `${t('sayWord')}: ${label}`, 'aria-pressed': 'false',
          onclick: () => {
            for (const btn of words.querySelectorAll('button')) btn.setAttribute('aria-pressed', String(btn === tile));
            spoken.textContent = label;
            void audio.say(word.key).catch(() => {});
          } }, ch);
        words.append(tile);
      }
    }).catch(() => words.remove());
  }
  return { el, cleanup: () => { alive = false; stop?.(); } };
}

export function gameShelf() {
  const count = h('span', { class: 'album-count num' });
  const album = h('button', { type: 'button', class: 'album-btn', onclick: () => openHunt(true) },
    sticker(13), t('myAlbum'), count);
  const games = [
    { label: t('dailyTreasure'), art: chest, open: () => openHunt() },
    { label: t('modeTones'), art: tiger, href: '#/review/film-36?mode=tones' },
    { label: t('radicalFamiliesTitle'), art: panda, open: () => openRadicalQuestsDialog() },
    { label: t('storyTitle'), art: book, href: '#/story' },
    { label: t('inkPractice'), art: ink, href: '#/review/film-36?mode=writing' },
  ];
  const tiles = games.map(game => {
    const tile = game.href ? h('a', { href: game.href }) : h('button', { type: 'button', onclick: game.open });
    tile.className = 'play-tile';
    tile.append(h('img', { src: game.art, width: 612, height: 408, alt: '' }),
      h('span', { class: 'tile-label' }, game.label, symbol('play')));
    return tile;
  });
  const stamp = h('span', { class: 'chest-done', 'aria-label': t('stickerDone') }, '✓');
  tiles[0].append(stamp);
  const el = h('section', { class: 'arcade' },
    h('div', { class: 'shelf-head' }, h('h2', {}, symbol('game'), t('gameShelf')), album),
    h('div', { class: 'game-tiles' }, ...tiles));
  function refresh() {
    const a = progress().album;
    count.textContent = `${a?.earned.length ?? 0}/${pictures.length}`;
    stamp.hidden = a?.lastHunt !== todayKey();
  }
  refresh();
  return { el, refresh };
}
