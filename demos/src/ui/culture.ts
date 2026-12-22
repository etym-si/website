import { h } from '../dom';
import { loadCollection, loadSign, stageMeta } from '../content';
import { signText, t, tx, type StrKey } from '../i18n';
import { dayIndex } from '../quests';
import { todayKey } from '../progress';
import { staticGlyph } from '../glyphs';
import { studyAudio } from '../study-audio';
import { theaterHref } from './etymology';
import { loadingStudy, studyError } from './study';
import { symbol } from './tracks';

const notes: Record<string, StrKey> = {
  日: 'noteSun', 山: 'noteMountain', 水: 'noteWater', 木: 'noteWood', 鸟: 'noteBird', 火: 'noteFire',
  竹: 'noteBamboo', 鱼: 'noteFish', 马: 'noteHorse', 象: 'noteElephant', 云: 'noteCloud', 伞: 'noteUmbrella',
};

export function cultureNote(id: string) {
  const key = notes[id];
  return key ? h('details', { class: 'culture-note' }, h('summary', {}, t('cultureWindow')), h('p', {}, t(key))) : null;
}

/** Pair genuine early glyphs with the course's origin note and modern pronunciation. */
export function cultureJournal() {
  const body = h('div', { class: 'journal-body', 'aria-live': 'polite' }, loadingStudy());
  const more = h('button', { type: 'button', class: 'journal-next', disabled: true }, t('cultureMore'), symbol('arrow'));
  const el = h('section', { class: 'journal' }, h('div', { class: 'shelf-head' },
    h('h2', {}, t('cultureDaily')), more), body);
  let stop: (() => void) | undefined;
  let alive = true;
  void loadCollection('film-36').then(coll => {
    const keys = Object.keys(notes).map(ch => 'han/' + ch).filter(k => coll.signs[k]?.ancientCount);
    let index = (dayIndex(todayKey()) ?? 0) % keys.length;
    const audio = studyAudio(k => loadSign(coll.signs[k]));
    stop = audio.stop;
    const show = async () => {
      more.disabled = true;
      audio.stop();
      const b = await loadSign(coll.signs[keys[index]]);
      if (!alive) return;
      const stages = [...new Set(b.forms.map(f => f.stage))].slice(0, 3);
      const strip = h('div', { class: 'history-strip' }, ...stages.map(stage => {
        const form = b.forms.find(f => f.stage === stage)!;
        const meta = stageMeta(b.system, stage);
        return h('figure', {}, staticGlyph({ kind: 'paths', form }, 70, 'currentColor'),
          h('figcaption', {}, meta ? tx(meta.name) : stage));
      }));
      const name = h('button', { class: 'journal-word', type: 'button', onclick: () => void audio.say(b.key).catch(() => {}) },
        h('span', { lang: 'zh' }, signText(b.text)), h('strong', {}, b.reading, ' · ', tx(b.meaning)), symbol('sound'));
      body.replaceChildren(strip, h('div', {}, name, h('p', {}, t(notes[b.id])),
        h('a', { href: theaterHref(b.key) }, t('cultureBrowse'), ' →')));
      more.disabled = false;
    };
    more.onclick = () => {
      index = (index + 1) % keys.length;
      void show().catch(() => body.replaceChildren(studyError()));
    };
    return show();
  }).catch(() => { if (alive) body.replaceChildren(studyError()); });
  return { el, cleanup: () => { alive = false; stop?.(); } };
}
