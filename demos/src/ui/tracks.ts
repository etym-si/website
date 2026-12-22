import { h, s } from '../dom';
import { t } from '../i18n';
import { settings, updateSettings } from '../settings';
import { chime } from '../audio';

/** Age group is a reversible preference, not a date of birth or a separate account. */
export function trackSwitch(): HTMLElement {
  const group = h('div', { class: 'seg track-switch', role: 'group', 'aria-label': t('learnerModeLabel') });
  for (const mode of ['kid', 'standard'] as const) {
    const kid = mode === 'kid';
    const title = kid ? t('kidModeHint') : t('adultModeHint');
    const label = kid ? t('kidsTrack') : t('modeStandard');
    const selected = settings().learnerMode === mode;
    group.append(h('button', {
      type: 'button', class: `chip${selected ? ' on' : ''}`, title,
      'data-track': mode, 'aria-pressed': String(selected),
      'aria-label': kid ? `${label} · ${t('modeKid')}` : label,
      onclick: () => {
        if (settings().learnerMode === mode) return;
        chime('tap');
        updateSettings({ learnerMode: mode });
        // Settings stays open when the route underneath it changes.
        const active = group.isConnected ? group : document.querySelector('.topbar .track-switch');
        for (const button of active?.querySelectorAll('button') ?? []) {
          const on = button.dataset.track === mode;
          button.setAttribute('aria-pressed', String(on));
          button.classList.toggle('on', on);
          if (on) button.focus({ preventScroll: true });
        }
      },
    }, label));
  }
  return group;
}

/** Locally drawn, language-independent navigation symbols. */
export function symbol(name: string): SVGSVGElement {
  const path = (d: string, fill = 'none') => s('path', { d, fill });
  const circle = (cx: number, cy: number, r: number, fill: string) => s('circle', { cx, cy, r, fill });
  const icon = s('svg', { width: 24, height: 24, viewBox: '0 0 24 24', 'aria-hidden': 'true',
    fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  switch (name) {
    case 'learn': icon.append(path('M2 5 8 2l8 3 6-3v17l-6 3-8-3-6 3Z','#9ae2a3'),path('M8 2v17m8-14v17'),path('m8 2 8 3v17l-8-3Z','#ffdd83')); break;
    case 'review': icon.append(path('M13 1 3 14h7l-1 9 12-14h-8Z','#ffca39')); break;
    case 'theater': icon.append(circle(12,12,10,'#94dffa'),path('m17 6-3 8-7 4 3-8Z','#fff'),path('m17 6-3 8-4-4Z','#ff765c')); break;
    case 'story': icon.append(path('M12 6Q7 2 2 4v15q5-2 10 2 5-4 10-2V4q-5-2-10 2Z','#ffab8c'),path('M12 6v15M5 8l4 1M5 12l4 1m6-4 4-1m-4 5 4-1')); break;
    case 'book': icon.append(path('m4 5 14-3 3 16-14 3Z','#f5c053'),path('M4 5h13v17H4z','#b9a6ff'),path('M7 10h7m-3-2 1 2m-3 1 4 6m0-6-5 6')); break;
    case 'play': icon.append(path('M6 4Q6 2 8 3l12 8q1 1 0 2L8 21q-2 1-2-1Z','currentColor')); break;
    case 'sound': case 'mute': icon.append(path('M3 9h4l5-5v16l-5-5H3Z','currentColor'),path(name === 'sound' ? 'M16 8q4 4 0 8m3-11q6 7 0 14' : 'm16 9 6 6m0-6-6 6')); break;
    case 'settings': icon.append(path('m10 2 4 0 .6 2.5 2 .9 2.3-1.2 2.2 3.6-1.8 2 .1 3 2.1 1.7-2 3.8-2.7-.7-2 1.3-.5 3.1H10l-.8-2.8-2-1.3-2.7.7-2-3.7 2-2v-2.6L2.6 8l2.1-3.5L7 5.6l2.3-1Z'),circle(12,12,3,'none')); break;
    case 'game': icon.append(path('M2 16 4 8Q6 3 11 6h2q5-3 7 2l2 8q0 6-6 0H8q-6 6-6 0Z','#ffbf44'),path('M6 11h4m-2-2v4m7-1h.1m2-2h.1')); break;
    default: icon.append(path('M5 12h14m-6-6 6 6-6 6'));
  }
  return icon;
}
