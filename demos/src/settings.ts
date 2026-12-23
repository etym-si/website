// User settings (UI language, character script, sound, narrator voices, theme, and daily goal).
// Persisted locally; validated on load.
import { kidPreferences, type KidGoal } from './kid-week';

export type Lang = 'en' | 'zh';
export type Script = 'simp' | 'trad';
export type TtsMode = 'pack' | 'live' | 'kokoro';
export type Theme = 'system' | 'light' | 'dark';
export type LearnerMode = 'standard' | 'kid';

export interface Settings {
  lang: Lang;
  script: Script;
  sound: boolean;
  voiceEn: string;
  voiceZh: string;
  liveTts: boolean;
  ttsMode: TtsMode;
  theme: Theme;
  dailyGoal: number;
  kidGoal: KidGoal;
  weekStart: number;
  learnerMode: LearnerMode;
}

const KEY = 'etymsi.settings.v1';
const VALID_VOICE = /^[a-z][a-z0-9-]{1,31}$/;
const VALID_GOALS = new Set([5, 10, 20, 30]);

const DEFAULTS: Settings = {
  lang: 'en',
  script: 'simp',
  sound: true,
  voiceEn: 'narr-en-ava',
  voiceZh: 'zh',
  liveTts: false,
  ttsMode: 'pack',
  theme: 'system',
  dailyGoal: 10,
  ...kidPreferences(undefined, undefined),
  learnerMode: 'standard',
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    // Offer the game on first arrival. Existing preferences and shared lesson links retain their format.
    if (!raw) return { ...DEFAULTS, learnerMode: /^#?\/?$/.test(location.hash) ? 'kid' : 'standard' };
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return { ...DEFAULTS };
    const o = v as Record<string, unknown>;
    const ttsMode: TtsMode =
      o.ttsMode === 'kokoro' || o.ttsMode === 'live' || o.ttsMode === 'pack'
        ? o.ttsMode
        : o.liveTts === true
          ? 'live'
          : 'pack';
    const theme: Theme = o.theme === 'light' || o.theme === 'dark' || o.theme === 'system' ? o.theme : 'system';
    const dailyGoal = typeof o.dailyGoal === 'number' && VALID_GOALS.has(o.dailyGoal) ? o.dailyGoal : DEFAULTS.dailyGoal;
    const learnerMode: LearnerMode = o.learnerMode === 'kid' ? 'kid' : 'standard';
    return {
      lang: o.lang === 'zh' ? 'zh' : 'en',
      script: o.script === 'trad' ? 'trad' : 'simp',
      sound: typeof o.sound === 'boolean' ? o.sound : true,
      voiceEn: typeof o.voiceEn === 'string' && VALID_VOICE.test(o.voiceEn) ? o.voiceEn : DEFAULTS.voiceEn,
      voiceZh: typeof o.voiceZh === 'string' && VALID_VOICE.test(o.voiceZh) ? o.voiceZh : DEFAULTS.voiceZh,
      liveTts: ttsMode === 'live',
      ttsMode,
      theme,
      dailyGoal,
      ...kidPreferences(o.kidGoal, o.weekStart),
      learnerMode,
    };
  } catch {
    return { ...DEFAULTS }; // corrupted/blocked storage: fall back safely
  }
}

let current: Settings = load();
const listeners = new Set<(s: Settings) => void>();

export function settings(): Settings {
  return current;
}

export function isDarkEffective(): boolean {
  if (current.theme === 'dark') return true;
  if (current.theme === 'light') return false;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

function applyDocumentAttrs(s: Settings): void {
  const root = document.documentElement;
  root.lang = s.lang === 'en' ? 'en' : s.script === 'trad' ? 'zh-Hant' : 'zh-Hans';
  root.dataset.learner = s.learnerMode;
  if (s.theme === 'system') {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = s.theme;
  }
}

export function updateSettings(patch: Partial<Settings>): void {
  const next = { ...current, ...patch };
  if (patch.ttsMode !== undefined) {
    next.liveTts = patch.ttsMode === 'live';
  } else if (patch.liveTts !== undefined) {
    next.ttsMode = patch.liveTts ? 'live' : 'pack';
  }
  if (patch.dailyGoal !== undefined && !VALID_GOALS.has(patch.dailyGoal)) {
    next.dailyGoal = DEFAULTS.dailyGoal;
  }
  Object.assign(next, kidPreferences(next.kidGoal, next.weekStart));
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* storage unavailable (private mode): keep in memory */
  }
  applyDocumentAttrs(current);
  listeners.forEach((fn) => fn(current));
}

export function onSettingsChange(fn: (s: Settings) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
