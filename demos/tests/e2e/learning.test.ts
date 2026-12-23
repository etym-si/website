// End-to-end learning platform regression suite: real production build, zero mocks.
// Verifies search, Character Explorer (components, family, evolution strip, writing pad),
// unlocked units + Unit Guidebook, non-ancient lessons (妈/爸), Spaced Review Studio,
// Settings/dark mode, and mobile responsive zero-overflow layout.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { DEMOS } from '../../tools/paths.ts';
import { launchChromium } from '../helpers/browser.ts';
import { startTheater } from '../helpers/player.ts';
import { startPreview, watchPage } from '../helpers/server.ts';

const DIST = path.join(DEMOS, 'dist');
let server: { url: string; close: () => Promise<void> };
let browser: Browser;

before(async () => {
  if (!existsSync(path.join(DIST, 'index.html'))) throw new Error('run npm run build before npm run test:e2e');
  server = await startPreview(DIST);
  browser = await launchChromium(['--autoplay-policy=no-user-gesture-required']);
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function visit(
  hash: string,
  act: (page: Page) => Promise<void>,
  viewport = { width: 1366, height: 900 },
): Promise<void> {
  const page = await browser.newPage({ viewport });
  const w = await watchPage(page);
  await page.goto(server.url + hash);
  await act(page);
  await page.close();
  assert.deepEqual(w.problems, [], `${hash}\n${w.problems.join('\n')}`);
}

test('home quick search finds characters by tone-free pinyin and English meaning', async () => {
  await visit('#/', async (p) => {
    const input = p.locator('#home-char-search');
    await input.waitFor();
    await input.fill('mother');
    await p.locator('.search-hit', { hasText: '妈' }).first().waitFor({ timeout: 10000 });
    await input.fill('ma3');
    await p.locator('.search-hit', { hasText: '马' }).first().waitFor({ timeout: 10000 });
    await p.locator('.search-hit', { hasText: '马' }).first().click();
    await p.locator('.info-char', { hasText: '马' }).waitFor({ timeout: 15000 });
  });
});

test('Character Explorer displays component breakdown, character family, clickable evolution strip, and writing pad', async () => {
  await visit('#/theater/han/%E5%A5%BD', async (p) => {
    await startTheater(p);
    await p.locator('.parts-box .part-chip', { hasText: '女' }).waitFor({ timeout: 15000 });
    await p.locator('.parts-box .part-chip', { hasText: '子' }).waitFor({ timeout: 15000 });
    // Click an evolution strip stage to jump directly to it
    await p.locator('.evo-card[data-stage="seal"]').click();
    await p.locator('.tl-station[data-stage="seal"].current').waitFor({ timeout: 5000 });
    // Switch to Write & Trace tab
    await p.locator('.mode-tab', { hasText: 'Write' }).click();
    await p.locator('.writing-pad .trace-box svg').waitFor({ timeout: 5000 });
    // Click component 女 to jump to its character page and inspect its Character Family
    await p.locator('.parts-box .part-chip.linked', { hasText: '女' }).click();
    await p.locator('.info-char', { hasText: '女' }).waitFor({ timeout: 15000 });
    await p.locator('.family-box .family-chip', { hasText: '好' }).waitFor({ timeout: 10000 });
  });
});

test('all film-36 units are unlocked and Unit Guidebook modal opens cleanly', async () => {
  await visit('#/learn/film-36', async (p) => {
    await p.locator('.unit').nth(5).waitFor({ timeout: 10000 });
    assert.equal(await p.locator('.unit.locked').count(), 0, 'no locked units remain');
    assert.equal(await p.locator('.node.current').count(), 1, 'exactly one recommended current node');
    await p.locator('.guidebook-btn').first().click();
    await p.locator('dialog.guide-dialog[open]').waitFor({ timeout: 5000 });
    assert.equal(await p.locator('.guide-row').count(), 6);
    await p.locator('dialog.guide-dialog .icon-close').click();
    await p.locator('dialog.guide-dialog[open]').waitFor({ state: 'detached', timeout: 3000 });
  });
});

test('a lesson on modern journey:[] characters (爸 & 妈) fits above the fold, avoids broken ancient forms, and gives comparative retry feedback on mistakes', async () => {
  await visit('#/lesson/first-500/u41-l1', async (p) => {
    // Wait for first meet screen (爸) and ensure the card is not covered by the fixed footer
    await p.locator('.meet-card').waitFor({ timeout: 20000 });
    await p.locator('.meet-card .parts-eq').waitFor({ timeout: 5000 });
    const cardBox = (await p.locator('.meet-card').boundingBox())!;
    const footerBox = (await p.locator('.lesson-footer').boundingBox())!;
    assert.ok(cardBox.y + cardBox.height <= footerBox.y + 4, `meet card overlaps footer (${cardBox.y + cardBox.height} > ${footerBox.y})`);

    await p.locator('.lesson-footer button:not([disabled])').click({ timeout: 15000 });
    // Next exercise must NOT be an ancient glyph quiz since 爸 has journey: []
    await p.locator('.choices').waitFor({ timeout: 10000 });
    assert.equal(await p.locator('.ink-card').count(), 0, 'must not show ancient ink card for journey:[] sign');

    // Pick a WRONG answer intentionally to verify comparative feedback + retry re-queue
    const answer = await p.locator('.choices').getAttribute('data-answer');
    const wrongChoice = p.locator('.choice').filter({ hasNotText: answer ?? '' }).first();
    await wrongChoice.click();
    await p.locator('.lesson-footer.bad .fb-detail').waitFor({ timeout: 5000 });
    await p.locator('.lesson-footer.bad .fb-compare').waitFor({ timeout: 5000 });
    await p.locator('.lesson-footer button:not([disabled])').click();
  });
});

test('Spaced Review Studio flashcards, quiz, Match Game, and smart default course work and persist across reloads', async () => {
  await visit('#/review/film-36', async (p) => {
    // Fresh user gets starter session CTA
    await p.locator('.review-empty button.btn-primary').click({ timeout: 10000 });
    await p.locator('.flashcard-front').waitFor({ timeout: 10000 });
    const revealBtn = p.locator('.review-stage button.btn-primary');
    await revealBtn.click(); // reveal
    await p.locator('.rate-row .rate-good').waitFor({ timeout: 5000 });
    assert.equal(await revealBtn.isVisible(), false, 'reveal button must be hidden after flipping flashcard');
    await p.locator('.rate-row .rate-good').click();
    // Learned count updates to at least 1
    await p.waitForTimeout(300);
    const learned = await p.locator('.review-kpi').nth(2).locator('.review-kpi-num').textContent();
    assert.match(learned ?? '', /^[1-9]\d*\/36$/);

    // Switch to Recall Quiz mode
    await p.locator('.review-modes [role="tab"]', { hasText: 'Quiz' }).click();
    await p.locator('.review-stage .choices').waitFor({ timeout: 10000 });

    // Switch to Match Game mode and match all pairs in the round
    await p.locator('.review-modes [role="tab"]', { hasText: 'Match' }).click();
    await p.locator('.review-stage .match-card.modern').first().waitFor({ timeout: 10000 });
    const keys = await p.locator('.review-stage .match-card.modern').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.c ?? ''));
    assert.ok(keys.length >= 2, 'Match Game renders at least 2 pairs');
    for (const k of keys) {
      await p.locator(`.review-stage .match-card.modern[data-c="${k}"]`).click();
      await p.locator(`.review-stage .match-card.meaning[data-c="${k}"]`).click();
    }
    await p.waitForTimeout(300);
    assert.equal(await p.locator('.review-stage .match-card.right').count(), keys.length * 2);

    // Persistence check across full reload
    await p.reload();
    await p.locator('.review-kpi').nth(2).waitFor({ timeout: 10000 });
    const persisted = await p.locator('.review-kpi').nth(2).locator('.review-kpi-num').textContent();
    assert.match(persisted ?? '', /^[1-9]\d*\/36$/);
  });
});

test('adding a first-500-only character to deck makes #/review automatically select My First 500 Characters', async () => {
  await visit('#/theater/han/%E7%88%B8', async (p) => {
    await startTheater(p);
    await p.locator('.info-actions button', { hasText: 'Add to review deck' }).click({ timeout: 15000 });
    await p.locator('.info-actions button', { hasText: 'In review deck' }).waitFor({ timeout: 5000 });
    assert.equal(await p.locator('.nav-list .nav-badge').textContent({ timeout: 2000 }), '1');
    assert.equal(await p.locator('.mobile-tab-badge').textContent({ timeout: 2000 }), '1');
    await p.locator('.info-actions button', { hasText: 'In review deck' }).click();
    assert.equal(await p.locator('.nav-badge, .mobile-tab-badge').count(), 0);
    await p.locator('.info-actions button', { hasText: 'Add to review deck' }).click();
    await p.goto(`${server.url}#/review`);
    await p.locator('.tabs .tab.on', { hasText: '500' }).waitFor({ timeout: 10000 });
  });
});

test('Settings dialog switches theme to dark mode and mobile viewport has clean header, bottom tab bar, and zero overflow', async () => {
  await visit('#/', async (p) => {
    // Verify brand and right controls do not overlap and chips do not wrap vertically
    const layout = await p.evaluate(() => {
      const brand = document.querySelector('.brand')!.getBoundingClientRect();
      const right = document.querySelector('.topbar-right')!.getBoundingClientRect();
      const chips = [...document.querySelectorAll('.topbar .chip')].map((el) => el.getBoundingClientRect().height);
      const tabbar = document.querySelector('.mobile-tabbar')!.getBoundingClientRect();
      const tabs = document.querySelectorAll('.mobile-tabbar .mobile-tab').length;
      const mascot = document.querySelector('.hero-mascot .mascot')!.getBoundingClientRect();
      return {
        brandRight: brand.right,
        rightLeft: right.left,
        maxChipHeight: Math.max(...chips),
        tabbarHeight: tabbar.height,
        tabs,
        mascotWidth: mascot.width,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    assert.ok(layout.brandRight <= layout.rightLeft + 1, `brand overlaps right controls: ${JSON.stringify(layout)}`);
    assert.ok(layout.maxChipHeight <= 44, `topbar chip wrapped vertically: ${layout.maxChipHeight}px`);
    assert.ok(layout.tabbarHeight >= 48 && layout.tabs === 5, `mobile tab bar not visible: ${JSON.stringify(layout)}`);
    assert.ok(layout.mascotWidth >= 80, `mascot shrank on mobile: ${layout.mascotWidth}px`);
    assert.ok(layout.overflow <= 2, `mobile horizontal overflow detected: ${layout.overflow}px`);

    await p.locator('.settings-btn').click();
    await p.locator('dialog.settings-dialog[open]').waitFor({ timeout: 5000 });
    await p.locator('dialog.settings-dialog button', { hasText: 'Dark' }).click();
    const theme = await p.evaluate(() => document.documentElement.dataset.theme);
    assert.equal(theme, 'dark');
    await p.locator('dialog.settings-dialog .icon-close').click();
  }, { width: 390, height: 844 });
});

test('worked example opens a real beginner lesson and keyboard activation stays on the selected control', async () => {
  await visit('#/', async (p) => {
    await p.locator('.sample-line .reading-example').waitFor();
    assert.match(await p.locator('.sample-line').innerText(), /watch the sunrise/);
    await p.locator('.hero a[href="#/lesson/film-36/u1-l1"]').click();
    await p.locator('.meet-card').waitFor();
    assert.ok(await p.locator('.lesson-footer button').isEnabled());
    const summary = p.locator('.meet-card details:not(.tone-guide) summary');
    await summary.press('Enter');
    assert.ok(await p.locator('.meet-card details[open]').isVisible());
    await p.locator('.a-row').last().scrollIntoViewIfNeeded();
    const row = (await p.locator('.a-row').last().boundingBox())!;
    const footer = (await p.locator('.lesson-footer').boundingBox())!;
    assert.ok(row.y + row.height <= footer.y + 1);
  });
});

test('mobile: learn both readings, recover a tone error, finish using transcript, return to course and review', async () => {
  await visit('#/lesson/first-500/u1-l1', async (p) => {
    const readings: string[] = [];
    const phrases: string[] = [];
    let heard = false;
    let matched = false;
    const cont = p.locator('.lesson-footer button');
    await p.locator('.meet-card').waitFor();
    for (let i = 0; i < 20 && !await p.locator('.results').count(); i++) {
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, `overflow ${overflow} at ${await p.locator('.prompt').innerText()}`);
      if (await p.locator('.meet-card').count()) {
        assert.ok(await p.locator('.meet-card .reading-unit.target').isVisible());
        assert.match(await p.locator('.meet-info > .tone-note').innerText(), /Tone [24]/);
      } else if (await p.locator('.match').count()) {
        assert.equal(await p.locator('.match-card.modern').count(), 2);
        for (const char of ['人', '大']) {
          await p.locator(`.ancient[data-c="han/${char}"]`).click();
          await p.locator(`.modern[data-c="han/${char}"]`).click();
        }
        matched = true;
      } else if (await p.locator('.order').count()) {
        assert.equal(await p.locator('.order-card:not([aria-label])').count(), 0);
        for (let j = 0; j < await p.locator('.order-card').count(); j++) await p.locator(`.order-card[data-i="${j}"]`).click();
      } else if (await p.locator('.writing-pad').count()) {
        await p.getByText('Skip writing', { exact: false }).click();
        assert.match(await p.locator('.fb-headline').innerText(), /Writing skipped/);
      } else if (await p.locator('.recall-form').count()) {
        const glyph = await p.locator('.prompt-big-char').innerText();
        const input = p.locator('#reading-answer');
        assert.equal(await p.locator('.choice').first().isVisible(), false);
        await input.fill(readings.length === 0 ? 'ren3' : glyph === '人' ? 'ren2' : 'dà');
        await input.press('Enter');
        if (!readings.length) {
          assert.match(await p.locator('.lesson-footer.bad').innerText(), /Tone 2/);
          assert.match(await p.locator('.fb-compare').innerText(), /ren3/);
          readings.push(glyph);
          await p.reload();
          await p.locator('.lesson-body .prompt').waitFor();
          continue;
        }
        readings.push(glyph);
      } else {
        if (await p.locator('.audio-alternative').count()) {
          await p.locator('.audio-alternative summary').click();
          assert.equal(await p.locator('.audio-alternative strong').innerText(), 'dà');
          heard = true;
        }
        const answer = await p.locator('.choices').getAttribute('data-answer');
        assert.ok(answer);
        const context = await p.locator('.reading-test').count();
        if (context) {
          assert.equal(await p.locator('.reading-test .target span[lang]').innerText(), '□');
          phrases.push(answer);
        }
        await p.getByText(answer, { exact: true }).and(p.locator('.choice span')).click();
        if (context) assert.equal(await p.locator('.lesson-footer .target span[lang]').innerText(), answer);
      }
      await cont.click();
    }
    assert.ok(heard && matched);
    assert.deepEqual(readings, ['人', '大', '人']);
    assert.deepEqual(phrases, ['人', '大']);
    assert.equal(await p.locator('.study-recap li').count(), 2);
    assert.match(await p.locator('.study-recap li').first().innerText(), /Needed another try/);
    assert.match(await p.locator('.study-recap li').last().innerText(), /First try/);
    await p.goto(server.url);
    await p.reload();
    await p.locator('.hero a[href="#/lesson/first-500/u1-l2"]').waitFor();
    await p.goto(server.url + '#/review/first-500/reading');
    await p.locator('.reading-test').waitFor();
    assert.equal(await p.locator('.review-kpi').nth(1).locator('.review-kpi-num').innerText(), '1');
    await p.getByRole('tab', { name: /Type pinyin/ }).click();
    await p.locator('.recall-form details:not(.tone-guide) summary').click();
    await p.locator('.choice').first().click();
    assert.ok(await p.locator('#reading-answer').isDisabled());
    assert.ok(await p.locator('.review-feedback .reading-example').isVisible());
  }, { width: 360, height: 740 });
});

test('review opens with an unseen passage, optional pinyin and feedback in the chosen script', async () => {
  await visit('#/lesson/film-36/u1-review', async (p) => {
    await p.locator('.passage').waitFor();
    assert.match(await p.locator('.passage').innerText(), /山上有树林，林里有鸟。/);
    assert.equal(await p.locator('.passage rt').count(), 0);
    assert.equal(await p.getByText(/There are woods/).count(), 0);
    await p.getByRole('checkbox', { name: 'Show pinyin' }).check();
    assert.equal(await p.locator('.passage rt').last().innerText(), 'niǎo');
    await p.getByRole('button', { name: '鸟', exact: true }).click();
    assert.match(await p.locator('.lesson-footer.good').innerText(), /birds in the woods/);
    await p.goto(server.url);
    await p.getByRole('button', { name: '繁體' }).click();
    await p.getByRole('button', { name: '中文' }).click();
    await p.goto(server.url + '#/lesson/film-36/u1-review');
    await p.getByRole('button', { name: '重新開始' }).click();
    await p.getByRole('button', { name: '鳥', exact: true }).waitFor();
    assert.match(await p.locator('.passage').innerText(), /樹林裡有什麼動物/);
  });
});

test('reduced-motion preview and short screens retain a visible glyph, tone help, and an unobscured timeline', async () => {
  await visit('#/', async (p) => {
    await p.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await p.reload();
    await p.locator('.teaser .glyph.shown').waitFor();
    await p.locator('.hero a[href="#/lesson/film-36/u1-l1"]').click();
    await p.locator('.meet-card').waitFor();
    await p.locator('.meet-card .tone-guide summary').click();
    assert.equal(await p.locator('.tone-guide li').count(), 5);
    await p.locator('.meet-card .tone-guide summary').click();
    await p.evaluate(() => window.scrollTo(0, 0));
    const bar = (await p.locator('.lesson-footer').boundingBox())!;
    const track = (await p.locator('.tl-track').boundingBox())!;
    assert.ok(track.y + track.height <= bar.y, `timeline at ${track.y + track.height}, actions at ${bar.y}`);
  }, { width: 1280, height: 712 });
});

test('leaving after a miss resumes the next task, keeps the retry and allows starting over', async () => {
  await visit('#/lesson/first-500/u1-l1', async (p) => {
    await p.locator('.lesson-footer button').click();
    await p.locator('.choice').filter({ hasNotText: '人' }).first().click();
    await p.locator('.lesson-footer.bad').waitFor();
    await p.locator('.quit').click();
    await p.locator('.path-overview').waitFor();
    await p.goto(server.url);
    const resume = p.getByRole('link', { name: /Resume lesson/ });
    await resume.waitFor({ timeout: 5000 });
    await resume.click();
    await p.locator('.meet-char').waitFor();
    assert.equal(await p.locator('.meet-char').innerText(), '大');
    await p.reload();
    assert.equal(await p.locator('.meet-char').innerText(), '大');
    await p.getByRole('button', { name: 'Start over' }).click();
    await p.locator('.meet-char', { hasText: '人' }).waitFor();
    assert.match(await p.locator('.lesson-step-count').innerText(), /^1 \//);
  });
});

test('opening the tone guide does not allow a shortcut to submit a hidden answer', async () => {
  await visit('#/review/film-36/pinyin', async (p) => {
    await p.locator('.recall-form .tone-guide summary').click();
    await p.keyboard.press('1');
    assert.equal(await p.locator('#reading-answer').isEnabled(), true);
    assert.equal(await p.locator('.review-feedback').isVisible(), false);
    await p.locator('.recall-form details:not(.tone-guide) summary').click();
    await p.keyboard.press('1');
    assert.equal(await p.locator('.review-feedback').isVisible(), true);
  });
});

test('Kids finish short tone practice without counting partial or repeated rounds as extra days', async () => {
  await visit('#/', async p => {
    for (const earned of [0, 1]) {
      await p.locator('.play-tile[href$="mode=tones"]').click();
      for (let i = 1; i <= 4; i++) {
        await p.locator('.tone-choice:enabled').first().waitFor();
        assert.equal(await p.locator('.lesson-step-count').innerText(), `${i} / 4`);
        const answer = await p.locator('.tone-choices').getAttribute('data-answer');
        assert.ok(answer);
        await p.locator('.tone-choice', { hasText: answer }).first().click();
        assert.equal(await p.locator('.today-card progress').getAttribute('value'), String(earned));
        await p.locator('.review-feedback button.btn-primary').click();
      }
      await p.getByRole('link', { name: 'Finish for today' }).click();
      assert.equal(await p.locator('.kid-week progress').getAttribute('value'), '1');
      assert.equal(await p.locator('.kid-week .complete').count(), 1);
    }
  });
});

test('Kids artwork scales on dense screens: vector cover, stickers and trail, at least 2x painted tiles', async () => {
  const p = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });
  const watch = await watchPage(p);
  try {
    await p.goto(server.url);
    await p.locator('.sky-word').first().waitFor();
    assert.equal(await p.locator('.day-stamp svg').count(), 7);
    assert.equal(await p.locator('.play-tile img').count(), 5);
    for (const width of [320, 390, 680, 768, 880, 1440, 2560]) {
      await p.setViewportSize({ width, height: 900 });
      const cover = await p.locator('.hero img').evaluate(async (img: HTMLImageElement) => {
        await img.decode();
        return img.currentSrc;
      });
      assert.match(cover, /\.svg$/, `vector cover at ${width}px`);
      const blurry = await p.locator('.play-tile img').evaluateAll(async (tiles: HTMLImageElement[]) => {
        await Promise.all(tiles.map(img => img.decode()));
        return tiles.filter(img => img.naturalWidth < img.width * devicePixelRatio || img.naturalHeight < img.height * devicePixelRatio)
          .map(img => img.currentSrc);
      });
      assert.deepEqual(blurry, [], `painted tiles at ${width}px`);
    }
    for (const selector of ['.album-btn .collectible', '.unit .nodes']) {
      if (selector === '.unit .nodes') await p.locator('.hero a[href^="#/learn/"]').click();
      const src = await p.locator(selector).first().evaluate(async el => {
        const background = getComputedStyle(el).backgroundImage;
        const image = new Image();
        image.src = background.slice(5, -2);
        await image.decode();
        return background;
      });
      assert.match(src, /\.svg"\)/);
    }
    assert.deepEqual(watch.problems, []);
  } finally { await p.close(); }
});
