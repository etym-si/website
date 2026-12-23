import type { CollectionBundle } from '../../shared/bundle-types.ts';
import { h, s } from '../dom';
import { locale, t } from '../i18n';
import { kidActivity, kidWeek, routines, weekdays, type KidGoal } from '../kid-week';
import { activeCheckpoint, progress, todayKey } from '../progress';
import { settings, updateSettings } from '../settings';
import { nextStudy } from '../study-path';
import { symbol } from './tracks';

const currentWeek = () => kidWeek(todayKey(), progress().kidDays, settings());
const celebration = (week: ReturnType<typeof kidWeek>) => t(week.goalMet ? 'kidWeekDone' : 'kidDayDone');

export function weekMeter(week = currentWeek()) {
  const value = Math.min(week.count, week.kidGoal);
  return h('div', { class: 'week-meter' },
    h('progress', { value, max: week.kidGoal, 'aria-label': t('kidDays') }),
    `${t('kidDays')}: ${value} / ${week.kidGoal}`);
}

export function finishDay() {
  const week = currentWeek();
  return h('div', { class: 'week-finish' }, h('strong', {}, celebration(week)), weekMeter(week),
    h('span', {}, t('kidShare')));
}

export function stopLink() {
  return h('a', { href: '#/', class: 'btn btn-primary' }, t('kidStop'));
}

function dayStamp(complete: boolean, today: boolean) {
  const mark = complete
    ? s('path', { d: 'm5 12 5 5L20 7', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' })
    : today ? s('path', { d: 'm12 2 3 6.5 7 .9-5.1 5 .9 7-5.8-3.3-6 3.3 1-7-5-5 7-.9Z', fill: '#ffe486', stroke: '#fff3c0', 'stroke-linejoin': 'round' })
      : s('circle', { cx: 12, cy: 12, r: 2, fill: 'currentColor' });
  return h('span', { class: 'day-stamp', 'aria-hidden': 'true' },
    s('svg', { viewBox: '0 0 24 24', width: '60%', height: '60%' }, mark));
}

function weekdayName(width: 'short' | 'long') {
  const format = new Intl.DateTimeFormat(locale(), { weekday: width, timeZone: 'UTC' });
  // Format a Sunday-based reference week, independent of device timezone.
  return (day: number) => format.format(Date.UTC(2023, 0, 1 + day));
}

const activities = { lesson: 'kidLesson', tones: 'modeTones', reading: 'practiceReading', quiz: 'modeQuiz' } as const;

function familyControls(refresh: () => void) {
  const fullName = weekdayName('long');
  const options = Object.keys(routines).map(Number) as KidGoal[];
  const order = h('strong', { class: 'week-order', role: 'status' });
  function showOrder() {
    order.textContent = routines[settings().kidGoal].map(step => t(activities[step])).join(' → ');
  }
  showOrder();
  const start = h('select', { id: 'kid-week-start', name: 'weekStart', onchange: () => {
    updateSettings({ weekStart: Number(start.value) });
    refresh();
  } }, ...weekdays.map(day => h('option', { value: day, selected: day === settings().weekStart }, fullName(day))));
  return h('details', {}, h('summary', {}, t('kidPlan')),
    h('div', { class: 'week-options' },
      h('fieldset', {}, h('legend', {}, t('kidDays')),
        ...options.map(kidGoal => h('label', { for: `kid-days-${kidGoal}` },
          h('input', { id: `kid-days-${kidGoal}`, name: 'kidGoal', type: 'radio', value: kidGoal,
            checked: settings().kidGoal === kidGoal, onchange: () => { updateSettings({ kidGoal }); showOrder(); refresh(); } }), kidGoal))),
      h('label', { for: start.id }, t('kidStart'), start), h('p', {}, order, t('kidPlanHelp'))));
}

/** Update the existing primary link in place. Keep family controls mounted across progress changes. */
export function kidWeekPanel(link: HTMLAnchorElement) {
  let collection: CollectionBundle | undefined;
  const name = weekdayName('short');
  const status = h('div', { role: 'status' });
  const stamps = h('ol', { 'aria-label': t('kidWeek') });
  const el = h('section', { class: 'kid-week', 'aria-labelledby': 'kid-week-heading' },
    h('div', { class: 'week-row' }, status, stamps), familyControls(refresh));

  function refresh(coll?: CollectionBundle) {
    if (coll) collection = coll;
    const week = currentWeek();
    const next = collection && nextStudy(collection);
    const resume = !!next && next.id === activeCheckpoint()?.lesson;
    const activity = kidActivity(week, {
      resume, hasLesson: !collection || !!next, han: collection?.system === 'han',
      hasCards: !!collection?.units.some(u => u.signs.some(k => progress().cards[k])),
    });
    const prompt = {
      lesson: t('kidLessonTip'), tones: t('kidTonesTip'), reading: t('kidReadingTip'),
      quiz: t('kidQuizTip'), free: t('kidShare'),
    }[activity];
    if (collection) {
      const label = activity === 'lesson' ? t(resume ? 'resumeLesson' : 'questPlay')
        : activity === 'free' ? t('kidFree') : t(activities[activity]);
      link.href = activity === 'lesson' || activity === 'free'
        ? next ? `#/lesson/${next.id}` : `#/review/${collection.id}?mode=quiz`
        : `#/review/${collection.id}?mode=${activity}`;
      link.replaceChildren(symbol('play'), label);
    }
    status.replaceChildren(h('h2', { id: 'kid-week-heading' }, week.resting ? celebration(week) : t('kidWeek')),
      weekMeter(week), h('p', {}, prompt));
    stamps.replaceChildren(...week.days.map(({ weekday, complete, today }) =>
      h('li', { class: complete ? 'complete' : '', 'aria-current': today ? 'date' : undefined },
        today ? t('today') : name(weekday), dayStamp(complete, today),
        complete ? h('span', { class: 'visually-hidden' }, t('kidChecked')) : null)));
  }
  function wake() { if (!document.hidden) refresh(); }
  document.addEventListener('visibilitychange', wake);
  return { el, refresh, cleanup: () => document.removeEventListener('visibilitychange', wake) };
}
