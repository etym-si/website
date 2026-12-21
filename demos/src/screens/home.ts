// Home screen: structured learner launchpad with clear next action, daily goal progress,
// instant search across all 502 characters, and an offscreen-pausing evolution teaser.
import { h } from '../dom';
import { signText, t, tx } from '../i18n';
import { header, mascot, mobileTabBar, setPageTitle, siteFooter } from '../ui/common';
import { Stage } from '../engine/stage';
import { Player } from '../engine/player';
import { CATALOG, defaultCollectionId, loadCollection, loadSign, system } from '../content';
import { signSource } from '../play-source';
import { dueTotalCount, progress, todayReviewedCount } from '../progress';
import { settings } from '../settings';
import { matchesSignQuery } from '../pinyin';
import { theaterHref } from '../ui/etymology';
import type { CollectionBundle, SignSummary, Step } from '../../shared/bundle-types.ts';

function card(href: string, icon: string, title: string, desc: string, cls: string): HTMLElement {
  return h('a', { href, class: `card ${cls}` },
    h('span', { class: 'card-icon', 'aria-hidden': 'true' }, icon),
    h('span', { class: 'card-title' }, title),
    h('span', { class: 'card-desc' }, desc));
}

export function renderHome(root: HTMLElement): () => void {
  setPageTitle();
  const stageBox = h('div', { class: 'teaser' });
  const teaserLink = h('a', { href: '#/theater', class: 'teaser-caption', hidden: true });
  stageBox.appendChild(teaserLink);

  const film36 = CATALOG.collections.find((c) => c.id === 'film-36');
  const first500 = CATALOG.collections.find((c) => c.id === 'first-500');
  const mainCollId = first500 ? first500.id : defaultCollectionId();
  const p = progress();
  const due = dueTotalCount();
  const goal = settings().dailyGoal;
  const todayDone = todayReviewedCount();
  const goalPct = Math.min(100, Math.round((todayDone / Math.max(1, goal)) * 100));
  const hasStarted = p.stickers.length > 0 || Object.keys(p.done).length > 0;

  const todayCard = hasStarted
    ? h('div', { class: 'today-card' },
      h('div', { class: 'today-top' },
        h('span', { class: 'today-title' }, `🎯 ${t('todayStudy')}`),
        h('div', { class: 'today-stats num' },
          h('span', {}, `${t('charactersLearned')}: `, h('strong', {}, String(p.stickers.length))),
          h('span', {}, `${t('dueForReview')}: `, h('strong', {}, String(due))),
          h('span', {}, `${t('dailyGoal')}: `, h('strong', {}, `${todayDone}/${goal}`)))),
      h('div', { class: 'goal-bar' }, h('div', { class: 'goal-fill', style: { width: `${goalPct}%` } })))
    : null;

  const primaryCta = due > 0
    ? h('a', { href: '#/review', class: 'btn btn-primary' }, `🧠 ${t('reviewNow')} (${due})`)
    : h('a', { href: `#/learn/${mainCollId}`, class: 'btn btn-primary' }, `▶ ${hasStarted ? t('continueLearning') : t('startLearning')}`);

  const secondaryCta = due > 0
    ? h('a', { href: `#/learn/${mainCollId}`, class: 'btn btn-secondary' }, `🧭 ${t('continueLearning')}`)
    : h('a', { href: `#/theater/${mainCollId}`, class: 'btn btn-secondary' }, `🔍 ${t('exploreAll')}`);

  // Quick search across all characters
  const searchInput = h('input', {
    type: 'search',
    id: 'home-char-search',
    class: 'search-input',
    placeholder: t('searchPlaceholder'),
    'aria-label': t('searchPlaceholder'),
    autocomplete: 'off',
  });
  const resultsHost = h('div', { class: 'search-results', 'aria-live': 'polite', hidden: true });
  const searchWrap = h('section', { class: 'home-search-wrap', 'aria-label': t('searchResults') },
    h('div', { class: 'search-input-row' },
      h('span', { 'aria-hidden': 'true' }, '🔎'),
      searchInput),
    resultsHost);

  const modeCards: HTMLElement[] = [
    ...(film36 ? [card(`#/learn/${film36.id}`, '🌟', t('starterTitle'), t('starterDesc'), 'c6')] : []),
    first500
      ? card(`#/learn/${first500.id}`, '🧭', tx(first500.title), t('first500Desc'), 'c3')
      : card('#/learn', '🧭', t('learnTitle'), t('learnDesc'), 'c3'),
    card('#/review', '🧠', t('reviewTitle'), t('reviewDesc'), 'c5'),
    card(`#/theater/${mainCollId}`, '🎭', t('theaterTitle'), t('theaterDesc'), 'c1'),
    card('#/story', '🎬', t('storyTitle'), t('storyDesc'), 'c2'),
    card(`#/book/${mainCollId}`, '📒', t('bookTitle'), t('bookDesc'), 'c4'),
  ];

  root.replaceChildren(
    header({ showStats: hasStarted, active: 'home' }),
    h('main', { id: 'main-content', class: 'home', tabindex: '-1' },
      h('section', { class: 'hero' },
        h('div', { class: 'hero-left' },
          h('h1', {}, t('tagline')),
          h('p', { class: 'hero-sub' }, t('heroSubtitle')),
          todayCard,
          h('div', { class: 'hero-cta-row' }, primaryCta, secondaryCta),
          h('div', { class: 'hero-mascot' }, mascot(96), h('p', { class: 'bubble' }, t('mascotHello')))),
        stageBox),
      searchWrap,
      h('nav', { class: 'cards', 'aria-label': 'Learning modes' }, ...modeCards)),
    siteFooter(),
    mobileTabBar('home'),
  );

  // Wire live search lazily (loads index on focus/input)
  let searchPool: SignSummary[] | null = null;
  const ensureSearchPool = async (): Promise<SignSummary[]> => {
    if (searchPool) return searchPool;
    const colls = await Promise.all(CATALOG.collections.map((c) => loadCollection(c.id).catch(() => null)));
    const byKey = new Map<string, SignSummary>();
    for (const coll of colls.filter((x): x is CollectionBundle => !!x)) {
      for (const u of coll.units) {
        for (const k of u.signs) {
          if (!byKey.has(k) && coll.signs[k]) byKey.set(k, coll.signs[k]);
        }
      }
    }
    searchPool = [...byKey.values()];
    return searchPool;
  };

  let lastHits: SignSummary[] = [];
  const updateSearch = async () => {
    const q = searchInput.value.trim();
    if (!q) {
      resultsHost.hidden = true;
      resultsHost.replaceChildren();
      lastHits = [];
      return;
    }
    const pool = await ensureSearchPool();
    if (!alive) return;
    const hits = pool.filter((s) => matchesSignQuery(s, q)).slice(0, 12);
    lastHits = hits;
    resultsHost.hidden = false;
    if (hits.length === 0) {
      resultsHost.replaceChildren(h('p', { class: 'credits' }, t('noSearchResults')));
      return;
    }
    resultsHost.replaceChildren(...hits.map((s) =>
      h('a', { href: theaterHref(s.key), class: 'search-hit' },
        h('span', { class: 'search-hit-char', lang: 'zh' }, signText(s.text)),
        h('span', { class: 'search-hit-meta' },
          h('span', { class: 'search-hit-pinyin' }, s.reading),
          h('span', { class: 'search-hit-meaning' }, tx(s.meaning)))),
    ));
  };

  searchInput.addEventListener('input', () => { void updateSearch(); });
  searchInput.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      if (lastHits[0]) location.hash = theaterHref(lastHits[0].key);
    }
  });

  // Teaser: silently loops featured evolutions and pauses automatically when off-screen or hidden (zero idle loops).
  const stage = new Stage(stageBox, { label: 'Character evolution preview' });
  stageBox.insertBefore(stage.svg, teaserLink);
  const player = new Player(stage);
  let alive = true;
  let visible = true;

  const syncPause = () => {
    const shouldRun = visible && document.visibilityState !== 'hidden';
    if (shouldRun) player.resume();
    else player.pause();
  };
  const io = new IntersectionObserver((entries) => {
    visible = entries.some((e) => e.isIntersecting);
    syncPause();
  }, { threshold: 0.05 });
  io.observe(stageBox);
  document.addEventListener('visibilitychange', syncPause);

  (async () => {
    const coll = await loadCollection(defaultCollectionId());
    const keys = (coll.featured.length ? coll.featured : coll.units[0]?.signs ?? []).filter((k) => coll.signs[k]);
    for (let i = 0; alive && keys.length; i = (i + 1) % keys.length) {
      const sum = coll.signs[keys[i]];
      const b = await loadSign(sum);
      if (!alive) break;
      teaserLink.hidden = false;
      teaserLink.setAttribute('href', theaterHref(b.key));
      teaserLink.replaceChildren(
        h('span', { lang: 'zh' }, signText(b.text)),
        h('span', {}, `${b.reading} · ${tx(b.meaning)} →`),
      );
      const script: Step[] = b.scripts.compact.filter((st) => st.do !== 'say' && st.do !== 'caption' && st.do !== 'tag');
      script.push({ do: 'wait', ms: 1400 });
      if (!(await player.play(script, signSource(b, system(b.system), { audio: false })))) break;
    }
  })().catch(() => { /* teaser is decorative */ });

  return () => {
    alive = false;
    io.disconnect();
    document.removeEventListener('visibilitychange', syncPause);
    player.stop();
  };
}
