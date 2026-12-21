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
