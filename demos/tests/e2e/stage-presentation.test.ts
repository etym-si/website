import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { DEMOS } from '../../tools/paths.ts';
import { launchChromium } from '../helpers/browser.ts';
import { startPreview, watchPage } from '../helpers/server.ts';

let server: Awaited<ReturnType<typeof startPreview>>;
let browser: Browser;

before(async () => {
  server = await startPreview(path.join(DEMOS, 'dist'));
  browser = await launchChromium();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function visit(hash: string, check: (page: Page) => Promise<unknown>) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  const { problems } = await watchPage(page);
  try {
    await page.goto(server.url + hash);
    await page.locator(hash.includes('story') ? '.story-topic:not(:empty)' : '.pick.on').first().waitFor();
    await check(page);
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
}

async function controlBounds(page: Page) {
  const box = await page.locator('.controls').boundingBox();
  assert.ok(box && box.y >= 0 && box.y + box.height <= page.viewportSize()!.height,
    `Controls must fit a short laptop viewport without scrolling: ${JSON.stringify(box)}`);
  return box;
}

// Capture the synchronous response to a tap, even when audio and bundle ranges are cached.
async function start(page: Page, selector: string) {
  const loading = await page.locator(selector).evaluate((control: HTMLButtonElement) => {
    control.click();
    return document.querySelector<HTMLElement>('.stage-box')!.innerText;
  });
  assert.match(loading, /Opening your study materials/);
  await page.locator('.controls > button:first-child', { hasText: 'Pause' }).waitFor();
  assert.doesNotMatch(await page.locator('.stage-box').innerText(), /Opening your study materials/);
}

for (const hash of ['#/story/1', '#/theater/han/马']) {
  test(`${hash}: playback controls fit on a short laptop`, () => visit(hash, controlBounds));

  test(`${hash}: a real preview bridges loading and yields to playback`, () => visit(hash, async (page) => {
    const play = page.locator('.controls button').first();
    const replay = page.locator('.controls button').nth(1);
    await page.locator('.stage-preview svg path').first().waitFor({ state: 'attached', timeout: 5000 });
    assert.ok(await page.locator('.stage-preview svg').first().isVisible());
    assert.match(await play.innerText(), /Play/);
    assert.ok(await replay.isDisabled());
    const before = await controlBounds(page);
    await start(page, hash.includes('story') ? '.controls > button:first-child' : '.start-overlay');
    assert.equal(await page.locator('.start-overlay').count(), 0);
    await page.locator('.caption.show, .tl-station.current').first().waitFor();
    if (hash.includes('story')) await page.locator('.stage-preview:not([hidden]), .stage-svg .actor .glyph').first().waitFor({ state: 'attached' });
    await play.click();
    assert.match(await play.innerText(), /Play/);
    await play.click();
    assert.match(await play.innerText(), /Pause/);
    await page.locator('.stage-svg .actor path').first().waitFor({ state: 'attached' });
    assert.ok(!await page.locator('.stage-preview').isVisible());
    assert.deepEqual(await controlBounds(page), before);
    assert.ok(await replay.isEnabled());
    await start(page, '.controls > button:nth-child(2)');
  }));
}

test('Theater: selecting a sign and inspecting a form keep Play actionable', () => visit('#/theater/han/马', async (page) => {
  await start(page, '.pick[aria-label^="日 "]');
  assert.equal(await page.locator('.info-char').innerText(), '日');
  await page.locator('.tl-btn').last().click();
  const play = page.locator('.controls button').first();
  assert.match(await play.innerText(), /Play/);
  await start(page, '.controls > button:first-child');
  await page.locator('.tl-station.current').first().waitFor();
}));

test('Every Story chapter opens with its own still, without starting playback', () => visit('#/story/1', async (page) => {
  const chapters = page.locator('.story .tab');
  const count = await chapters.count();
  const scenes = new Set<string>();
  for (let i = 0; i < count; i++) {
    if (i > 0) await chapters.nth(i).click();
    await chapters.nth(i).and(page.locator('.on')).waitFor();
    await page.locator('.start-overlay').waitFor();
    const paths = await page.locator('.stage-preview path.g-fill').evaluateAll((nodes) => nodes.map((p) => p.getAttribute('d')).join(''));
    assert.ok(paths, `chapter ${i + 1} needs real opening glyphs`);
    scenes.add(paths);
    assert.equal(await page.locator('.stage-svg .actor').count(), 0);
  }
  assert.equal(scenes.size, count);
}));

test('Returning from writing keeps the paused scene resumable', () => visit('#/theater/han/日', async (page) => {
  await page.locator('.start-overlay').click();
  await page.locator('.stage-svg .actor').first().waitFor({ state: 'attached' });
  await page.locator('.mode-tab').last().click();
  await page.locator('.writing-pad').waitFor();
  await page.locator('.mode-tab').first().click();
  const play = page.locator('.controls > button').first();
  assert.match(await play.innerText(), /Play/);
  await play.click();
  assert.match(await play.innerText(), /Pause/);
}));
