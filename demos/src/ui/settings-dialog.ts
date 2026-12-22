// Native modal Settings dialog: keeps secondary controls (theme, voices, audio engine, daily goal,
// progress export/import/reset, and Pack Inspector) out of the primary top bar.
import { h } from '../dom';
import { CATALOG } from '../content';
import { t } from '../i18n';
import { settings, updateSettings, type LearnerMode, type Theme, type TtsMode } from '../settings';
import { chime, warmupKokoro } from '../audio';
import { exportProgressJson, importProgressJson, resetProgress } from '../progress';
import { attachLightDismiss, openPackInspector } from './pack-inspector';
import type { VoiceOptionB } from '../../shared/bundle-types.ts';

let activeSettingsDialog: HTMLDialogElement | null = null;

function voiceSelect(id: string, label: string, options: VoiceOptionB[] | undefined, currentId: string, onSelect: (v: string) => void): HTMLElement | null {
  if (!options || options.length <= 1) return null;
  const sel = h('select', {
    id,
    class: 'field-select',
    onchange: (ev: Event) => {
      chime('tap');
      onSelect((ev.target as HTMLSelectElement).value);
    },
  }, ...options.map((o) => h('option', { value: o.id, selected: o.id === currentId ? 'selected' : undefined }, o.label)));
  sel.value = options.some((o) => o.id === currentId) ? currentId : options[0].id;
  return h('div', { class: 'setting-row' }, h('label', { for: id, class: 'setting-label' }, label), sel);
}

export function openSettingsDialog(): void {
  activeSettingsDialog?.close();
  activeSettingsDialog?.remove();
  const st = settings();
  const statusMsg = h('p', { class: 'setting-status', 'aria-live': 'polite' });

  const langBtns = (['en', 'zh'] as const).map((code) =>
    h('button', {
      type: 'button',
      class: `chip ${st.lang === code ? 'on' : ''}`,
      'aria-pressed': String(st.lang === code),
      onclick: () => {
        chime('tap');
        updateSettings({ lang: code });
        dialog.close();
        openSettingsDialog();
      },
    }, code === 'en' ? 'EN' : '中文'),
  );

  const scriptBtns = (['simp', 'trad'] as const).map((code) =>
    h('button', {
      type: 'button',
      class: `chip ${st.script === code ? 'on' : ''}`,
      'aria-pressed': String(st.script === code),
      onclick: () => {
        chime('tap');
        updateSettings({ script: code });
        dialog.close();
        openSettingsDialog();
      },
    }, code === 'simp' ? '简体' : '繁體'),
  );

  const themeBtns = (['system', 'light', 'dark'] as Theme[]).map((mode) => {
    const label = mode === 'system' ? t('themeSystem') : mode === 'light' ? t('themeLight') : t('themeDark');
    return h('button', {
      type: 'button',
      class: `chip ${st.theme === mode ? 'on' : ''}`,
      'aria-pressed': String(st.theme === mode),
      onclick: () => {
        chime('tap');
        updateSettings({ theme: mode });
        themeBtns.forEach((b, idx) => {
          const on = (['system', 'light', 'dark'] as Theme[])[idx] === mode;
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', String(on));
        });
      },
    }, label);
  });

  const learnerBtns = (['standard', 'kid'] as LearnerMode[]).map((mode) => {
    const label = mode === 'kid' ? `🧒 ${t('modeKid')}` : t('modeStandard');
    return h('button', {
      type: 'button',
      class: `chip ${st.learnerMode === mode ? 'on' : ''}`,
      'aria-pressed': String(st.learnerMode === mode),
      onclick: () => {
        chime('tap');
        updateSettings({ learnerMode: mode });
        learnerBtns.forEach((b, idx) => {
          const on = (['standard', 'kid'] as LearnerMode[])[idx] === mode;
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', String(on));
        });
      },
    }, label);
  });

  const goalBtns = [5, 10, 20, 30].map((goal) =>
    h('button', {
      type: 'button',
      class: `chip num ${st.dailyGoal === goal ? 'on' : ''}`,
      'aria-pressed': String(st.dailyGoal === goal),
      onclick: () => {
        chime('tap');
        updateSettings({ dailyGoal: goal });
        goalBtns.forEach((b, idx) => {
          const on = [5, 10, 20, 30][idx] === goal;
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', String(on));
        });
      },
    }, String(goal)),
  );

  const ttsModeId = 'setting-tts-mode';
  const ttsSel = h('select', {
    id: ttsModeId,
    class: 'field-select',
    onchange: (ev: Event) => {
      chime('tap');
      const val = (ev.target as HTMLSelectElement).value as TtsMode;
      if (val === 'kokoro') warmupKokoro();
      updateSettings({ ttsMode: val });
    },
  },
    h('option', { value: 'pack', selected: st.ttsMode === 'pack' ? 'selected' : undefined }, t('ttsPack')),
    h('option', { value: 'live', selected: st.ttsMode === 'live' ? 'selected' : undefined }, t('ttsLive')),
    h('option', { value: 'kokoro', selected: st.ttsMode === 'kokoro' ? 'selected' : undefined }, t('ttsKokoro')),
  );
  ttsSel.value = st.ttsMode;

  const fileInput = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    class: 'visually-hidden',
    'aria-label': t('importProgress'),
    onchange: () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      void f.text().then((txt) => {
        const res = importProgressJson(txt);
        statusMsg.textContent = res.ok ? t('importSuccess') : t('importError');
        statusMsg.className = `setting-status ${res.ok ? 'ok' : 'err'}`;
        if (res.ok) chime('correct');
      });
    },
  });

  let armedReset = false;
  const resetBtn = h('button', {
    type: 'button',
    class: 'btn btn-ghost small',
    onclick: () => {
      if (!armedReset) {
        armedReset = true;
        resetBtn.textContent = t('resetConfirm');
        resetBtn.classList.add('btn-danger-outline');
        return;
      }
      resetProgress();
      dialog.close();
      location.hash = '#/learn';
    },
  }, t('resetProgress'));

  const titleId = 'settings-dialog-title';
  const dialog = h('dialog', { class: 'settings-dialog', 'aria-labelledby': titleId },
    h('div', { class: 'settings-head' },
      h('h1', { id: titleId }, `⚙️ ${t('settingsTitle')}`),
      h('button', {
        type: 'button',
        class: 'icon-close',
        'aria-label': t('close'),
        autofocus: true,
        onclick: () => { chime('tap'); dialog.close(); },
      }, '✕')),
    h('div', { class: 'settings-body' },
      h('section', { class: 'settings-section' },
        h('div', { class: 'setting-row' },
          h('span', { class: 'setting-label' }, t('languageLabel')),
          h('div', { class: 'seg', role: 'group', 'aria-label': t('languageLabel') }, ...langBtns)),
        h('div', { class: 'setting-row' },
          h('span', { class: 'setting-label' }, t('scriptLabel')),
          h('div', { class: 'seg', role: 'group', 'aria-label': t('scriptLabel') }, ...scriptBtns)),
        h('div', { class: 'setting-row' },
          h('span', { class: 'setting-label' }, t('themeLabel')),
          h('div', { class: 'seg', role: 'group', 'aria-label': t('themeLabel') }, ...themeBtns)),
        h('div', { class: 'setting-row' },
          h('span', { class: 'setting-label' }, t('learnerModeLabel')),
          h('div', { class: 'seg', role: 'group', 'aria-label': t('learnerModeLabel') }, ...learnerBtns)),
        h('div', { class: 'setting-row' },
          h('span', { class: 'setting-label' }, t('dailyGoalLabel')),
          h('div', { class: 'seg', role: 'group', 'aria-label': t('dailyGoalLabel') }, ...goalBtns)),
      ),
      h('section', { class: 'settings-section' },
        h('h2', {}, t('audioSection')),
        voiceSelect('setting-voice-en', t('voiceEnLabel'), CATALOG.voices?.en, st.voiceEn, (voiceEn) => updateSettings({ voiceEn })),
        voiceSelect('setting-voice-zh', t('voiceZhLabel'), CATALOG.voices?.zh, st.voiceZh, (voiceZh) => updateSettings({ voiceZh })),
        h('div', { class: 'setting-row' }, h('label', { for: ttsModeId, class: 'setting-label' }, t('ttsModeLabel')), ttsSel),
      ),
      h('section', { class: 'settings-section' },
        h('h2', {}, t('progressSection')),
        h('div', { class: 'settings-actions' },
          h('button', {
            type: 'button',
            class: 'btn btn-secondary small',
            onclick: () => {
              chime('tap');
              const blob = new Blob([exportProgressJson()], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = h('a', { href: url, download: 'etym-si-progress.json' });
              document.body.appendChild(a);
              a.click();
              a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            },
          }, `⬇ ${t('exportProgress')}`),
          h('button', {
            type: 'button',
            class: 'btn btn-secondary small',
            onclick: () => { chime('tap'); fileInput.click(); },
          }, `⬆ ${t('importProgress')}`),
          fileInput,
          resetBtn,
        ),
        statusMsg,
      ),
      h('section', { class: 'settings-section' },
        h('h2', {}, t('diagnosticsSection')),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost small',
          onclick: () => {
            chime('tap');
            dialog.close();
            openPackInspector();
          },
        }, `📦 ${t('openPackInspector')}`),
      ),
    ),
  );

  attachLightDismiss(dialog);
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (activeSettingsDialog === dialog) activeSettingsDialog = null;
  });
  activeSettingsDialog = dialog;
  document.body.appendChild(dialog);
  dialog.showModal();
}
