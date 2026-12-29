import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Browser } from 'playwright';
import { launchChromium } from '../helpers/browser.ts';
import { startDev, watchPage } from '../helpers/server.ts';

let browser: Browser;
let server: Awaited<ReturnType<typeof startDev>>;
before(async () => {
  server = await startDev();
  browser = await launchChromium();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

test('Review shares the illustrated guide with Home, without an idle loop or offscreen starter', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 712 } });
  const log = await watchPage(page);
  await page.goto(server.url);
  const art = await page.locator('.hero img').getAttribute('src');
  await page.goto(server.url + '#/review');
  const guide = page.locator('.review-empty .mascot');
  await guide.waitFor();
  assert.equal(await guide.locator('use').count(), 1);
  assert.equal(await guide.locator('use').getAttribute('href'), `${art}#gugu`);
  await page.waitForFunction(() => (document.querySelector('.review-empty use') as SVGUseElement)?.getBBox().width > 400);
  // A cross-file SVG reference can have a valid bounding box while missing
  // its paint servers. Check for the face, scarf and cloud in rendered pixels.
  const artPixels = await guide.screenshot({ animations: 'disabled' });
  const palette = await page.evaluate(async png => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let green = 0, red = 0, gold = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      if (g > 160 && g > r + 20 && g > b + 70) green++;
      if (r > 190 && g < 120 && b < 95) red++;
      if (r > 240 && g > 170 && b < 130) gold++;
    }
    return { green, red, gold };
  }, artPixels.toString('base64'));
  assert.ok(palette.green > 500 && palette.red > 100 && palette.gold > 500, JSON.stringify(palette));
  const animations = await guide.evaluate(el => el.getAnimations({ subtree: true }).map(a => a.effect?.getTiming().iterations));
  assert.ok(animations.every(n => n === 1));
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 712 });
    const start = page.locator('.review-empty .btn-primary');
    assert.ok(await start.evaluate(el => el.getBoundingClientRect().bottom < innerHeight - 62), `${width}px`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await guide.waitFor();
  assert.equal(await guide.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
  await page.getByRole('tab', { name: /Weak Spots/ }).click();
  await page.locator('.review-empty .btn-primary').click();
  await page.locator('.flashcard-front').waitFor();
  assert.equal(await page.getByRole('tab', { name: 'Flashcards' }).getAttribute('aria-selected'), 'true');
  await page.locator('header [data-track="standard"]').click();
  await page.locator('.review-page .review-modes').waitFor();
  assert.equal(await guide.isVisible(), false);
  assert.deepEqual(log.problems, []);
  await page.close();
});

test('real picture effects pause with playback, finish without loops and leave the final drawing intact', async () => {
  const page = await browser.newPage();
  await page.goto(server.url);
  await page.locator('.hero').waitFor();
  const result = await page.evaluate(async () => {
    const load = (name: string) => import(`/src/${name}.ts`);
    const [{ Stage }, { Player }, { loadCollection, loadSign, system }, { signSource }] =
      await Promise.all(['engine/stage', 'engine/player', 'content', 'play-source'].map(load));
    const coll = await loadCollection('film-36');

    async function exercise(key: string, selector: string, ms: number) {
      const sign = await loadSign(coll.signs[key]);
      const stage = new Stage(document.body);
      const player = new Player(stage);
      const run = player.play([
        { do: 'place', actor: 'hero', at: [500, 310], size: 250 },
        { do: 'picture', actor: 'hero', pic: sign.key, ms },
        { do: 'ambient', actor: 'hero', motion: 'pulse' },
        { do: 'wait', ms: 400 },
      ], signSource(sign, system(sign.system), { audio: false }));
      await new Promise<void>(resolve => {
        const ready = () => stage.svg.querySelector(selector) ? resolve() : requestAnimationFrame(ready);
        ready();
      });
      player.pause();
      const effects = (stage.svg as SVGSVGElement).getAnimations({ subtree: true });
      const paused = effects.map(effect => effect.playState);
      player.resume();
      await run;
      const remaining = stage.svg.getAnimations({ subtree: true }).length;
      const drawn = (stage.svg.querySelector(selector) as SVGGraphicsElement).getBBox().width;
      const rays = stage.svg.querySelectorAll('.pic-rays').length;
      player.stop();
      stage.svg.remove();
      return { paused, remaining, drawn, rays };
    }

    return {
      water: await exercise('han/水', '.pic-flow', 100),
      sun: await exercise('han/日', '.pic-sunlight', 200),
    };
  });
  for (const [name, sample] of Object.entries(result)) {
    assert.ok(sample.paused.length && sample.paused.every(x => x === 'paused'), `${name}: ${sample.paused.join(',')}`);
    assert.equal(sample.remaining, 0, name);
    assert.ok(sample.drawn > 0, name);
    assert.equal(sample.rays, 0, name);
  }
  await page.close();
});
