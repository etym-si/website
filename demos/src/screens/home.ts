// Home screen: structured learner launchpad with clear next action, daily goal progress,
// instant search across all 502 characters, and a worked example.
import { exampleLine } from '../ui/study';
import { currentCourse, nextStudy } from '../study-path';
import { h, s, prefersReducedMotion } from '../dom';
import { signText, t, tx } from '../i18n';
import { header, mascot, mobileTabBar, setPageTitle, siteFooter } from '../ui/common';
import { Stage } from '../engine/stage';
import { Player } from '../engine/player';
import { CATALOG, defaultCollectionId, loadCollection, loadSign, system } from '../content';
import { glyphFromData, showInstant } from '../glyphs';
import { firstGlyph, signSource } from '../play-source';
import { dueTotalCount, onProgressChange, progress, todayReviewedCount } from '../progress';
import { settings, updateSettings, type LearnerMode } from '../settings';
import { matchesSignQuery } from '../pinyin';
import { theaterHref } from '../ui/etymology';
import { dailyQuestsCard } from '../ui/daily-quests';
import { openPlacementDialog } from '../ui/placement-dialog';
import { openRadicalQuestsDialog } from '../ui/radical-quests';
import type { CollectionBundle, SignSummary } from '../../shared/bundle-types.ts';

function card(href: string, icon: string, title: string, desc: string, cls: string): HTMLElement {
  return h('a', { href, class: `card ${cls}` },
    h('span', { class: 'card-icon', 'aria-hidden': 'true' }, icon),
    h('span', { class: 'card-title' }, title), h('span', { 'aria-hidden': 'true' }, '→'),
    h('span', { class: 'card-desc' }, desc));
}

export function renderHome(root: HTMLElement): () => void {
  setPageTitle();
  const stageBox = h('div', { class: 'teaser' });
  const teaserLink = h('a', { href: '#/theater', class: 'teaser-caption', hidden: true });
  const sampleLine = h('div', { class: 'sample-line' }, teaserLink, h('progress', { 'aria-label': t('studyLoading') }));
  const course = currentCourse();

  const film36 = CATALOG.collections.find((c) => c.id === 'film-36');
  const first500 = CATALOG.collections.find((c) => c.id === 'first-500');
  const mainCollId = first500 ? first500.id : defaultCollectionId();
  const p = progress();
  const st = settings();
  const due = dueTotalCount();
  const hasStarted = p.stickers.length > 0 || Object.keys(p.done).length > 0;

  const todaySlot = h('div', {});
  const questsSlot = h('div', {});
  const renderLiveProgress = () => {
    const cur = progress();
    const curDue = dueTotalCount();
    const curGoal = settings().dailyGoal;
    const curToday = todayReviewedCount();
    const curPct = Math.min(100, Math.round((curToday / Math.max(1, curGoal)) * 100));
    const started = cur.stickers.length > 0 || Object.keys(cur.done).length > 0 || cur.xp > 0;
    todaySlot.hidden = !started;
    questsSlot.hidden = !started;
    if (started) {
      todaySlot.replaceChildren(
        h('div', { class: 'today-card' },
          h('div', { class: 'today-top' },
            h('span', { class: 'today-title' }, `🎯 ${t('todayStudy')}`),
            h('div', { class: 'today-stats num' },
              h('span', {}, `${t('charactersLearned')}: `, h('strong', {}, String(cur.stickers.length))),
              h('span', {}, `${t('dueForReview')}: `, h('strong', {}, String(curDue))),
              h('span', {}, `${t('dailyGoal')}: `, h('strong', {}, `${curToday}/${curGoal}`)))),
          h('div', { class: 'goal-bar' }, h('div', { class: 'goal-fill', style: { width: `${curPct}%` } }))),
      );
      questsSlot.replaceChildren(dailyQuestsCard(true));
    } else {
      todaySlot.replaceChildren();
      questsSlot.replaceChildren();
    }
  };
  renderLiveProgress();

  const lessonLink = h('a', { href: `#/learn/${course}`, class: `btn ${due ? 'btn-secondary' : 'btn-primary'}` },
    p.checkpoint ? t('resumeLesson') : hasStarted ? t('continueLearning') : t('firstLesson'));
  const actions = due
    ? [h('a', { href: '#/review', class: 'btn btn-primary' }, `${t('reviewNow')} (${due})`), lessonLink]
    : [lessonLink, h('a', { href: `#/learn/${course}`, class: 'btn btn-secondary' }, t('courseMap'))];
  void loadCollection(course).then((coll) => {
    const next = nextStudy(coll);
    if (next) {
      lessonLink.href = `#/lesson/${next.id}`;
      lessonLink.append(' · ', h('span', { lang: 'zh' }, next.kind === 'learn'
        ? next.signs.map((k) => signText(coll.signs[k].text)).join(' ') : tx(coll.units.find((u) => u.n === next.unit)!.title)));
    } else {
      lessonLink.textContent = t('courseMap');
      if (!due) actions[1].replaceWith(h('a', { href: '#/review', class: 'btn btn-secondary' }, t('navReview')));
    }
  }).catch(() => { lessonLink.textContent = t('courseMap'); });

  const modeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': t('learnerModeLabel') },
    ...(['standard', 'kid'] as LearnerMode[]).map((mode) =>
      h('button', {
        type: 'button',
        class: `chip ${st.learnerMode === mode ? 'on' : ''}`,
        'aria-pressed': String(st.learnerMode === mode),
        onclick: () => updateSettings({ learnerMode: mode }),
      }, mode === 'kid' ? `🧒 ${t('modeKid')}` : t('modeStandard'))),
  );
  const modeBar = h('div', { class: 'learner-mode-bar' },
    modeSeg,
    h('button', {
      type: 'button',
      class: 'btn btn-ghost small',
      onclick: () => openPlacementDialog(),
    }, `🧭 ${t('quickCheck')}`),
    h('button', {
      type: 'button',
      class: 'btn btn-ghost small',
      onclick: () => openRadicalQuestsDialog(),
    }, `🌳 ${t('radicalFamiliesTitle')}`),
  );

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
      s('svg', { 'aria-hidden': 'true', viewBox: '0 0 24 24', width: 22, height: 22, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 },
        s('circle', { cx: 10, cy: 10, r: 7 }), s('path', { d: 'M15 15L21 21' })),
      searchInput),
    resultsHost);

  const modeCards: HTMLElement[] = [
    ...(film36 ? [card(`#/learn/${film36.id}`, '日', t('starterTitle'), t('starterDesc'), 'c6')] : []),
    first500
      ? card(`#/learn/${first500.id}`, '人', tx(first500.title), t('first500Desc'), 'c3')
      : card('#/learn', '🧭', t('learnTitle'), t('learnDesc'), 'c3'),
    card('#/review', signText({ Hans: '习', Hant: '習' }), t('reviewTitle'), t('reviewDesc'), 'c5'),
    card('#/theater', '字', t('theaterTitle'), t('theaterDesc'), 'c1'),
    card('#/story', '山', t('storyTitle'), t('storyDesc'), 'c2'),
    card(`#/book/${mainCollId}`, signText({ Hans: '书', Hant: '書' }), t('bookTitle'), t('bookDesc'), 'c4'),
  ];

  root.replaceChildren(
    header({ showStats: hasStarted, active: 'home' }),
    h('main', { id: 'main-content', class: 'home', tabindex: '-1' },
      h('section', { class: 'hero' },
        h('div', { class: 'hero-left' },
          h('h1', {}, t('tagline')),
          h('p', { class: 'hero-sub' }, t('heroSubtitle')),
          todaySlot,
          h('div', { class: 'hero-cta-row' }, ...actions),
          modeBar,
          st.learnerMode === 'kid' ? h('p', { class: 'learner-mode-hint' }, t('kidModeHint')) : null,
          questsSlot),
        h('div', { class: 'sample' }, stageBox, sampleLine)),
      searchWrap,
      h('h2', { class: 'study-title' }, t('studyTools')),
      h('nav', { class: 'cards', 'aria-label': t('studyTools') }, ...modeCards),
      h('div', { class: 'hero-mascot' }, mascot(88), h('p', { class: 'bubble' }, t('mascotHello')))),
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
    lastHits = [];
    const pool = await ensureSearchPool();
    if (!alive || searchInput.value.trim() !== q) return;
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

  // The preview demonstrates the first sign once, with explicit replay rather than an idle loop.
  let alive = true;
  const stage = new Stage(stageBox, { label: t('newChar') });
  const player = new Player(stage);
  void (async () => {
    const coll = await loadCollection(defaultCollectionId());
    const key = coll.featured[0] ?? coll.units[0].signs[0];
    const b = await loadSign(coll.signs[key]);
    if (!alive) return;
    teaserLink.hidden = false;
    teaserLink.href = theaterHref(b.key);
    teaserLink.append(h('span', { lang: 'zh' }, signText(b.text)), `${b.reading} · ${tx(b.meaning)} ↗`);
    sampleLine.replaceChildren(teaserLink, ...(b.example ? [exampleLine(b)!] : []));
    stage.svg.setAttribute('aria-label', tx(b.fact));
    const script = b.scripts.compact.filter((st) => !['say', 'caption', 'tag', 'ambient'].includes(st.do));
    const play = () => void player.play(script, signSource(b, system(b.system), { audio: false }));
    const replay = h('button', { type: 'button', class: 'preview-play', 'aria-label': t('replay'), onclick: play }, '↻');
    stageBox.append(replay);
    if (!prefersReducedMotion()) play();
    else {
      const glyph = firstGlyph(b, system(b.system));
      if (glyph) {
        const actor = stage.place('preview', 500, 312, 270);
        actor.glyph.append(showInstant(glyphFromData(glyph, 270)).wrap);
      }
    }
  })().catch(() => { sampleLine.replaceChildren(t('studyError')); });
  const unsubProgress = onProgressChange(() => { if (alive) renderLiveProgress(); });
  return () => { alive = false; unsubProgress(); player.stop(); };
}
