import type { SignBundle } from '../shared/bundle-types.ts';
import { cancelSpeech, prepareSection, setSpeechSpeed, speakLine } from './audio';
import { signText } from './i18n';
import { settings } from './settings';

/** Reuse the individual sign's recording, not a whole course of pronunciations.
 * A slow range request must never play over the next question or after navigation. */
export function studyAudio(bundle: (key: string) => SignBundle | Promise<SignBundle>) {
  let generation = 0;
  function stop() {
    generation++;
    cancelSpeech();
    setSpeechSpeed(1);
  }
  async function say(key: string, slow = false): Promise<void> {
    if (!settings().sound) return;
    stop();
    const ticket = generation;
    const sign = await bundle(key);
    if (ticket !== generation) return;
    const section = await prepareSection(sign.audio);
    if (ticket !== generation) return;
    if (slow) setSpeechSpeed(0.7);
    try {
      await speakLine(section, sign.clip, signText(sign.text), 'zh');
    } finally {
      if (slow && ticket === generation) setSpeechSpeed(1);
    }
  }
  return { say, stop };
}
