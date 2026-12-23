// Shared UI building blocks: clean responsive header, skip link, footer, interactive timeline, mascot, confetti.
import { trackSwitch, symbol } from './tracks';
import { currentCourse } from '../study-path';
import { h, s } from '../dom';
import { t, tx } from '../i18n';
import { settings, updateSettings } from '../settings';
import { chime } from '../audio';
import { dueTotalCount, progress } from '../progress';
import type { Step, SystemB } from '../../shared/bundle-types.ts';
import landscape from '../art/valley-flight.svg';
import { packPill } from './pack-inspector';
import { openSettingsDialog } from './settings-dialog';

export type NavSection = 'home' | 'learn' | 'review' | 'theater' | 'story' | 'book';

export function button(
  label: string,
  onClick: () => void,
  variant: 'primary' | 'secondary' | 'ghost' | 'danger' = 'primary',
  extra: Record<string, string> = {},
): HTMLButtonElement {
  return h('button', {
    type: 'button',
    class: `btn btn-${variant}`,
    ...extra,
    onclick: () => { chime('tap'); onClick(); },
  }, label);
}

/** Update browser tab title dynamically on SPA navigation (WCAG 2.4.2). */
export function setPageTitle(section?: string): void {
  document.title = section ? `${section} · etym.si` : 'etym.si · Learn Chinese Characters Through Living History';
}

function getNavItems(due: number): { id: NavSection; href: string; label: string; badge?: number }[] {
  return [
    { id: 'learn', href: `#/learn/${currentCourse()}`, label: t('navLearn') },
    { id: 'review', href: '#/review', label: t('navReview'), badge: due > 0 ? due : undefined },
    { id: 'theater', href: '#/theater', label: t('navExplore') },
    { id: 'story', href: '#/story', label: t('navStories') },
    { id: 'book', href: `#/book/${currentCourse()}`, label: t('navCharacters') },
  ];
}

export function header(opts: { showStats?: boolean; active?: NavSection } = {}): HTMLElement {
  const st = settings();
  const p = progress();
  const due = dueTotalCount();
  const active = opts.active ?? 'home';

  const toggle = (label: string | SVGSVGElement, aria: string, isOn: boolean, on: () => void) =>
    h('button', {
      type: 'button',
      class: `chip ${isOn ? 'on' : ''}`,
      'aria-label': aria,
      'aria-pressed': String(isOn),
      onclick: () => { chime('tap'); on(); },
    }, label);

  const navItems = getNavItems(due);

  const menuId = 'mobile-site-menu';
  const navLinks = (closePopover?: () => void) =>
    navItems.map((item) =>
      h('li', {},
        h('a', {
          href: item.href,
          class: `nav-link ${active === item.id ? 'is-current' : ''}`,
          'aria-current': active === item.id ? 'page' : undefined,
          onclick: () => closePopover?.(),
        },
          h('span', { class: 'nav-ico', 'aria-hidden': 'true' }, symbol(item.id)),
          h('span', {}, item.label),
          item.badge ? h('span', { class: 'nav-badge num', 'aria-label': `${item.badge} ${t('dueForReview')}` }, String(item.badge)) : null)),
    );

  const mobileMenu = h('ul', { id: menuId, class: 'mobile-menu', popover: 'auto', role: 'list' });
  const closePopover = () => {
    try { (mobileMenu as HTMLElement & { hidePopover?: () => void }).hidePopover?.(); } catch { /* ignore */ }
  };
  mobileMenu.append(...navLinks(closePopover));

  const menuBtn = h('button', {
    type: 'button',
    class: 'chip menu-toggle',
    popovertarget: menuId,
    popovertargetaction: 'toggle',
    'aria-controls': menuId,
    'aria-label': t('menu'),
  }, '☰');

  // Fallback for browsers without native Popover API
  if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    mobileMenu.hidden = true;
    menuBtn.addEventListener('click', () => { mobileMenu.hidden = !mobileMenu.hidden; });
  }

  const streakEl = h('span', { class: 'stat streak num', title: t('streak') }, `🔥 ${p.streak}`);
  const xpEl = h('span', { class: 'stat xp num' }, `⭐ ${p.xp}`);
  const statLink = h('a', {
    href: '#/review',
    class: 'stat-group',
    'data-always-visible': !!opts.showStats,
    'aria-label': `${p.streak} ${t('streak')}, ${p.xp} XP`,
    hidden: !(opts.showStats || p.xp > 0),
  }, streakEl, xpEl);

  return h('header', { class: 'topbar' },
    h('a', { href: '#main-content', onclick: (e: Event) => { e.preventDefault(); document.getElementById('main-content')?.focus(); }, class: 'skip-link visually-hidden' }, t('skipToContent')),
    h('div', { class: 'topbar-left' },
      h('a', { href: '#/', class: 'brand', 'aria-label': `${t('home')} — etym.si`, 'aria-current': active === 'home' ? 'page' : undefined },
        h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, '字'),
        h('span', { class: 'brand-name' }, 'etym.si')),
      h('nav', { class: 'site-nav', 'aria-label': 'Primary' },
        h('ul', { class: 'nav-list', role: 'list' }, ...navLinks()),
        menuBtn,
        mobileMenu)),
    h('div', { class: 'topbar-right' },
      statLink,
      trackSwitch(),
      h('div', { class: 'seg seg-lang', role: 'group', 'aria-label': t('langToggle') },
        toggle('EN', 'English', st.lang === 'en', () => updateSettings({ lang: 'en' })),
        toggle('中文', '中文', st.lang === 'zh', () => updateSettings({ lang: 'zh' }))),
      h('div', { class: 'seg seg-script', role: 'group', 'aria-label': t('scriptToggle') },
        toggle('简', '简体', st.script === 'simp', () => updateSettings({ script: 'simp' })),
        toggle('繁', '繁體', st.script === 'trad', () => updateSettings({ script: 'trad' }))),
      toggle(symbol(st.sound ? 'sound' : 'mute'), st.sound ? t('soundOn') : t('soundOff'), st.sound, () => updateSettings({ sound: !st.sound })),
      h('button', {
        type: 'button',
        class: 'chip settings-btn',
        'aria-label': t('settings'),
        title: t('settings'),
        onclick: () => { chime('tap'); openSettingsDialog(); },
      }, symbol('settings')),
    ),
  );
}

/** Refresh the current route's navigation without retaining detached headers. */
export function refreshNavigation(root: HTMLElement): void {
  const link = root.querySelector<HTMLElement>('.topbar .stat-group');
  if (link) {
    const { streak, xp } = progress();
    link.querySelector('.streak')!.textContent = '🔥 ' + streak;
    link.querySelector('.xp')!.textContent = '⭐ ' + xp;
    link.setAttribute('aria-label', streak + ' ' + t('streak') + ', ' + xp + ' XP');
    link.hidden = !link.hasAttribute('data-always-visible') && !xp;
  }
  const due = dueTotalCount();
  for (const anchor of root.querySelectorAll('.nav-link[href="#/review"], .mobile-tab[href="#/review"]')) {
    const icon = anchor.querySelector('.mobile-tab-ico');
    const badge = anchor.querySelector('.nav-badge, .mobile-tab-badge');
    if (!due) { badge?.remove(); continue; }
    const count = badge ?? h('span', { class: icon ? 'mobile-tab-badge num' : 'nav-badge num' });
    count.textContent = icon && due > 99 ? '99+' : String(due);
    count.setAttribute('aria-label', due + ' ' + t('dueForReview'));
    if (!badge) (icon ?? anchor).append(count);
  }
}

/** Fixed bottom navigation bar on mobile and tablet screens (<= 820px). */
export function mobileTabBar(active: NavSection = 'home'): HTMLElement {
  const due = dueTotalCount();
  const items = getNavItems(due);
  return h('nav', { class: 'mobile-tabbar', 'aria-label': 'Mobile navigation' },
    ...items.map((item) =>
      h('a', {
        href: item.href,
        class: `mobile-tab ${active === item.id ? 'is-current' : ''}`,
        'aria-current': active === item.id ? 'page' : undefined,
      },
        h('span', { class: 'mobile-tab-ico', 'aria-hidden': 'true' },
          symbol(item.id),
          item.badge ? h('span', { class: 'mobile-tab-badge num' }, String(item.badge > 99 ? '99+' : item.badge)) : null),
        h('span', { class: 'mobile-tab-label' }, item.label)),
    ),
  );
}

/** Clean site footer with attribution and unobtrusive Pack Inspector trigger. */
export function siteFooter(): HTMLElement {
  return h('footer', { class: 'site-footer' },
    h('p', { class: 'footer-note' }, t('prototypeNote')),
    h('div', { class: 'footer-meta' },
      h('p', { class: 'credits' },
        'Glyphs: Wikimedia Commons Ancient Chinese Characters Project (Public Domain) · Strokes: hanzi-writer-data (Arphic PL) · Inspired by 《三十六个字》 (1984)'),
      packPill()),
  );
}

/** Collapsible panel that shows the animation script and highlights the step that is playing. */
export function scriptViewer(open = false): { el: HTMLElement; load: (steps: Step[]) => void; highlight: (i: number) => void } {
  const list = h('ol', { class: 'script-list', start: '0' });
  const details = h('details', { class: 'script-panel' },
    h('summary', {}, `🧾 ${t('script')}`),
    h('p', { class: 'script-note' }, t('scriptNote')),
    list);
  details.open = open;
  let items: HTMLElement[] = [];
  return {
    el: details,
    load(steps) {
      items = steps.map((st) => h('li', {}, h('code', {}, compact(st))));
      list.replaceChildren(...items);
    },
    highlight(i) {
      items.forEach((li, k) => li.classList.toggle('current', k === i));
      if (i >= 0 && details.open) items[i]?.scrollIntoView({ block: 'nearest' });
    },
  };
}

function compact(st: Step): string {
  return JSON.stringify(st, (k, v) => (k === 'zh-Hans' || k === 'zh-Hant' || k === 'clip' ? undefined : v));
}

/** Interactive journey ribbon: one station per stage this character actually has. Clickable when onSelect is provided. */
export function timeline(
  stages: string[],
  sys: SystemB,
  onSelect?: (stageId: string) => void,
): { el: HTMLElement; set: (id: string, variant?: string) => void } {
  const label = h('div', { class: 'tl-label' });
  const metaOf = (id: string) => sys.stages.find((st) => st.id === id) ?? { id, icon: '•', color: '#888888', name: { en: id }, era: { en: '' } };
  const stations = stages.map((id) => {
    const meta = metaOf(id);
    const content = [
      h('span', { class: 'tl-dot', 'aria-hidden': 'true' }, meta.icon),
      h('span', { class: 'tl-name' }, tx(meta.name)),
    ];
    const inner = onSelect
      ? h('button', {
        type: 'button',
        class: 'tl-btn',
        'aria-label': `${tx(meta.name)} — ${tx(meta.era)}`,
        onclick: () => { chime('tap'); onSelect(id); },
      }, ...content)
      : h('div', { class: 'tl-btn static' }, ...content);
    return h('li', { class: 'tl-station', 'data-stage': id, style: { '--c': meta.color } as Partial<CSSStyleDeclaration> }, inner);
  });
  const el = h('div', { class: 'timeline' }, h('ol', { class: 'tl-track', role: 'list' }, ...stations), label);
  return {
    el,
    set(id, variant) {
      let reached = true;
      for (const li of stations) {
        const isCur = li.dataset.stage === id;
        li.classList.toggle('current', isCur);
        li.classList.toggle('past', reached && !isCur);
        const btn = li.querySelector('button');
        if (btn) btn.setAttribute('aria-current', isCur ? 'step' : 'false');
        if (isCur) reached = false;
      }
      const meta = metaOf(id);
      const note = variant && sys.variantNotes[variant] ? ` · ${tx(sys.variantNotes[variant])}` : '';
      label.replaceChildren(h('strong', {}, `${meta.icon} ${tx(meta.name)}`), h('span', {}, ` ${tx(meta.era)}${note}`));
    },
  };
}

/** Use the cover art itself, with the portrait from the sticker sheet for tiny feedback. */
export function mascot(size = 120, mood: 'idle' | 'cheer' = 'idle') {
  if (settings().learnerMode !== 'kid') return null;
  const cls = `mascot mascot-${mood}`;
  if (size < 60) return h('span', { class: cls + ' collectible', 'aria-hidden': 'true',
    style: { width: size + 'px', backgroundPosition: '100% 100%' } });
  return s('svg', { viewBox: '972 38 564 564', width: size, height: size, class: cls, 'aria-hidden': 'true' },
    s('use', { href: `${landscape}#gugu` }));
}

export function confetti(host: HTMLElement, n = 24): void {
  if (settings().learnerMode !== 'kid' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#d63a31', '#e8a215', '#1d8a5b', '#2276b8', '#7c4ee6', '#e0538b'];
  const layer = h('div', { class: 'confetti', 'aria-hidden': 'true' });
  host.appendChild(layer);
  const anims: Promise<unknown>[] = [];
  for (let i = 0; i < n; i++) {
    const piece = h('i', { style: { background: colors[i % colors.length], left: `${50 + (Math.random() - 0.5) * 20}%` } });
    layer.appendChild(piece);
    const dx = (Math.random() - 0.5) * 900;
    const dy = 300 + Math.random() * 500;
    const rot = (Math.random() - 0.5) * 1440;
    anims.push(piece.animate([
      { transform: 'translate(0px, 0px) rotate(0deg)', opacity: 1 },
      { transform: `translate(${dx * 0.6}px, ${-dy * 0.5}px) rotate(${rot / 2}deg)`, opacity: 1, offset: 0.35 },
      { transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`, opacity: 0 },
    ], { duration: 950 + Math.random() * 450, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'forwards' }).finished);
  }
  Promise.allSettled(anims).then(() => layer.remove());
}

export function speakerButton(onClick: () => void, big = false, label?: string): HTMLButtonElement {
  return h('button', {
    type: 'button',
    class: `speaker ${big ? 'big' : ''}`,
    'aria-label': label ?? t('tapToHear'),
    onclick: onClick,
  }, symbol('sound'));
}
