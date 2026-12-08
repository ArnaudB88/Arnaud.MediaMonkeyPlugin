// @ts-check
const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

// Browser tests against the stand-alone demo page (Arnaud.MediaMonkeyPlugin.MusicRecap/demo/index.html), opened from
// file:// like a double-click would. The page runs the REAL dialog script and helpers over a MediaMonkey stand-in
// (demo/mmStandIn.js) and a seeded play history (demo/demoData.js), so every number below is deterministic.
// Every test runs in both demo skins. Screenshot baselines: e2e/demo.spec.js-snapshots/ (update with
// `npx playwright test e2e/demo.spec.js --update-snapshots`, then review the PNGs).
const DEMO_URL = pathToFileURL(path.resolve(__dirname, '../../Arnaud.MediaMonkeyPlugin.MusicRecap/demo/index.html')).href;
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.use({ viewport: { width: 800, height: 760 }, locale: 'en-US', timezoneId: 'Europe/Brussels' });

/**
 * Opens the demo with Playwright's clock paused at 10:00 on `today`: timers then only move with clock.runFor().
 * @param {import('@playwright/test').Page} page
 */
async function openDemo(page, { skin = 'light', today = '2026-12-03', data = 'full', reducedMotion = /** @type {'reduce' | 'no-preference'} */ ('no-preference') } = {}) {
  await page.emulateMedia({ reducedMotion });
  await page.clock.install({ time: new Date(`${today}T10:00:00+01:00`) });
  await page.clock.pauseAt(new Date(`${today}T10:00:01+01:00`));
  await page.goto(`${DEMO_URL}?today=${today}&data=${data}&skin=${skin}`);
}

/** @param {import('@playwright/test').Page} page */
const wideLabel = (page) => page.locator('.recapSlideWide').getAttribute('aria-label');
/** @param {import('@playwright/test').Page} page */
const db = (page) => page.evaluate(() => {
  const d = /** @type {any} */ (window).demoDb;
  return { rangeQueries: d.rangeQueries, yearQueries: d.yearQueries };
});
/** @param {import('@playwright/test').Page} page */
const yearBox = (page) => page.getByRole('combobox', { name: 'Year', exact: true });
/** @param {import('@playwright/test').Page} page */
const footer = (page) => page.locator('[data-id="lblFooter"]');

/** Waits until every picture on the slides has loaded. @param {import('@playwright/test').Page} page */
async function picturesLoaded(page) {
  await expect.poll(() => page.evaluate(() => Array.from(document.querySelectorAll('.recapSlide img'))
    .every((img) => /** @type {HTMLImageElement} */ (img).complete && /** @type {HTMLImageElement} */ (img).naturalWidth > 0))).toBe(true);
}

/** axe-core on the dialog (the demo toolbar is not part of the addon). @param {import('@playwright/test').Page} page */
async function expectNoA11yViolations(page, state) {
  const results = await new AxeBuilder({ page }).include('#demoDialog').withTags(WCAG_TAGS).analyze();
  const violations = results.violations.map((v) => `${state}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  expect(violations).toEqual([]);
}

for (const skin of ['light', 'dark']) {
  test.describe(`${skin} skin`, () => {
    test('December: the story slides and every card, built from the music plays only', async ({ page }) => {
      await openDemo(page, { skin });
      await expect(page.getByRole('heading', { level: 2, name: 'Your 2026 in music' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Your 2026 story' })).toBeVisible();
      await expect(page.locator('.recapSlide')).toHaveCount(3);
      expect(await wideLabel(page)).toBe('1 of 7: Artist race');
      await expect(page.getByRole('group', { name: '2 of 7: Your top artist' })).toBeVisible();
      // The top lists stay hidden until the button is clicked, so they cannot spoil the race and the quiz.
      for (const title of ['Top artists', 'Top tracks', 'Top albums', 'Top genres', 'New artists', 'New albums']) {
        await expect(page.getByRole('heading', { name: title, exact: true })).toBeHidden();
      }
      const onRepeat = page.locator('.recapRow', { hasText: 'On repeat' });
      await expect(onRepeat).toBeHidden(); // often the quiz answer
      const reveal = page.getByRole('button', { name: 'Show your top lists' });
      await reveal.click();
      await expect(onRepeat).toBeVisible();
      await expect(page.getByRole('button', { name: 'Hide your top lists' })).toHaveAttribute('aria-expanded', 'true');
      for (const title of ['Top artists', 'Top tracks', 'Top albums', 'Top genres', 'New artists', 'New albums', 'Plays per month', 'Highlights']) {
        await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      }
      await expect(page.locator('.recapMonth')).toHaveCount(12);
      // Library text is escaped: the artist with "<Brackets>" in its name shows as text.
      const topArtists = page.locator('.recapCard', { has: page.getByRole('heading', { name: 'Top artists', exact: true }) });
      await expect(topArtists.locator('li').first()).toContainText('Zoë & the <Brackets>');
      await expect(page.locator('[data-id="recapContent"] brackets')).toHaveCount(0);
      // The podcast is played more than any artist but is not music (TrackType filter in the SELECT).
      await expect(page.locator('[data-id="recapContent"]')).not.toContainText('Long Commute');
      await expect(yearBox(page).locator('option')).toHaveText(['2026', '2025', '2024', '2023', '2022']);
      await expect(footer(page)).toHaveText(/^Calculated .+ · [\d,]+ plays read in \d+ ms$/);
      await expect(page.getByRole('status')).toHaveText('Your 2026 in music is ready.');
      await expect(page.locator('#demoWindowTitle')).toHaveText('Music Recap');
      expect(await db(page)).toEqual({ rangeQueries: 1, yearQueries: 1 });
    });

    test('November: the teaser, without a SELECT for that year', async ({ page }) => {
      await openDemo(page, { skin, today: '2026-11-15' });
      const content = page.locator('[data-id="recapContent"]');
      await expect(content).toContainText('Your 2026 Music Recap');
      await expect(content).toContainText('It opens on December 1st: 16 days to go.');
      await expect(page.locator('.recapCarousel')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Recalculate' })).toBeDisabled();
      expect(await db(page)).toEqual({ rangeQueries: 1, yearQueries: 0 });
      // Past years are open.
      await yearBox(page).selectOption('2025');
      await expect(page.getByRole('heading', { level: 2, name: 'Your 2025 in music' })).toBeVisible();
      expect(await db(page)).toEqual({ rangeQueries: 1, yearQueries: 1 });
    });

    test('previous / next buttons, dots and arrow keys move the slides', async ({ page }) => {
      await openDemo(page, { skin });
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      expect(await wideLabel(page)).toBe('2 of 7: Your top artist');
      await expect(page.getByRole('status')).toHaveText('Slide 2 of 7: Your top artist');
      await page.getByRole('button', { name: 'Previous', exact: true }).click();
      await page.getByRole('button', { name: 'Previous', exact: true }).click();
      expect(await wideLabel(page)).toBe('7 of 7: Your Music Recap poster');
      await expect(page.getByRole('button', { name: 'Slide 7 of 7: Your Music Recap poster' })).toHaveAttribute('aria-current', 'true');
      await page.getByRole('button', { name: 'Slide 3 of 7: Minutes listened' }).click();
      expect(await wideLabel(page)).toBe('3 of 7: Minutes listened');
      await page.getByRole('region', { name: 'Your 2026 story' }).focus();
      await page.keyboard.press('ArrowRight');
      expect(await wideLabel(page)).toBe('4 of 7: Top-song quiz');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      expect(await wideLabel(page)).toBe('2 of 7: Your top artist');
    });

    test('Pause stops the race and the slideshow; Play resumes', async ({ page }) => {
      await openDemo(page, { skin });
      const month = page.locator('.recapRaceMonth');
      await expect(month).toHaveText('January');
      await page.clock.runFor(1000 + 700); // one second before the race starts
      await expect(month).toHaveText('February');
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
      await page.clock.runFor(30000);
      await expect(month).toHaveText('February');
      expect(await wideLabel(page)).toBe('1 of 7: Artist race');
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await page.clock.runFor(700);
      await expect(month).toHaveText('March');
      await page.clock.runFor(700 * 9 + 3000); // to December, then the hold before moving on
      expect(await wideLabel(page)).toBe('2 of 7: Your top artist');
    });

    test('the quiz waits for an answer, then reveals the #1 song', async ({ page }) => {
      await openDemo(page, { skin });
      // The #1 song as the "Top tracks" card shows it: the item's own text, then "artist · plays".
      const top = await page.evaluate(() => {
        const card = Array.from(document.querySelectorAll('.recapCard')).find((c) => c.querySelector('h3')?.textContent === 'Top tracks');
        const li = /** @type {Element} */ (card?.querySelector('li'));
        return { title: li.firstChild?.textContent || '', detail: li.querySelector('.recapDetail')?.textContent || '' };
      });
      const artist = top.detail.split(' · ')[0];
      await page.getByRole('button', { name: 'Slide 4 of 7: Top-song quiz' }).click();
      await page.clock.runFor(30000);
      expect(await wideLabel(page)).toBe('4 of 7: Top-song quiz');
      const options = page.locator('.recapQuizOption');
      await expect(options).toHaveCount(4);
      await options.filter({ hasText: `${top.title} — ${artist}` }).click();
      await expect(page.locator('.recapQuizResult')).toHaveText(new RegExp(`^Right! Your #1 song was ${top.title} by .+, with [\\d,]+ plays\\.$`));
      await expect(page.locator('.recapQuizRight')).toContainText(top.title);
      await page.clock.runFor(8000);
      expect(await wideLabel(page)).toBe('5 of 7: Your top songs');
    });

    test('newcomers: the top new artist on the slide and in the "New artists" / "New albums" lists', async ({ page }) => {
      // 2026: two debut artists (Marigold Avenue with a picture, Pico Sundance without).
      await openDemo(page, { skin, reducedMotion: 'reduce' });
      await page.getByRole('button', { name: 'Slide 5 of 7: Your top songs' }).click();
      await expect(page.getByRole('group', { name: '6 of 7: Your newcomers' }).locator('.recapSlideKey')).toHaveText('2');
      await page.getByRole('button', { name: 'Slide 6 of 7: Your newcomers' }).click();
      expect(await wideLabel(page)).toBe('6 of 7: Your newcomers');
      const wide = page.locator('.recapSlideWide');
      await expect(wide.locator('.recapSlideBig')).toHaveText('Marigold Avenue');
      await expect(wide.locator('.recapSlideLine')).toHaveText('59 plays · added this year');
      await expect(wide.locator('.recapSlideBody > .recapSlideMuted')).toHaveText('2 new artists · 7 new albums');
      await expect(wide.locator('.recapSlideList')).toHaveCount(0);
      const img = wide.locator('.recapPic[data-pic-kind="artist"] img');
      await expect(img).toHaveAttribute('alt', '');
      await expect(img).toHaveAttribute('src', /^data:image\/svg\+xml/);
      await picturesLoaded(page);

      await page.getByRole('button', { name: 'Show your top lists' }).click();
      // By h3 text, not role: after a year change the top lists may be hidden again.
      const card = (title) => page.locator('.recapCard', { has: page.locator('h3', { hasText: new RegExp(`^${title}$`) }) });
      await expect(card('New artists').locator('li')).toHaveText([
        'Marigold Avenue59 plays · added this year', 'Pico Sundance27 plays · added this year']);
      const listed = card('New albums').locator('li');
      await expect(listed).toHaveCount(5);
      await expect(listed.first()).toHaveText('First LightMarigold Avenue · 59 plays · added this year');
      await expect(listed.nth(1)).toHaveText('DaydreamerAma Solenne · 32 plays · in your library since 2025');
      await expect(page.locator('.recapRow', { hasText: 'Newcomers' })).toContainText('2 new artists · 7 new albums');

      // 2025: no new artist, so the slide lists the first 3 new albums.
      await yearBox(page).selectOption('2025');
      await expect(page.getByRole('heading', { level: 2, name: 'Your 2025 in music' })).toBeVisible();
      await page.getByRole('button', { name: 'Slide 6 of 7: Your newcomers' }).click();
      await expect(wide.locator('.recapSlideLine')).toHaveText('No new artists this year: you stayed loyal to your favourites.');
      await expect(wide.locator('.recapSlideBody > .recapSlideMuted')).toHaveText('0 new artists · 7 new albums');
      await expect(wide.locator('.recapSlideList .recapSlideItem')).toHaveText(['Second Nature', 'Tidal', 'Afterglow']);
      await expect(wide.locator('.recapSlideList li').first()).toContainText('Static Bloom · 15 plays');
      await expect(wide.locator('.recapPicGlyph')).toHaveText('★');
      await expect(card('New artists')).toContainText('Nothing to show');
      // 2022, the first year with plays, has nothing to compare with.
      await yearBox(page).selectOption('2022');
      await expect(page.getByRole('heading', { level: 2, name: 'Your 2022 in music' })).toBeVisible();
      await page.getByRole('button', { name: 'Slide 6 of 7: Your newcomers' }).click();
      await expect(wide.locator('.recapSlideBody')).toContainText('No earlier plays to compare with: every artist is new.');
    });

    test('reduced motion: the race shows its final month and nothing moves on its own', async ({ page }) => {
      await openDemo(page, { skin, reducedMotion: 'reduce' });
      await expect(page.locator('.recapRaceMonth')).toHaveText('December');
      await expect(page.getByRole('button', { name: 'Replay' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
      await page.clock.runFor(60000);
      expect(await wideLabel(page)).toBe('1 of 7: Artist race');
      await expect(page.locator('.recapRaceMonth')).toHaveText('December');
    });

    test('switching years: other years, an empty year, then the cache', async ({ page }) => {
      await openDemo(page, { skin });
      await expect(page.locator('.recapCarousel')).toBeVisible();
      await yearBox(page).selectOption('2024');
      await expect(page.getByRole('heading', { level: 2, name: 'Your 2024 in music' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Your 2024 story' })).toBeVisible();
      await yearBox(page).selectOption('2023'); // the demo's gap year
      await expect(page.locator('[data-id="recapContent"]')).toHaveText('No plays recorded in 2023');
      await expect(page.locator('.recapCarousel')).toHaveCount(0);
      expect(await db(page)).toEqual({ rangeQueries: 1, yearQueries: 3 });
      await yearBox(page).selectOption('2026');
      await expect(page.getByRole('heading', { level: 2, name: 'Your 2026 in music' })).toBeVisible();
      await expect(footer(page)).toHaveText(/ · from cache$/);
      expect(await db(page)).toEqual({ rangeQueries: 1, yearQueries: 3 });
    });

    test('found pictures are kept for the session: back on a year, only the missing ones are asked for again', async ({ page }) => {
      await openDemo(page, { skin });
      await picturesLoaded(page);
      // Artists whose picture is on the 2026 slides now (keys: "artist:<name in lower case>").
      const shown = await page.evaluate(() => Array.from(document.querySelectorAll('.recapPic[data-pic-kind="artist"]'))
        .filter((pic) => pic.querySelector('img')).map((pic) => pic.getAttribute('data-pic-key')));
      expect(shown.length).toBeGreaterThan(0);
      await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        const real = w.app.getObject;
        w.demoLookups = [];
        w.app.getObject = function (type, query) {
          w.demoLookups.push(type === 'artist' ? 'artist:' + String(query.name).toLowerCase() : type);
          return real.apply(this, arguments);
        };
      });
      await yearBox(page).selectOption('2025');
      await expect(page.getByRole('heading', { level: 2, name: 'Your 2025 in music' })).toBeVisible();
      await picturesLoaded(page);
      const before = await page.evaluate(() => /** @type {any} */ (window).demoLookups.length);
      await yearBox(page).selectOption('2026');
      await expect(page.getByRole('heading', { level: 2, name: 'Your 2026 in music' })).toBeVisible();
      await picturesLoaded(page);
      await expect(page.locator('.recapSlide img').first()).toBeVisible();
      const again = await page.evaluate((n) => /** @type {any} */ (window).demoLookups.slice(n), before);
      expect(again.filter((key) => shown.includes(key))).toEqual([]);
    });

    test('changing year starts the story again: the race runs from January, even after Pause', async ({ page }) => {
      await openDemo(page, { skin });
      const month = page.locator('.recapRaceMonth');
      await page.clock.runFor(1000 + 700 * 3);
      await expect(month).toHaveText('April');
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
      await yearBox(page).selectOption('2025');
      await expect(page.getByRole('heading', { level: 2, name: 'Your 2025 in music' })).toBeVisible();
      expect(await wideLabel(page)).toBe('1 of 7: Artist race');
      await expect(month).toHaveText('January');
      await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
      await page.clock.runFor(1000 + 700);
      await expect(month).toHaveText('February');
    });

    test('Recalculate reads the year again instead of using the cache', async ({ page }) => {
      await openDemo(page, { skin });
      await expect(footer(page)).toHaveText(/plays read in/);
      await yearBox(page).selectOption('2025');
      await yearBox(page).selectOption('2026');
      await expect(footer(page)).toHaveText(/from cache$/);
      // 2025 was left before it finished: its reading still completes in the background, so wait for it.
      await expect.poll(() => db(page)).toEqual({ rangeQueries: 1, yearQueries: 2 });
      await page.getByRole('button', { name: 'Recalculate' }).click();
      await expect(footer(page)).toHaveText(/plays read in \d+ ms$/);
      await expect(page.getByRole('button', { name: 'Recalculate' })).toBeEnabled();
      expect(await db(page)).toEqual({ rangeQueries: 1, yearQueries: 3 });
    });

    test('pictures: generated images where MediaMonkey would have one, the initial letter otherwise', async ({ page }) => {
      await openDemo(page, { skin, reducedMotion: 'reduce' });
      // Race and top artist: the year's top artist ("Zoë & the <Brackets>") has no picture.
      await expect(page.locator('.recapSlideWide .recapPicInitial')).toHaveText('Z');
      await expect(page.locator('.recapSlideWide img')).toHaveCount(0);
      // Top songs: the #1 song's album has art.
      await page.getByRole('button', { name: 'Slide 5 of 7: Your top songs' }).click();
      const img = page.locator('.recapSlideWide .recapPic img');
      await expect(img).toHaveAttribute('alt', '');
      await expect(img).toHaveAttribute('src', /^data:image\/svg\+xml/);
      await picturesLoaded(page);
    });

    test('no WCAG 2.2 AA violations (axe-core) in any state of the dialog', async ({ page }) => {
      test.slow(); // ten full axe scans: under parallel load this passes 30 s
      await openDemo(page, { skin });
      await expect(page.locator('.recapCarousel')).toBeVisible();
      // Stop the slideshow, then let the clock run again: axe-core needs working timers.
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
      await page.clock.resume();
      for (let i = 1; i <= 7; i++) {
        const dot = page.locator(`.recapDot[data-slide-index="${i - 1}"]`);
        await dot.click();
        await expect(dot).toHaveAttribute('aria-current', 'true');
        await picturesLoaded(page);
        await expectNoA11yViolations(page, `slide ${i}`);
      }
      await page.locator('.recapDot[data-slide-index="3"]').click();
      await page.locator('.recapQuizOption').first().click();
      await expect(page.locator('.recapQuizResult')).toBeVisible();
      await expectNoA11yViolations(page, 'quiz answered');
      await page.getByRole('button', { name: 'Show your top lists' }).click();
      await expect(page.getByRole('heading', { name: 'Top artists', exact: true })).toBeVisible();
      await expectNoA11yViolations(page, 'top lists shown');
      await yearBox(page).selectOption('2023');
      await expect(page.locator('[data-id="recapContent"]')).toHaveText('No plays recorded in 2023');
      await expectNoA11yViolations(page, 'empty year');
    });

    test('no WCAG 2.2 AA violations (axe-core) in the teaser and without any play history', async ({ page }) => {
      await openDemo(page, { skin, today: '2026-11-15' });
      await page.clock.resume();
      await expect(page.locator('[data-id="recapContent"]')).toContainText('16 days to go');
      await expectNoA11yViolations(page, 'teaser');
      await page.goto(`${DEMO_URL}?today=2026-12-03&data=empty&skin=${skin}`);
      await expect(page.locator('[data-id="recapContent"]')).toHaveText('No plays recorded yet. Play some music and come back later.');
      await expectNoA11yViolations(page, 'no history');
    });

    test('screenshots: slide row and cards', async ({ page }) => {
      await page.setViewportSize({ width: 800, height: 2000 });
      await openDemo(page, { skin });
      // Let the dialog grow so every card is on screen at once (screenshots cannot see past the scroll area).
      await page.addStyleTag({ content: '.demoWindow { max-height: none; }' });
      await expect(page.locator('.recapCarousel')).toBeVisible();
      await page.clock.runFor(1000 + 700 * 11); // the race reaches December; the clock stays paused there
      await expect(page.locator('.recapRaceMonth')).toHaveText('December');
      await picturesLoaded(page);
      const shot = { animations: /** @type {'disabled'} */ ('disabled'), caret: /** @type {'hide'} */ ('hide') };
      await expect(page.locator('.recapCarousel')).toHaveScreenshot(`slides-race-${skin}.png`, shot);

      await page.getByRole('button', { name: 'Slide 5 of 7: Your top songs' }).click();
      await expect(page.locator('.recapSlideWide .recapPic img')).toHaveCount(1);
      await picturesLoaded(page);
      await page.mouse.move(0, 0); // no hover styles
      await expect(page.locator('.recapCarousel')).toHaveScreenshot(`slides-top-songs-${skin}.png`, shot);

      await page.getByRole('button', { name: 'Slide 6 of 7: Your newcomers' }).click();
      await expect(page.locator('.recapSlideWide .recapPic img')).toHaveCount(1); // Marigold Avenue's picture
      await picturesLoaded(page);
      await page.mouse.move(0, 0);
      await expect(page.locator('.recapCarousel')).toHaveScreenshot(`slides-newcomers-${skin}.png`, shot);

      await page.getByRole('button', { name: 'Show your top lists' }).click();
      await page.mouse.move(0, 0);
      // Every card must fit without scrolling, or the clip below shows the footer over the last card.
      expect(await page.locator('[data-id="recapContent"]').evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
      const first = await page.locator('.recapTotals').boundingBox();
      const last = await page.locator('.recapCard').last().boundingBox();
      if (!first || !last) throw new Error('cards are not laid out');
      const clip = { x: first.x, y: first.y, width: first.width, height: last.y + last.height - first.y };
      await expect(page).toHaveScreenshot(`cards-${skin}.png`, { ...shot, clip });
    });
  });
}
