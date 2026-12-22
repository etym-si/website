// End-to-end regression suite for Kid-Friendly guided mode, visual Pitch-Contour Tone Trainer,
// Tactile Phrase Builder, Radical Detective, Daily Quests & Streak Freeze, Path Review Decay,
// Unit Mastery Rings, Unit Mini-Reader, and Quick Placement Check. Zero mocks, real production build.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { DEMOS } from '../../tools/paths.ts';
import { launchChromium } from '../helpers/browser.ts';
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

test('Kid-friendly mode runs visual pitch-contour Tone Picker, Phrase Tile Builder, and traces both characters', async () => {
  await visit('#/', async (p) => {
    await p.getByRole('button', { name: /Kid-friendly/ }).click();
    assert.equal(await p.evaluate(() => document.documentElement.dataset.learner), 'kid');

    await p.goto(`${server.url}#/lesson/first-500/u1-l1`);
    await p.locator('.meet-card .tone-svg').first().waitFor({ timeout: 15000 });

    let sawTonePick = false;
    let sawPhraseBuild = false;
    let traceCount = 0;
    const cont = p.locator('.lesson-footer button:not([disabled])');

    for (let step = 0; step < 24 && !await p.locator('.results').count(); step++) {
      if (await p.locator('.meet-card').count()) {
        // Proceed from introduction card
      } else if (await p.locator('.tone-choices').count()) {
        sawTonePick = true;
        assert.equal(await p.locator('.tone-choices .tone-svg').count(), 4);
        const ans = await p.locator('.tone-choices').getAttribute('data-answer');
        assert.ok(ans);
        await p.locator('.tone-choice', { hasText: ans }).first().click();
      } else if (await p.locator('.phrase-builder').count()) {
        sawPhraseBuild = true;
        const expected = await p.locator('.phrase-builder').getAttribute('data-expected');
        assert.ok(expected && expected.length >= 2);
        for (const ch of [...expected]) {
          await p.locator('.phrase-bank .phrase-tile:not([disabled])', { hasText: ch }).first().click();
        }
        await p.locator('.phrase-actions button.btn-primary:not([disabled])').click();
      } else if (await p.locator('.match').count()) {
        for (const char of ['人', '大']) {
          await p.locator(`.ancient[data-c="han/${char}"]`).click();
          await p.locator(`.modern[data-c="han/${char}"]`).click();
        }
      } else if (await p.locator('.writing-pad').count()) {
        traceCount++;
        await p.getByText('Skip writing', { exact: false }).click();
      } else {
        const answer = await p.locator('.choices').getAttribute('data-answer');
        assert.ok(answer);
        await p.locator('.choice span', { hasText: new RegExp(`^${answer}$`) }).first().click();
      }
      await cont.click({ timeout: 15000 });
    }

    assert.ok(await p.locator('.results').isVisible(), 'reached lesson results');
    assert.equal(sawTonePick, true, 'kid mode included visual pitch-contour Tone Picker');
    assert.equal(sawPhraseBuild, true, 'kid mode included tactile Phrase Tile Builder');
    assert.equal(traceCount, 2, 'kid mode offered guided tracing for both characters');

    // Return to Home and verify Daily Quests + Streak Freeze card is visible with updated progress
    await p.goto(server.url);
    await p.locator('.quests-card').waitFor({ timeout: 10000 });
    assert.ok(await p.locator('.quests-card .quest-item.is-done').count() >= 1, 'completed lesson quest marked done');
    assert.ok(await p.locator('.quests-card progress.progress-ring').isVisible(), 'native progress ring rendered');
  });
});

test('Learn Path shows Unit Mastery Rings, overdue Needs Review badges, and opens interactive Unit Mini-Reader', async () => {
  await visit('#/learn/film-36', async (p) => {
    // Seed a completed lesson whose character SRS card is overdue in localStorage
    await p.evaluate(() => {
      const overdue = Date.now() - 86_400_000;
      localStorage.setItem('etymsi.progress.v3', JSON.stringify({
        v: 3,
        xp: 45,
        streak: 3,
        lastDay: '2026-12-21',
        done: { 'film-36/u1-l1': 3 },
        stickers: ['han/日', 'han/山'],
        cards: {
          'han/日': { box: 1, ease: 2.5, intervalDays: 1, dueAt: overdue, seen: 2, correct: 2, lapses: 0, lastReviewedAt: overdue },
          'han/山': { box: 1, ease: 2.5, intervalDays: 1, dueAt: overdue + 86_400_000 * 5, seen: 2, correct: 2, lapses: 0, lastReviewedAt: overdue },
        },
        daily: { date: '2026-12-21', reviewed: 3, learned: 2 },
      }));
    });
    await p.reload();
    await p.locator('.unit-banner progress.progress-ring').first().waitFor({ timeout: 10000 });
    assert.equal(await p.locator('.node.needs-review').count(), 1, 'completed overdue node shows Needs Review decay');
    assert.equal(await p.locator('.node.current').count(), 1, 'exactly one current node remains');

    // Open Unit Mini-Reader ("Read story") and inspect a highlighted unit character
    await p.locator('.unit-banner button', { hasText: 'Read story' }).first().click();
    await p.locator('dialog.reader-dialog[open]').waitFor({ timeout: 5000 });
    assert.ok((await p.locator('.reader-char-btn.is-unit').count()) >= 1, 'highlights unit characters inside passage');
    await p.locator('.reader-char-btn.is-unit').first().click();
    await p.locator('.reader-spotlight .reader-spot-char').waitFor({ timeout: 5000 });
    await p.getByLabel('Show English meaning').check();
    assert.equal(await p.locator('.reader-en').isVisible(), true);
    await p.locator('dialog.reader-dialog .icon-close').click();
    await p.locator('dialog.reader-dialog[open]').waitFor({ state: 'detached', timeout: 3000 });
  });
});

test('Review Studio Tone Trainer, Phrase Builder, and Radical Detective work end-to-end', async () => {
  await visit('#/review/first-500?mode=tones', async (p) => {
    await p.locator('.tone-choices .tone-svg').first().waitFor({ timeout: 15000 });
    const ans = await p.locator('.tone-choices').getAttribute('data-answer');
    assert.ok(ans);
    await p.locator('.tone-choice', { hasText: ans }).first().click();
    await p.locator('.review-feedback').waitFor({ timeout: 5000 });

    // Switch to Phrase Builder tab and construct the phrase from tiles
    await p.locator('.review-modes [role="tab"]', { hasText: 'Phrase Builder' }).click();
    await p.locator('.phrase-builder').waitFor({ timeout: 15000 });
    const expected = await p.locator('.phrase-builder').getAttribute('data-expected');
    assert.ok(expected && expected.length >= 2);
    for (const ch of [...expected]) {
      await p.locator('.phrase-bank .phrase-tile:not([disabled])', { hasText: ch }).first().click();
    }
    await p.locator('.phrase-actions button.btn-primary:not([disabled])').click();
    await p.locator('.review-feedback').waitFor({ timeout: 5000 });

    // Switch to Radical Detective tab, select all target tiles, and verify component formulas appear
    await p.locator('.review-modes [role="tab"]', { hasText: 'Radical Detective' }).click();
    await p.locator('.component-grid').waitFor({ timeout: 15000 });
    const targets = (await p.locator('.component-grid').getAttribute('data-targets'))?.split(',').filter(Boolean) ?? [];
    assert.ok(targets.length >= 2);
    for (const key of targets) {
      await p.locator(`.comp-tile[data-sign="${key}"]`).click();
    }
    await p.locator('.comp-spotter .phrase-actions button.btn-primary:not([disabled])').click();
    await p.locator('.review-feedback').waitFor({ timeout: 5000 });
    assert.ok((await p.locator('.comp-tile .comp-formula').count()) >= targets.length, 'reveals component formulas on check');
  });
});

test('Quick Level Check modal completes 5 questions and navigates to recommended starting lesson', async () => {
  await visit('#/', async (p) => {
    await p.getByRole('button', { name: /Quick level check/ }).click();
    await p.locator('dialog.placement-dialog[open]').waitFor({ timeout: 5000 });
    for (let i = 0; i < 5; i++) {
      const answer = await p.locator('dialog.placement-dialog .choices').getAttribute('data-answer');
      assert.ok(answer);
      if (i < 3) {
        await p.locator('dialog.placement-dialog .choice', { hasText: answer }).first().click();
      } else {
        await p.locator('dialog.placement-dialog button', { hasText: /don’t know/ }).click();
      }
    }
    await p.locator('.placement-result .placement-score').waitFor({ timeout: 5000 });
    assert.match(await p.locator('.placement-score').innerText(), /3 \/ 5/);
    await p.locator('.placement-result button.btn-primary').click();
    await p.locator('.lesson-top').waitFor({ timeout: 15000 });
  });
});

test('mobile dark mode renders Phrase Builder and Learn Path with zero horizontal overflow', async () => {
  await visit('#/review/first-500?mode=phrases', async (p) => {
    await p.emulateMedia({ colorScheme: 'dark' });
    await p.locator('.phrase-builder').waitFor({ timeout: 15000 });
    const overflow1 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow1 <= 2, `Phrase Builder mobile overflow: ${overflow1}px`);

    await p.goto(`${server.url}#/learn/film-36`);
    await p.locator('.unit-banner progress.progress-ring').first().waitFor({ timeout: 10000 });
    const overflow2 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow2 <= 2, `Learn Path mobile overflow: ${overflow2}px`);
  }, { width: 390, height: 844 });
});
