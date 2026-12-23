// Daily Quests, Forgiving Streak Freeze shield, and Learner Level progress ring widget.
// Uses native <progress class="progress-ring"> with accessible valuetext and CSSOM --value sync.
import { h } from '../dom';
import { t } from '../i18n';
import { habitState, progress, todayKey } from '../progress';
import { evaluateDailyQuests, learnerLevel, MAX_STREAK_FREEZES } from '../quests';
import { settings } from '../settings';

/** Create a semantic circular progress ring backed by native <progress>. */
export function progressRing(pct: number, label: string, centerText: string, size = 54): HTMLElement {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const prog = h('progress', {
    class: 'progress-ring',
    value: String(clamped),
    max: '100',
    'aria-label': label,
    'aria-valuetext': centerText,
    style: { '--value': String(clamped), '--size': `${size}px` },
  });
  return h('div', { class: 'progress-ring-wrapper', style: { '--size': `${size}px` } },
    prog,
    h('span', { class: 'progress-ring-content num', 'aria-hidden': 'true' }, centerText),
  );
}

/** Render the Daily Quests + Streak Freeze + Level summary card for Home and Learn Path sidebar. */
export function dailyQuestsCard(compact = false): HTMLElement {
  const p = progress();
  const today = todayKey();
  const habit = habitState();
  const evald = evaluateDailyQuests(p.daily, habit, settings().dailyGoal, today);
  const lvl = learnerLevel(p.xp);
  const freezeSavedToday = habit.freezeUsedOn === today;

  const questItems = evald.quests.map((q) => {
    const qPct = Math.round((q.current / Math.max(1, q.target)) * 100);
    return h('li', { class: `quest-item${q.done ? ' is-done' : ''}` },
      h('span', { class: 'quest-check', 'aria-hidden': 'true' }, q.done ? '✔' : '○'),
      h('div', { class: 'quest-copy' },
        h('div', { class: 'quest-row-top' },
          h('span', { class: 'quest-label' }, t(q.titleKey)),
          h('span', { class: 'quest-frac num' }, `${q.current}/${q.target}`)),
        h('div', { class: 'quest-bar' },
          h('div', { class: 'quest-bar-fill', style: { width: `${qPct}%` } }))),
    );
  });

  const levelHeader = h('div', { class: 'habit-level-row' },
    progressRing(lvl.pct, `${t('levelLabel')} ${lvl.level}`, `L${lvl.level}`, compact ? 48 : 54),
    h('div', { class: 'habit-level-meta' },
      h('div', { class: 'habit-rank' }, `${t('levelLabel')} ${lvl.level} · ${t(lvl.rankKey)}`),
      h('div', { class: 'habit-xp-sub num' }, `${lvl.xpToNext} ${t('xpToNext')}`),
      h('div', { class: 'freeze-row num' },
        h('span', { class: 'freeze-pill', title: t('streakFreeze') },
          `❄️ ${t('streakFreeze')}: ${habit.freezes}/${MAX_STREAK_FREEZES}`))),
  );

  return h('section', { class: `quests-card${compact ? ' compact' : ''}`, 'aria-label': t('dailyQuests') },
    levelHeader,
    freezeSavedToday ? h('p', { class: 'freeze-notice', role: 'status' }, `❄️ ${t('streakFreezeSaved')}`) : null,
    h('div', { class: 'quests-head' },
      h('h2', {}, `🏆 ${t(settings().learnerMode === 'kid' ? 'kidBonus' : 'dailyQuests')}`),
      h('span', { class: 'quests-count num' }, `${evald.completedCount}/${evald.quests.length}`)),
    h('ul', { class: 'quests-list', role: 'list' }, ...questItems),
    evald.allDone ? h('p', { class: 'quests-done-note' }, `✨ ${t('questAllDone')}`) : null,
  );
}
