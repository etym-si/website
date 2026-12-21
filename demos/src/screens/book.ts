// My Characters (#/book): searchable, filterable mastery lexicon with ancient ink stamps,
// meanings, mastery tiers, and one-tap jump into Spaced Review or Character Explorer.
import { h } from '../dom';
import { signText, t, tx } from '../i18n';
import { header, mobileTabBar, setPageTitle, siteFooter } from '../ui/common';
import { defaultCollectionId, loadCollection, loadSign, system } from '../content';
import { staticGlyph } from '../glyphs';
import { firstGlyph } from '../play-source';
import { cardOf, progress, resetProgress } from '../progress';
import { isDue, masterySummary, masteryTier } from '../srs';
import { matchesSignQuery } from '../pinyin';
import { theaterHref } from '../ui/etymology';
import { collectionTabs } from './path';

type BookFilter = 'all' | 'due' | 'learning' | 'mastered' | 'unstarted';

export function renderBook(root: HTMLElement, collectionId: string): () => void {
  let alive = true;
  let query = '';
  let filter: BookFilter = 'all';

  setPageTitle(t('bookTitle'));
  const main = h('main', { id: 'main-content', class: 'book', tabindex: '-1' },
    h('h1', { class: 'page-title' }, `📒 ${t('bookTitle')}`));
  root.replaceChildren(header({ showStats: true, active: 'book' }), main, siteFooter(), mobileTabBar('book'));

  const loaders = new Map<Element, () => void>();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      loaders.get(e.target)?.();
      loaders.delete(e.target);
    }
  }, { rootMargin: '200px' });

  void loadCollection(collectionId).catch(() => loadCollection(defaultCollectionId())).then((coll) => {
    if (!alive) return;
    setPageTitle(`${t('bookTitle')} · ${tx(coll.title)}`);
    const sys = system(coll.system);
    const p = progress();
    const got = new Set(p.stickers);
    const keys = coll.units.flatMap((u) => u.signs).filter((k) => !!coll.signs[k]);
    const stats = masterySummary(p.cards, keys);

    let armed = false;
    const reset = h('button', {
      type: 'button',
      class: 'btn btn-ghost small',
      onclick: () => {
        if (!armed) { armed = true; reset.textContent = t('resetConfirm'); return; }
        resetProgress();
        location.hash = `#/learn/${coll.id}`;
      },
    }, t('resetProgress'));

    const searchInput = h('input', {
      type: 'search',
      class: 'search-input',
      placeholder: t('searchPlaceholder'),
      'aria-label': t('searchPlaceholder'),
      autocomplete: 'off',
    });

    const filterDefs: { id: BookFilter; label: string }[] = [
      { id: 'all', label: `${t('filterAll')} (${keys.length})` },
      { id: 'due', label: `${t('filterDue')} (${stats.due})` },
      { id: 'learning', label: `${t('tierLearning')} (${stats.learning + stats.familiar})` },
      { id: 'mastered', label: `${t('tierMastered')} (${stats.mastered})` },
      { id: 'unstarted', label: `${t('filterNotStarted')} (${keys.length - stats.learned})` },
    ];
    const filterBtns = filterDefs.map((f) =>
      h('button', {
        type: 'button',
        class: `filter-pill num ${f.id === filter ? 'on' : ''}`,
        'aria-pressed': String(f.id === filter),
        onclick: () => {
          filter = f.id;
          filterBtns.forEach((b, idx) => {
            const on = filterDefs[idx].id === f.id;
            b.classList.toggle('on', on);
            b.setAttribute('aria-pressed', String(on));
          });
          renderGrids();
        },
      }, f.label),
    );

    const gridsHost = h('div', { class: 'book-grids' });

    const matches = (key: string): boolean => {
      const sum = coll.signs[key];
      if (!sum) return false;
      if (query && !matchesSignQuery(sum, query)) return false;
      const c = cardOf(key);
      if (filter === 'due') return isDue(c);
      if (filter === 'learning') return !!c && masteryTier(c) !== 'mastered';
      if (filter === 'mastered') return masteryTier(c) === 'mastered';
      if (filter === 'unstarted') return !c && !got.has(key);
      return true;
    };

    const tierLabel = (key: string): { cls: string; text: string } => {
      const c = cardOf(key);
      if (c && isDue(c)) return { cls: 'tier-due', text: t('tierDue') };
      const tier = masteryTier(c);
      if (tier === 'mastered') return { cls: 'tier-mastered', text: t('tierMastered') };
      if (tier === 'familiar') return { cls: 'tier-familiar', text: t('tierFamiliar') };
      if (tier === 'learning') return { cls: 'tier-learning', text: t('tierLearning') };
      return { cls: 'tier-new', text: t('tierNew') };
    };

    const renderGrids = () => {
      loaders.clear();
      const sections: HTMLElement[] = [];
      for (const u of coll.units) {
        const unitKeys = u.signs.filter((k) => matches(k));
        if (unitKeys.length === 0) continue;
        const cells = unitKeys.map((key) => {
          const sum = coll.signs[key];
          const have = got.has(key) || !!cardOf(key);
          const badge = tierLabel(key);
          const art = h('span', { class: 'sticker-art' });
          loaders.set(art, () => {
            void loadSign(sum).then((b) => {
              const g = firstGlyph(b, sys);
              if (g && alive) art.appendChild(staticGlyph(g, 46, have ? '#b82921' : '#8a7f73'));
            }).catch(() => {});
          });
          io.observe(art);
          return h('a', {
            class: `sticker ${have ? 'got' : 'missing'}`,
            href: theaterHref(sum.key),
            style: { '--u': u.color },
            'aria-label': `${signText(sum.text)} ${sum.reading} ${tx(sum.meaning)}`,
          },
            art,
            h('span', { class: 'sticker-char', lang: 'zh' }, signText(sum.text)),
            h('span', { class: 'sticker-pinyin' }, sum.reading),
            h('span', { class: 'sticker-meaning' }, tx(sum.meaning)),
            have ? h('span', { class: `tier-pill ${badge.cls}` }, badge.text) : null);
        });
        sections.push(h('section', { class: 'book-unit' },
          h('h2', {}, `${t('unit')} ${u.n} · ${tx(u.title)}`),
          h('div', { class: 'sticker-grid' }, ...cells)));
      }
      gridsHost.replaceChildren(
        ...(sections.length ? sections : [h('p', { class: 'credits' }, t('noSearchResults'))]),
      );
    };

    searchInput.addEventListener('input', () => {
      query = searchInput.value;
      renderGrids();
    });

    const tabs = collectionTabs(coll.id, (id) => `#/book/${id}`);
    const collected = keys.filter((k) => got.has(k)).length;
    const toolbar = h('section', { class: 'book-toolbar' },
      h('div', { class: 'book-summary-row' },
        h('p', { class: 'book-count num' },
          `${collected} / ${keys.length} ${t('collected')} · ${stats.mastered} ${t('masteredCount')} · ${stats.due} ${t('dueCount')}`,
          collected === 0 ? ` · ${t('bookEmpty')}` : ''),
        h('a', { href: `#/review/${coll.id}`, class: 'btn btn-primary small' },
          stats.due > 0 ? `🧠 ${t('reviewNow')} (${stats.due})` : `🧠 ${t('navReview')}`)),
      searchInput,
      h('div', { class: 'picker-filters', role: 'group', 'aria-label': t('bookTitle') }, ...filterBtns));

    main.append(
      ...(tabs ? [tabs] : []),
      toolbar,
      gridsHost,
      h('div', { class: 'book-foot' }, reset),
    );
    renderGrids();
  });

  return () => {
    alive = false;
    io.disconnect();
  };
}
