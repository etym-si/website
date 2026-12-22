// Structured Learning Path (#/learn): open access to every unit, Unit Guidebook preview,
// course progress bar, unit filter/search, and a single recommended "Start" node.
import { loadingStudy, studyError } from '../ui/study';
import { nextStudy } from '../study-path';
import { h } from '../dom';
import { signText, t, tx } from '../i18n';
import { header, mascot, mobileTabBar, setPageTitle, siteFooter } from '../ui/common';
import { openUnitGuidebook } from '../ui/guidebook';
import { dailyQuestsCard, progressRing } from '../ui/daily-quests';
import { openUnitMiniReader } from '../ui/mini-reader';
import { openPlacementDialog } from '../ui/placement-dialog';
import { openRadicalQuestsDialog } from '../ui/radical-quests';
import { CATALOG, defaultCollectionId, loadCollection } from '../content';
import { isUnlocked, onProgressChange, progress, todayReviewedCount } from '../progress';
import { isDue, masterySummary } from '../srs';
import { settings, updateSettings, type LearnerMode } from '../settings';
import { matchesSignQuery } from '../pinyin';
import type { CollectionBundle, LessonB } from '../../shared/bundle-types.ts';

const glyphs = (coll: CollectionBundle, keys: string[], sep = '') =>
  keys.map((k) => signText(coll.signs[k]?.text ?? {})).join(sep);

function nodeLabel(coll: CollectionBundle, l: LessonB): { icon: string; text: string } {
  if (l.kind === 'review') return { icon: '★', text: coll.units.find((u) => u.n === l.unit)?.passage ? t('readingCheck') : t('review') };
  if (l.kind === 'story') return { icon: '🎬', text: t('storyNode') };
  return { icon: glyphs(coll, l.signs), text: '' };
}

/** Collection tabs, shown only when more than one collection is published. */
export function collectionTabs(current: string, href: (id: string) => string): HTMLElement | null {
  if (CATALOG.collections.length < 2) return null;
  return h('div', { class: 'tabs', role: 'tablist' }, ...CATALOG.collections.map((c) => {
    const count = c.id === 'first-500' ? '502' : c.id === 'film-36' ? '36' : '';
    return h('a', {
      href: href(c.id),
      role: 'tab',
      class: `tab ${c.id === current ? 'on' : ''}`,
      'aria-selected': String(c.id === current),
    }, count ? `${tx(c.title)} (${count})` : tx(c.title));
  }));
}

export function renderPath(root: HTMLElement, collectionId: string): () => void {
  let alive = true;
  let unsubProgress: (() => void) | null = null;
  setPageTitle(t('learnTitle'));
  const col = h('div', { class: 'path-col' }, loadingStudy());
  const side = h('aside', { class: 'path-side' });
  root.replaceChildren(
    header({ showStats: true, active: 'learn' }),
    h('main', { id: 'main-content', class: 'path', tabindex: '-1' }, col, side),
    siteFooter(),
    mobileTabBar('learn'),
  );

  void loadCollection(collectionId).catch(() => loadCollection(defaultCollectionId())).then((coll) => {
    if (!alive) return;
    setPageTitle(`${tx(coll.title)} · ${t('navLearn')}`);
    const st = settings();
    const allSignKeys = coll.units.flatMap((u) => u.signs).filter((k) => !!coll.signs[k]);

    const firstOpen = nextStudy(coll);
    const continueHref = firstOpen ? `#/lesson/${coll.id}/${firstOpen.id.slice(coll.id.length + 1)}` : `#/review/${coll.id}`;

    const overviewMeta = h('div', { class: 'path-progress-meta num' });
    const overviewFill = h('div', { class: 'goal-fill' });

    const continueLink = h('a', { href: continueHref, class: 'btn btn-primary small' });
    const refreshDynamic = () => {
      const p = progress();
      const stats = masterySummary(p.cards, allSignKeys);
      const due = stats.due;
      const goal = settings().dailyGoal;
      const todayDone = todayReviewedCount();
      const goalPct = Math.min(100, Math.round((todayDone / Math.max(1, goal)) * 100));
      const pctLearned = Math.round((stats.learned / Math.max(1, stats.total)) * 100);

      overviewMeta.replaceChildren(
        `${t('courseProgress')}: `,
        h('strong', {}, `${stats.learned} / ${stats.total}`),
        ` ${t('collected')} · `,
        h('strong', {}, String(stats.mastered)),
        ` ${t('masteredCount')}`,
      );
      continueLink.textContent = '▶ ' + (firstOpen && p.checkpoint?.lesson === firstOpen.id
        ? t('resumeLesson') : stats.learned > 0 ? t('continueLearning') : t('startLearning'));
      overviewFill.style.width = `${pctLearned}%`;

      side.replaceChildren(
        h('div', { class: 'path-side-card' },
          h('h2', {}, `🎯 ${t('dailyGoal')}`),
          h('div', { class: 'today-top' },
            h('span', { class: 'path-progress-meta' }, t('todayStudy')),
            h('strong', { class: 'num' }, `${todayDone} / ${goal}`)),
          h('div', { class: 'goal-bar' }, h('div', { class: 'goal-fill', style: { width: `${goalPct}%` } })),
          due > 0
            ? h('a', { href: `#/review/${coll.id}`, class: 'btn btn-primary small' }, `🧠 ${t('reviewNow')} (${due})`)
            : h('a', { href: `#/review/${coll.id}`, class: 'btn btn-secondary small' }, `🧠 ${t('navReview')}`)),
        dailyQuestsCard(),
        mascot(96),
        h('p', { class: 'bubble' }, t('mascotHello')),
      );
    };

    const filterInput = h('input', {
      type: 'search',
      class: 'unit-filter-input',
      placeholder: t('filterUnits'),
      'aria-label': t('filterUnits'),
      autocomplete: 'off',
    });
    const unitsHost = h('div', { class: 'units-host' });

    const renderUnits = (query: string) => {
      const p = progress();
      const q = query.trim().toLowerCase();
      const filteredUnits = coll.units.filter((u) => {
        if (!q) return true;
        if (String(u.n) === q) return true;
        for (const title of Object.values(u.title)) {
          if (title.toLowerCase().includes(q)) return true;
        }
        return u.signs.some((k) => coll.signs[k] && matchesSignQuery(coll.signs[k], q));
      });

      const unitEls = filteredUnits.map((u) => {
        const unitLessons = coll.lessons.filter((l) => l.unit === u.n);
        const doneCount = unitLessons.filter((l) => !!p.done[l.id]).length;
        const unitPct = Math.round((doneCount / Math.max(1, unitLessons.length)) * 100);
        const banner = h('div', { class: 'unit-banner', style: { '--u': u.color } },
          h('div', {},
            h('div', { class: 'unit-n' }, `${t('unit')} ${u.n}`),
            h('div', { class: 'unit-title' }, tx(u.title)),
            h('div', { class: 'unit-chars', lang: 'zh' }, glyphs(coll, u.signs, ' '))),
          h('div', { class: 'unit-actions' },
            progressRing(unitPct, `${t('unit')} ${u.n} ${doneCount}/${unitLessons.length}`, `${doneCount}/${unitLessons.length}`, 44),
            u.passage
              ? h('button', {
                type: 'button',
                class: 'unit-reader-btn',
                onclick: () => openUnitMiniReader(coll, u),
              }, `📚 ${t('unitReader')}`)
              : null,
            h('button', {
              type: 'button',
              class: 'guidebook-btn',
              onclick: () => openUnitGuidebook(coll, u),
            }, `📖 ${t('guidebook')}`)));

        const nodes = unitLessons.map((l, i) => {
          const unlocked = isUnlocked(l, coll.lessons);
          const stars = p.done[l.id] ?? 0;
          const isCurrent = l === firstOpen;
          const needsReview = stars > 0 && (l.kind === 'learn' || l.kind === 'review') &&
            l.signs.some((k) => isDue(p.cards[k]));
          const { icon, text } = nodeLabel(coll, l);
          const state = needsReview ? 'done needs-review' : stars ? 'done' : isCurrent ? 'current' : unlocked ? 'open' : 'locked';
          const offset = [0, 62, 88, 62, 0][i % 5];
          const btn = h('button', {
            type: 'button',
            class: `node node-${l.kind} ${state}`,
            'aria-label': `${t('unit')} ${u.n} ${text || icon} ${needsReview ? t('needsReview') : state}`,
            disabled: !unlocked,
            onclick: () => { location.hash = `#/lesson/${coll.id}/${l.id.slice(coll.id.length + 1)}`; },
          },
            h('span', { class: 'node-icon', lang: 'zh' }, icon),
            needsReview ? h('span', { class: 'node-review-badge', 'aria-hidden': 'true' }, '↻') : null,
            stars ? h('span', { class: 'node-stars', 'aria-label': `${stars}/3` }, '★'.repeat(stars) + '☆'.repeat(3 - stars)) : null);
          return h('div', { class: 'node-wrap', style: { '--x': `${offset}px` } },
            isCurrent ? h('div', { class: 'start-bubble' }, t('start')) : null,
            btn,
            text ? h('div', { class: 'node-text' }, text) : needsReview ? h('div', { class: 'node-text' }, t('needsReview')) : null);
        });
        return h('section', { class: 'unit', style: { '--u': u.color } }, banner, h('div', { class: 'nodes' }, ...nodes));
      });

      unitsHost.replaceChildren(
        ...(unitEls.length ? unitEls : [h('p', { class: 'credits' }, t('noSearchResults'))]),
      );
    };

    filterInput.addEventListener('input', () => renderUnits(filterInput.value));

    const modeRow = h('div', { class: 'learner-mode-bar', style: { marginTop: '0' } },
      h('div', { class: 'seg', role: 'group', 'aria-label': t('learnerModeLabel') },
        ...(['standard', 'kid'] as LearnerMode[]).map((mode) =>
          h('button', {
            type: 'button',
            class: `chip ${st.learnerMode === mode ? 'on' : ''}`,
            'aria-pressed': String(st.learnerMode === mode),
            onclick: () => updateSettings({ learnerMode: mode }),
          }, mode === 'kid' ? `🧒 ${t('modeKid')}` : t('modeStandard')))),
      h('button', {
        type: 'button',
        class: 'btn btn-ghost small',
        onclick: () => openPlacementDialog(),
      }, `🧭 ${t('quickCheck')}`),
      coll.system === 'han'
        ? h('button', {
          type: 'button',
          class: 'btn btn-ghost small',
          onclick: () => openRadicalQuestsDialog(),
        }, `🌳 ${t('radicalFamiliesTitle')}`)
        : null,
      coll.system === 'han'
        ? h('a', { href: `#/review/${coll.id}?mode=components`, class: 'btn btn-ghost small' }, `🔍 ${t('modeComponents')}`)
        : null,
    );

    const overview = h('section', { class: 'path-overview' },
      h('div', { class: 'path-overview-row' },
        h('div', {},
          h('h1', { class: 'page-title', style: { margin: '0 0 4px' } }, tx(coll.title)),
          overviewMeta),
        continueLink),
      h('div', { class: 'goal-bar' }, overviewFill),
      modeRow,
      firstOpen?.kind === 'learn' ? h('p', { class: 'study-note' }, h('strong', { lang: 'zh' }, glyphs(coll, firstOpen.signs, ' · ')), ' — ', t('recallGoal')) : null,
      coll.units.length > 6 ? filterInput : null,
    );

    const tabs = collectionTabs(coll.id, (id) => `#/learn/${id}`);
    col.replaceChildren(...(tabs ? [tabs] : []), overview, unitsHost);
    refreshDynamic();
    renderUnits('');
    unsubProgress = onProgressChange(() => { if (alive) refreshDynamic(); });
    const hasProgressInColl = Object.keys(progress().done).some((id) => id.startsWith(`${coll.id}/`));
    if (hasProgressInColl) root.querySelector('.node.current')?.scrollIntoView({ block: 'center' });
  }).catch(() => { if (alive) col.replaceChildren(studyError()); });

  return () => { alive = false; unsubProgress?.(); };
}
