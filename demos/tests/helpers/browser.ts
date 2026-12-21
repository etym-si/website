// Headless Chromium for tests and tools: honors CHROMIUM_PATH, then common system Chrome/Chromium
// installations, else Playwright's bundled browser (used in CI).
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright';

const SYSTEM_BROWSERS = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
];

export function chromiumPath(): string | undefined {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  for (const candidate of SYSTEM_BROWSERS) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

export function launchChromium(args: string[] = []): Promise<Browser> {
  return chromium.launch({ executablePath: chromiumPath(), args });
}
