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

    assert.match(await p.locator('.week-finish').innerText(), /Done for today/);
    await p.getByRole('link', { name: 'Finish for today' }).click();
    assert.equal(await p.locator('.kid-week progress').getAttribute('value'), '1');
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

    await p.goto(`${server.url}#/learn/first-500`);
    await p.locator('.unit-banner progress.progress-ring').first().waitFor({ timeout: 10000 });
    const overflow2 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow2 <= 2, `Learn Path mobile overflow: ${overflow2}px`);

    await p.locator('.unit-banner button.unit-reader-btn').first().click();
    await p.locator('dialog.reader-dialog[open] [role="toolbar"]').waitFor({ timeout: 5000 });
    const readerOverflow = await p.evaluate(() => {
      const dlg = document.querySelector('dialog.reader-dialog[open]') as HTMLElement | null;
      return dlg ? dlg.scrollWidth - dlg.clientWidth : 999;
    });
    assert.ok(readerOverflow <= 2, `Read-Aloud Mini-Reader mobile overflow: ${readerOverflow}px`);
    await p.locator('dialog.reader-dialog .icon-close').click();

    await p.getByRole('button', { name: /Radical Families/ }).click();
    await p.locator('dialog.radical-dialog[open] .radical-card').first().waitFor({ timeout: 10000 });
    const radicalOverflow = await p.evaluate(() => {
      const dlg = document.querySelector('dialog.radical-dialog[open]') as HTMLElement | null;
      return dlg ? dlg.scrollWidth - dlg.clientWidth : 999;
    });
    assert.ok(radicalOverflow <= 2, `Radical Families mobile overflow: ${radicalOverflow}px`);
    await p.locator('dialog.radical-dialog .icon-close').click();
  }, { width: 390, height: 844 });
});

test('Unit Mini-Reader Parent/Teacher Read-Aloud toolbar supports Child-Reads-First stepping, narrated playback, and shared-reading celebration', async () => {
  await visit('#/learn/first-500', async (p) => {
    await p.locator('.unit-banner button.unit-reader-btn').first().click();
    await p.locator('dialog.reader-dialog[open]').waitFor({ timeout: 5000 });

    const toolbar = p.locator('dialog.reader-dialog [role="toolbar"]');
    assert.equal(await toolbar.isVisible(), true, 'accessible read-aloud toolbar renders');

    // Switch to Parent-led + Child reads first silent spotlight mode
    await toolbar.getByRole('button', { name: /Parent-led/ }).click();
    await toolbar.getByRole('button', { name: /Child reads first/ }).click();
    assert.equal(await p.locator('.reader-char-btn.is-reading').count(), 1, 'highlights first character');
    assert.equal(await p.locator('.reader-char-btn.is-reading').getAttribute('data-han-idx'), '0');
    assert.equal(await p.locator('.reader-check-sound-btn').isVisible(), true, 'shows Check sound button in Child-reads-first mode');

    // Step forward by character and by sentence
    await toolbar.getByRole('button', { name: 'Next character' }).click();
    assert.equal(await p.locator('.reader-char-btn.is-reading').getAttribute('data-han-idx'), '1');
    await toolbar.getByRole('button', { name: 'Next sentence' }).click();
    const sent2Idx = Number(await p.locator('.reader-char-btn.is-reading').getAttribute('data-han-idx'));
    assert.ok(sent2Idx > 1, `expected jump to sentence 2, got index ${sent2Idx}`);

    // Start narrated Read aloud and pause cleanly
    await toolbar.getByRole('button', { name: /Read aloud/ }).click();
    assert.equal(await toolbar.getByRole('button', { name: /Pause/ }).getAttribute('aria-pressed'), 'true');
    await toolbar.getByRole('button', { name: /Pause/ }).click();
    assert.equal(await toolbar.getByRole('button', { name: /Read aloud/ }).getAttribute('aria-pressed'), 'false');

    // Award shared reading completion and verify XP + header + Daily Quests update LIVE without reload
    await p.locator('.reader-finish-btn').click();
    assert.match(await p.locator('.reader-finish-btn').innerText(), /Shared reading complete/);
    const xpAfter = await p.evaluate(() => JSON.parse(localStorage.getItem('etymsi.progress.v3') || '{}').xp ?? 0);
    assert.ok(xpAfter >= 6, `expected shared-reading XP >= 6, got ${xpAfter}`);

    await p.locator('dialog.reader-dialog .icon-close').click();
    await p.locator('dialog.reader-dialog[open]').waitFor({ state: 'detached', timeout: 3000 });
    assert.equal(await p.locator('header .stat.xp').innerText(), '⭐ ' + xpAfter);
    assert.equal(await p.locator('.path-side .today-top strong').innerText(), '1 / 10');
    assert.match(await p.locator('header .stat.streak').innerText(), /🔥 [1-9]/, 'header streak updates live without reload');
    assert.ok((await p.locator('.quests-card .quest-item.is-done').count()) >= 1, 'Daily Quests card updates live without reload');
  });
});

test('Semantic-Radical Family Quests complete all 3 stages (Discover -> Spot -> Infer) and persist quest completion', async () => {
  await visit('#/learn/first-500', async (p) => {
    await p.getByRole('button', { name: /Radical Families/ }).click();
    await p.locator('dialog.radical-dialog[open] .radical-card').first().waitFor({ timeout: 10000 });
    assert.ok((await p.locator('.radical-card').count()) >= 12, 'gallery renders semantic & phonetic families');

    // Filter to Sound families and verify 青 family appears, then return to All and start Water (水 / 氵)
    await p.locator('.radical-filters button', { hasText: 'Sound families' }).click();
    assert.ok((await p.locator('.radical-card[data-family="qing"]').count()) === 1, 'phonetic 青 family listed');
    await p.locator('.radical-filters button', { hasText: 'All' }).click();

    await p.locator('.radical-card[data-family="water"] button').click();
    await finishWaterQuest(p);
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('etymsi.progress.v3')!));
    assert.ok(saved.habit.radicalQuests.includes('water'));
    await p.locator('dialog.radical-dialog button', { hasText: 'All families' }).click();
    await p.locator('.radical-card[data-family="water"].is-done .radical-done-pill').waitFor({ timeout: 5000 });
    await p.locator('dialog.radical-dialog .icon-close').click();
    assert.equal(await p.locator('header .stat.xp').innerText(), '⭐ ' + saved.xp);
    assert.ok((await p.locator('.quests-card .quest-item.is-done').count()) >= 1);
    assert.equal(await p.locator('.path-overview .path-progress-meta strong').first().innerText(), saved.stickers.length + ' / 502');
    await p.reload();
    await p.locator('.path-overview').waitFor();
    assert.equal(await p.locator('header .stat.xp').innerText(), '⭐ ' + saved.xp);
    await p.goto(server.url + '#/review/first-500?mode=components');
    await p.locator('.radical-strip .radical-pill[data-family="water"].is-done').waitFor({ timeout: 10000 });
  });
});

async function finishWaterQuest(p: Page) {
  // Stage 1: Discover the Family
  await p.locator('.radical-member-grid .radical-member-btn').first().waitFor({ timeout: 5000 });
  assert.ok((await p.locator('.radical-member-btn').count()) >= 6, 'water family shows member characters');
  await p.locator('.radical-stage-foot button.btn-primary').click();

  // Stage 2: Spot the Building Block (Component Detective)
  await p.locator('dialog.radical-dialog .component-grid').waitFor({ timeout: 5000 });
  const targets = (await p.locator('dialog.radical-dialog .component-grid').getAttribute('data-targets'))?.split(',').filter(Boolean) ?? [];
  assert.ok(targets.length >= 2);
  assert.ok(!targets.includes('han/凉'), 'Simplified water spot round excludes visually ice-radical 凉');
  for (const key of targets) {
    await p.locator(`dialog.radical-dialog .comp-tile[data-sign="${key}"]`).click();
  }
  await p.locator('dialog.radical-dialog .phrase-actions button.btn-primary:not([disabled])').click();
  await p.locator('dialog.radical-dialog .review-feedback button.btn-primary').click();

  // Stage 3: Infer meanings from radical clues (3 questions)
  for (let i = 0; i < 3; i++) {
    await p.locator('dialog.radical-dialog .radical-infer-card').waitFor({ timeout: 5000 });
    assert.ok((await p.locator('dialog.radical-dialog .radical-part-chip.is-focus').count()) >= 1, 'highlights family radical chip');
    await p.locator('dialog.radical-dialog .choices .choice').first().focus();
    await p.keyboard.press('1');
    assert.ok(await p.locator('dialog.radical-dialog .choices .choice').first().isDisabled(), 'number key selects a visible answer inside the dialog');
    await p.locator('dialog.radical-dialog .review-feedback button.btn-primary').click();
  }

  // Quest complete screen + localStorage persistence
  await p.locator('dialog.radical-dialog .radical-complete').waitFor({ timeout: 5000 });
}

test('Home shows the first family award without a reload', async () => {
  await visit('#/', async (p) => {
    assert.equal(await p.locator('header .stat-group').isVisible(), false);
    await p.getByRole('button', { name: /Radical Families/ }).click();
    await p.locator('.radical-card[data-family="water"] button').click();
    await finishWaterQuest(p);
    await p.keyboard.press('Escape');
    assert.ok(await p.locator('header .stat-group').isVisible());
    assert.ok(await p.locator('.home .today-card').isVisible());
    assert.ok(await p.locator('.home .quest-item.is-done').count() >= 1);
  });
});

test('Review updates the family badge and totals without losing the active board or focus', async () => {
  await visit('#/review/first-500?mode=components', async (p) => {
    const pill = p.locator('.radical-strip [data-family="water"]');
    const board = p.locator('.review-stage .component-grid');
    const before = await board.getAttribute('data-targets');
    await pill.click();
    await finishWaterQuest(p);
    await p.keyboard.press('Escape');
    await p.locator('dialog.radical-dialog').waitFor({ state: 'detached' });
    assert.equal(await board.getAttribute('data-targets'), before);
    assert.equal(await board.locator('[aria-pressed="true"]').count(), 0);
    assert.ok(await pill.evaluate(el => el === document.activeElement && el.classList.contains('is-done')));
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('etymsi.progress.v3')!));
    assert.equal(await p.locator('.review-kpi-num').nth(2).innerText(), saved.stickers.length + '/502');
    assert.equal(await p.locator('.today-card .today-top strong').innerText(), saved.daily.reviewed + ' / 10');
  });
});

test('The starter course offers a working path into component practice', async () => {
  await visit('#/review/film-36?mode=components', async p => {
    await p.locator('.review-stage').waitFor();
    const start = p.locator('.review-stage a[href="#/review/first-500?mode=components"]');
    assert.ok(await start.isVisible(), 'offer the course with component data instead of retrying an empty deck');
    await start.click();
    await p.locator('.component-grid').waitFor({ timeout: 10000 });
    assert.equal(await p.locator('.comp-tile').count(), 6);
  });
});

test('The daily picture hunt allows retries and preserves a single award through track changes', async () => {
  await visit('#/', async p => {
    await p.locator('.sky-word', { hasText: '日' }).click();
    assert.match(await p.locator('.word-caption').innerText(), /rì.*sun/);
    const play = async () => {
      await p.getByRole('button', { name: /Daily treasure/ }).click();
      for (let round = 0; round < 3; round++) {
        const choices = p.locator('.hunt-options button');
        await choices.first().waitFor();
        assert.equal(await choices.count(), 3);
        for (const tile of await choices.all()) {
          await tile.click();
          if (await p.locator('.hunt-options .right').count()) break;
          assert.ok(await tile.isDisabled());
          assert.match(await p.locator('.hunt-feedback').innerText(), /another try/);
        }
        await p.locator('.hunt-board .btn-primary').click();
      }
      await p.locator('.is-new .collectible').waitFor();
      const huntBadgePos = await p.locator('.hunt-head .collectible').evaluate((el) => getComputedStyle(el).backgroundPosition);
      await p.locator('.hunt-board .btn-primary').click();
      const albumBadgePos = await p.locator('.hunt-head .collectible').evaluate((el) => getComputedStyle(el).backgroundPosition);
      assert.notEqual(albumBadgePos, huntBadgePos, 'header badge icon should switch from chest to star in album view');
      await p.locator('.album button').click();
      await p.keyboard.press('Escape');
      await p.locator('.hunt').waitFor({ state: 'detached' });
    };
    await play();
    const xp = await p.locator('.stat.xp').textContent();
    assert.equal(xp, '⭐ 6');
    assert.equal(await p.locator('.album-count').innerText(), '1/12');
    const doneDisplay = await p.locator('.chest-done').evaluate((el) => getComputedStyle(el).display);
    assert.equal(doneDisplay, 'grid');
    await p.getByRole('button', { name: 'Adults' }).click();
    await p.reload();
    await p.locator('.journal .history-strip .glyph-svg').first().waitFor();
    assert.equal(await p.locator('.arcade').count(), 0);
    const original = await p.locator('.journal-word').innerText();
    await p.locator('.journal-next').click();
    await p.locator('.journal-next:enabled').waitFor();
    assert.notEqual(await p.locator('.journal-word').innerText(), original);
    assert.ok((await p.locator('.journal-body p').innerText()).length > 40);
    await p.getByRole('button', { name: /Kid-friendly/ }).click();
    await p.reload();
    assert.equal(await p.locator('.album-count').innerText(), '1/12');
    await play();
    assert.equal(await p.locator('.stat.xp').textContent(), xp);
  }, { width: 390, height: 844 });
});

test('Adults see a cultural reading in the lesson, while Kids see the illustrated game', async () => {
  await visit('#/', async p => {
    await p.getByRole('button', { name: 'Adults' }).click();
    await p.locator('.hero a[href="#/lesson/film-36/u1-l1"]').click();
    await p.locator('.culture-note summary').click();
    assert.match(await p.locator('.culture-note p').innerText(), /日中/);
    await p.locator('.quit').click();
    await p.getByRole('button', { name: /Kid-friendly/ }).click();
    await p.locator('.node.current').first().click();
    await p.locator('.meet-card').waitFor();
    assert.equal(await p.locator('.culture-note').count(), 0);
  });
});

test('Both illustrated covers fit compact phones and desktop with separated touch targets', async () => {
  await visit('#/', async p => {
    for (const track of ['kid', 'standard']) {
      await p.locator(`.topbar [data-track="${track}"]`).click();
      await p.locator(track === 'kid' ? '.sky-word' : '.journal-word').first().waitFor();
      for (const width of [320, 390, 680, 720, 820, 1024, 1101, 1280, 1366, 1536]) {
        await p.setViewportSize({ width, height: 860 });
        const issues = await p.evaluate(async () => {
          const art = document.querySelector<HTMLImageElement>('.hero img')!;
          await art.decode();
          await document.fonts.ready;
          const results: string[] = [];
          if (document.documentElement.scrollWidth > innerWidth + 1) results.push('horizontal overflow');
          const buttons = [...document.querySelectorAll('header button, header a:not(.skip-link), .hero a, .hero button')]
            .filter(b => !!b.getClientRects().length).map(b => ({ box: b.getBoundingClientRect(), name: b.textContent }));
          for (const [i, { box, name }] of buttons.entries()) {
            for (const {box: other, name: otherName} of buttons.slice(i + 1)) {
              if (Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1 &&
                  Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1) results.push(`${name}/${otherName}`);
            }
          }
          return results;
        });
        assert.deepEqual(issues, [], `${track} at ${width}: ${issues.join(', ')}`);
      }
    }
  });
});

test('Switching tracks preserves a separate unfinished lesson for each age group', async () => {
  await visit('#/', async p => {
    const advance = async () => {
      await p.locator('.lesson-footer button:not([disabled])').click();
      await p.locator('.choices').waitFor();
      await p.locator('.quit').click();
      await p.locator('.path-overview').waitFor();
    };
    await p.locator('.hero a[href="#/lesson/film-36/u1-l1"]').click();
    await advance();
    await p.getByRole('button', { name: 'Adults' }).click();
    await p.locator('.brand').click();
    assert.equal(await p.getByRole('link', {name: /Resume lesson/}).count(), 0);
    await p.goto(server.url + '#/lesson/first-500/u1-l1');
    await advance();
    for (const [track, course] of [['kid', 'film-36'], ['standard', 'first-500']]) {
      await p.locator(`header [data-track="${track}"]`).click();
      await p.locator('.brand').click();
      await p.reload();
      await p.locator(`.hero a[href="#/lesson/${course}/u1-l1"]`, {hasText: 'Resume lesson'}).click({ timeout: 5000 });
      await p.locator('.choices').waitFor({ timeout: 5000 });
      await p.locator('.quit').click();
    }
  });
});

test('Active XP/streak/due badges, hero artwork proportions, compact controls, and Kids trail backdrop hold across viewports', async () => {
  await visit('#/', async p => {
    // Earn real XP + streak via Daily Treasure so .stat-group renders in the topbar
    await p.locator('.play-tile').first().click();
    for (let r = 0; r < 3; r++) {
      await p.locator('.hunt-options button').first().waitFor({ timeout: 10000 });
      const count = await p.locator('.hunt-options button:enabled').count();
      for (let i = 0; i < count; i++) {
        await p.locator('.hunt-options button:enabled').first().click();
        if (await p.locator('.hunt-board .btn-primary:visible').count()) {
          await p.locator('.hunt-board .btn-primary:visible').click();
          break;
        }
      }
    }
    await p.locator('.is-new .collectible').waitFor({ timeout: 10000 });
    await p.keyboard.press('Escape');
    await p.locator('.hunt').waitFor({ state: 'detached' });

    // Add a real character to the review deck so the Review due badge also renders
    await p.goto(server.url + '#/theater/han/%E6%97%A5');
    await p.locator('.info-actions button', { hasText: 'Add to review deck' }).click({ timeout: 15000 });
    await p.goto(server.url + '#/');

    for (const track of ['kid', 'standard']) {
      await p.locator(`.topbar [data-track="${track}"]`).click();
      await p.locator(track === 'kid' ? '.sky-word' : '.journal-word').first().waitFor();
      for (const width of [320, 390, 680, 768, 820, 850, 965, 1000, 1001, 1024, 1160, 1161, 1201, 1260, 1261, 1350, 1351, 1366, 1440]) {
        await p.setViewportSize({ width, height: 860 });
        const check = await p.evaluate(async () => {
          const art = document.querySelector<HTMLImageElement>('.hero img')!;
          await art.decode();
          await document.fonts.ready;
          const issues: string[] = [];
          if (document.documentElement.scrollWidth > innerWidth + 1) issues.push('horizontal overflow');
          const fit = getComputedStyle(art).objectFit;
          if (fit === 'fill') issues.push(`hero artwork stretched with object-fit: ${fit}`);
          const navItems = [...document.querySelectorAll('header .topbar-left a, header .topbar-left button, header .topbar-right > *')]
            .filter(el => !!el.getClientRects().length)
            .map(el => ({ box: el.getBoundingClientRect(), name: (el.textContent || el.className).trim().slice(0, 24) }));
          for (const [i, a] of navItems.entries()) {
            for (const b of navItems.slice(i + 1)) {
              if (Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 1 &&
                  Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 1) {
                issues.push(`header overlap: ${a.name} / ${b.name}`);
              }
            }
          }
          if (innerWidth === 1024 && getComputedStyle(document.querySelector('.topbar .nav-list')!).display === 'none') {
            issues.push('desktop nav hidden prematurely at 1024px');
          }
          if (innerWidth === 320) {
            for (const chip of document.querySelectorAll<HTMLElement>('.topbar-right > .chip')) {
              const r = chip.getBoundingClientRect();
              if (Math.abs(r.width - r.height) > 1) issues.push(`non-circular chip ${Math.round(r.width)}x${Math.round(r.height)}`);
            }
          }
          return issues;
        });
        assert.deepEqual(check, [], `${track} at ${width}px: ${check.join(', ')}`);
      }
    }

    // Verify Kids Learn Path mounts trail artwork on .nodes (never clipped behind multi-line .unit-banner)
    await p.locator('.topbar [data-track="kid"]').click();
    await p.goto(server.url + '#/learn/film-36');
    await p.locator('.unit .nodes').first().waitFor({ timeout: 10000 });
    const trail = await p.evaluate(() => ({
      unitBg: getComputedStyle(document.querySelector('.unit')!).backgroundImage,
      nodesBg: getComputedStyle(document.querySelector('.unit .nodes')!).backgroundImage,
    }));
    assert.equal(trail.unitBg, 'none');
    assert.match(trail.nodesBg, /url\(/);
  });
});


test('Kids weekly plan adapts to family settings, counts a finished day once and stays out of Adults', async () => {
  await visit('#/', async p => {
    await p.locator('.sky-word').first().waitFor();
    const week = p.locator('.kid-week');
    assert.equal(await week.count(), 1);
    const meter = week.getByRole('progressbar');
    assert.equal(await meter.getAttribute('value'), '0');
    assert.equal(await meter.getAttribute('max'), '4');
    await week.locator('summary').click();
    assert.match(await week.locator('.week-order').innerText(), /Tone Trainer/);
    await week.getByRole('radio', { name: '2' }).check();
    assert.equal(await week.locator('.week-order').innerText(), 'Lesson → Read in context');
    await week.locator('select').selectOption('1');
    await p.reload();
    await week.waitFor();
    assert.equal(await meter.getAttribute('max'), '2');
    assert.match(await week.locator('li').first().innerText(), /Mon|Today/);
    assert.match(await week.locator('li').last().innerText(), /Sun|Today/);
    assert.equal(await week.locator('[aria-current=date]').count(), 1);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await p.getByRole('button', { name: /Radical Families/ }).click();
    await p.locator('.radical-card[data-family="water"] button').click();
    await finishWaterQuest(p);
    await p.keyboard.press('Escape');
    assert.equal(await meter.getAttribute('value'), '1');
    assert.match(await week.innerText(), /Done for today/);
    await p.getByRole('button', { name: 'Adults' }).click();
    assert.equal(await week.count(), 0);
    await p.getByRole('button', { name: /Kid-friendly/ }).click();
    await p.reload();
    assert.equal(await meter.getAttribute('value'), '1');
  }, { width: 360, height: 800 });
});
