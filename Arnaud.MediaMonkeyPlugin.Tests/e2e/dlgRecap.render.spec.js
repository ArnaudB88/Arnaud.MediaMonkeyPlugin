// @ts-check
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

// Renders the Music Recap dialog's HTML (the real pure render functions from dialogs/dlgRecap.js) in Edge,
// with the dialog's own <style> block, and drives init() against a minimal MediaMonkey stand-in.
// Outside MediaMonkey `requirejs` and `_` are absent, so the script only declares its functions.
const DIALOG_DIR = path.resolve(__dirname, '../../Arnaud.MediaMonkeyPlugin.MusicRecap/dialogs');
const DIALOG_SCRIPT = path.join(DIALOG_DIR, 'dlgRecap.js');
const DIALOG_STYLE = /<style[^>]*>([\s\S]*?)<\/style>/.exec(fs.readFileSync(path.join(DIALOG_DIR, 'dlgRecap.html'), 'utf8'))[1];

// A 1×1 PNG, standing in for an artist image or album art.
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const STATS = {
  schemaVersion: 3, year: 2026, computedAt: '2026-12-03T10:00:00.000Z',
  totals: { plays: 8412, minutes: 27930, tracks: 1204, artists: 312, albums: 188 },
  topArtists: [
    { name: 'Adele', plays: 412, minutes: 1602, days: 87 },
    { name: '<img src=x onerror=alert(1)>', plays: 390, minutes: 1500, days: 80 },
    { name: 'Muse', plays: 200, minutes: 800, days: 40 },
  ],
  topTracks: [
    { idSong: 11, idAlbum: 5, title: 'Hello', artist: 'Adele', plays: 96 },
    { idSong: 12, idAlbum: 6, title: 'Uprising', artist: 'Muse', plays: 80 },
    { idSong: 13, idAlbum: 5, title: 'Skyfall', artist: 'Adele', plays: 70 },
  ],
  topAlbums: [{ idAlbum: 5, album: '25', artist: 'Adele', plays: 220 }],
  topGenres: [{ name: 'Pop', plays: 3000 }],
  quizTracks: [
    { idSong: 11, title: 'Hello', artist: 'Adele', plays: 96 },
    { idSong: 12, title: 'Uprising', artist: 'Muse', plays: 80 },
    { idSong: 13, title: 'Skyfall', artist: 'Adele', plays: 70 },
    { idSong: 14, title: 'Starlight', artist: 'Muse', plays: 60 },
    { idSong: 15, title: 'Rumour', artist: 'Adele', plays: 50 },
  ],
  race: {
    artists: [
      { name: 'Adele', monthly: [10, 20, 60, 100, 150, 200, 250, 300, 340, 370, 400, 412] },
      { name: '<img src=x onerror=alert(1)>', monthly: [30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 350, 390] },
      { name: 'Muse', monthly: [5, 10, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200] },
    ],
  },
  monthly: [500, 600, 700, 650, 720, 800, 760, 690, 710, 740, 770, 772],
  busiestMonth: { month: 6, plays: 800 }, busiestWeekday: { weekday: 5, plays: 1500 },
  longestStreak: { days: 23, from: '2026-03-01', to: '2026-03-23' },
  onRepeat: { title: 'Hello', artist: 'Adele', date: '2026-02-14', plays: 7 },
  newThisYear: { tracks: 140, plays: 900 },
  meta: { rowCount: 8412, queryMs: 120, fromCache: false }
};

test.beforeEach(async ({ page }) => {
  await page.setContent(`<!DOCTYPE html><html lang="en"><head><style>${DIALOG_STYLE}</style></head><body><div id="content"></div></body></html>`);
  await page.addScriptTag({ path: DIALOG_SCRIPT });
});

test('renders the stats page with every card', async ({ page }) => {
  await page.evaluate((stats) => {
    document.getElementById('content').innerHTML = window.recapRenderStatsHtml(stats);
  }, STATS);
  await expect(page.locator('.recapTitle')).toHaveText('Your 2026 in music');
  for (const title of ['Plays per month', 'Highlights']) {
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
  // The top lists are in the page but hidden until asked for (they would spoil the race and the quiz).
  for (const title of ['Top artists', 'Top tracks', 'Top albums', 'Top genres']) {
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeHidden();
  }
  await expect(page.getByRole('button', { name: 'Show your top lists' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.recapMonth')).toHaveCount(12);
});

test('library text is shown as text, never run as HTML', async ({ page }) => {
  const dialogs = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await page.evaluate((stats) => {
    document.getElementById('content').innerHTML = window.recapRenderPageHtml(stats, 0, {});
  }, STATS);
  await expect(page.locator('.recapList').getByText('<img src=x onerror=alert(1)>')).toBeAttached(); // in the (hidden) top lists
  await expect(page.locator('#content img')).toHaveCount(0);
  expect(dialogs).toEqual([]);
});

test('shows the "in the making" teaser before December', async ({ page }) => {
  await page.evaluate(() => {
    document.getElementById('content').innerHTML = window.recapRenderTeaserHtml(2026, 12);
  });
  await expect(page.locator('#content')).toContainText('2026 Music Recap');
  await expect(page.locator('#content')).toContainText('12 days to go');
});

test('slide row: wide current slide with a flush picture, two narrow previews, no opacity on text', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no slide-in animation while measuring
  await page.evaluate((stats) => {
    document.getElementById('content').innerHTML = window.recapRenderPageHtml(stats, 1, {});
  }, STATS);
  const slides = page.locator('.recapSlide');
  await expect(slides).toHaveCount(3);
  const [wide, first, second] = await Promise.all([0, 1, 2].map((i) => slides.nth(i).boundingBox()));
  if (!wide || !first || !second) throw new Error('slides are not laid out');
  expect(wide.width).toBeGreaterThan(first.width * 2);
  expect(Math.abs(first.width - second.width)).toBeLessThan(1);
  expect(wide.x).toBeLessThan(first.x);

  const pic = await slides.nth(0).locator('.recapPic').boundingBox();
  if (!pic) throw new Error('no picture');
  expect(Math.abs(pic.x - wide.x)).toBeLessThan(1);
  expect(Math.abs(pic.y - wide.y)).toBeLessThan(1);
  expect(Math.abs(pic.height - wide.height)).toBeLessThan(1);
  await expect(slides.nth(0).locator('.recapPicInitial')).toHaveText('A');

  await expect(page.getByRole('region', { name: 'Your 2026 story' })).toBeVisible();
  await expect(page.getByRole('group', { name: '2 of 6: Your top artist' })).toBeVisible();
  await expect(page.getByRole('group', { name: '3 of 6: Minutes listened' })).toBeVisible();
  await expect(page.getByRole('group', { name: '4 of 6: Top-song quiz' })).toBeVisible();

  const textOpacities = await page.evaluate(() => Array.from(document.querySelectorAll('#content *'))
    .filter((el) => el.childNodes.length && Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim()))
    .map((el) => getComputedStyle(el).opacity)
    .filter((o) => o !== '1'));
  expect(textOpacities).toEqual([]);
});

test('every slide fits its spot without overflowing the card', async ({ page }) => {
  for (let index = 0; index < 6; index++) {
    await page.evaluate(({ stats, index }) => {
      const quiz = { options: window.recapQuizOptions(stats, () => 0), answer: 0 };
      document.getElementById('content').innerHTML = window.recapRenderSlidesHtml(stats, index, { quiz });
    }, { stats: STATS, index });
    const overflow = await page.evaluate(() => Array.from(document.querySelectorAll('.recapSlideBody'))
      .filter((body) => body.scrollHeight > body.clientHeight + 1)
      .map((body) => body.closest('.recapSlide').getAttribute('aria-label')));
    expect(overflow).toEqual([]);
  }
});

// ---------------------------------------------------------------------------------------------
// init() against a minimal MediaMonkey stand-in, with Playwright's fake clock driving the timers
// ---------------------------------------------------------------------------------------------

const SHELL = `
  <div class="flex column fill">
    <div><label>Year</label><div data-id="cbYear"><input type="text" readonly></div><button data-id="btnRecalculate">Recalculate</button></div>
    <div data-id="recapContent" class="recapContent"></div>
    <div data-id="lblFooter" class="recapFooter" aria-live="polite"></div>
    <div><button data-id="btnClose">Close</button></div>
  </div>`;

/**
 * Opens the dialog: shell + stand-ins for exactly the MediaMonkey globals the dialog may use, then init().
 * images: 'instant' (resolve at once), 'manual' (resolve via window.resolveImages(url)), or 'none' (helpers absent).
 */
async function openDialog(page, { images = 'instant', reducedMotion = 'no-preference', holdRange = false } = {}) {
  await page.emulateMedia({ reducedMotion });
  await page.clock.install({ time: new Date('2026-12-03T10:00:00') });
  await page.clock.pauseAt(new Date('2026-12-03T10:00:01')); // from here time moves only with runFor()
  await page.setContent(`<!DOCTYPE html><html lang="en"><head><style>${DIALOG_STYLE}</style></head><body>${SHELL}</body></html>`);
  await page.evaluate(({ stats, images, pixel, holdRange }) => {
    const w = /** @type {any} */ (window);
    w.getAllUIElements = () => {
      const ui = {};
      document.querySelectorAll('[data-id]').forEach((el) => { ui[el.getAttribute('data-id')] = el; });
      ui.cbYear.controlClass = { dataSource: null, focusedIndex: -1 };
      ui.btnRecalculate.controlClass = { disabled: false };
      return ui;
    };
    w.newStringList = () => { const items = []; return { items, add: (s) => items.push(s) }; };
    w.localPromise = (p) => p;
    w.localListen = (el, name, fn) => el.addEventListener(name, fn);
    w.requestTimeout = (cb, ms) => setTimeout(() => { if (!w._cleanUpCalled) cb(); }, ms);
    const range = { firstYear: 2025, lastYear: 2026 };
    // holdRange: the year range answers only when the test calls releaseRange().
    w.recapGetYearRange = holdRange ? () => new Promise((resolve) => { w.releaseRange = () => resolve(range); }) : async () => range;
    w.recapIsYearAvailable = () => true;
    w.recapDaysUntilAvailable = () => 0;
    w.statsCalls = [];
    w.recapGetYearStats = async (year) => { w.statsCalls.push(year); return { ...stats, year }; };
    w.imageCalls = [];
    w.pendingImages = [];
    w.resolveImages = (url) => { w.pendingImages.splice(0).forEach((resolve) => resolve(url)); };
    if (images !== 'none') {
      const lookup = (kind) => (ref) => {
        w.imageCalls.push(kind + ':' + ref);
        return images === 'instant' ? Promise.resolve(pixel) : new Promise((resolve) => w.pendingImages.push(resolve));
      };
      w.recapArtistImage = lookup('artist');
      w.recapTrackImage = lookup('track');
    }
  }, { stats: STATS, images, pixel: PIXEL, holdRange });
  await page.addScriptTag({ path: DIALOG_SCRIPT });
  await page.evaluate(() => /** @type {any} */ (window).init.call({}, {}));
  if (!holdRange)
    await expect(page.locator('.recapCarousel')).toBeVisible();
}

const wideLabel = (page) => page.locator('.recapSlideWide').getAttribute('aria-label');

test('init: names the Year box, shows the story, footer and status', async ({ page }) => {
  await openDialog(page);
  await expect(page.locator('[data-id="cbYear"] input')).toHaveAttribute('aria-label', 'Year');
  await expect(page.locator('[data-id="lblFooter"]')).toContainText('8,412 plays read in 120 ms');
  await expect(page.getByRole('status')).toHaveText('Your 2026 in music is ready.');
  expect(await wideLabel(page)).toBe('1 of 6: Artist race');
});

test('init: the race waits 1 s, steps one month per 700 ms, then auto-advance moves on', async ({ page }) => {
  await openDialog(page);
  const month = page.locator('.recapRaceMonth');
  await expect(month).toHaveText('January');
  // January: the escaped "<img ...>" artist leads; by June Adele does.
  await expect(page.locator('[data-race-part="list"] li').first()).toHaveText('<img src=x onerror=alert(1)>: 30 plays');
  await page.clock.runFor(1000 + 699);
  await expect(month).toHaveText('January'); // the start is delayed by one second
  await page.clock.runFor(1);
  await expect(month).toHaveText('February');
  await page.clock.runFor(700 * 4);
  await expect(month).toHaveText('June');
  // The screen-reader list is not rewritten on every step, only when the race stops.
  await expect(page.locator('[data-race-part="list"] li').first()).toHaveText('<img src=x onerror=alert(1)>: 30 plays');
  await page.clock.runFor(700 * 6);
  await expect(month).toHaveText('December');
  await expect(page.locator('[data-race-part="list"] li').first()).toHaveText('Adele: 412 plays');
  expect(await wideLabel(page)).toBe('1 of 6: Artist race');
  await page.clock.runFor(3000);
  expect(await wideLabel(page)).toBe('2 of 6: Your top artist');
  await page.clock.runFor(8000);
  expect(await wideLabel(page)).toBe('3 of 6: Minutes listened');
  // Automatic changes are not announced.
  await expect(page.getByRole('status')).toHaveText('Your 2026 in music is ready.');
});

test('init: Pause stops the race and the auto-advance; Play resumes', async ({ page }) => {
  await openDialog(page);
  await page.clock.runFor(1000 + 700);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeFocused();
  await page.clock.runFor(30000);
  await expect(page.locator('.recapRaceMonth')).toHaveText('February');
  // Paused: the screen-reader list shows the paused month, like the bars.
  await expect(page.locator('[data-race-part="list"] li').first()).toHaveText(/: 60 plays$/);
  expect(await wideLabel(page)).toBe('1 of 6: Artist race');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.clock.runFor(700);
  await expect(page.locator('.recapRaceMonth')).toHaveText('March');
});

test('init: previous/next buttons, dots and arrow keys move slides and announce them', async ({ page }) => {
  await openDialog(page);
  await page.getByRole('button', { name: 'Next' }).click();
  expect(await wideLabel(page)).toBe('2 of 6: Your top artist');
  await expect(page.getByRole('button', { name: 'Next' })).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Slide 2 of 6: Your top artist');
  await page.getByRole('button', { name: 'Previous' }).click();
  await page.getByRole('button', { name: 'Previous' }).click();
  expect(await wideLabel(page)).toBe('6 of 6: Your Music Recap poster');
  await expect(page.getByRole('button', { name: 'Slide 6 of 6: Your Music Recap poster' })).toHaveAttribute('aria-current', 'true');

  await page.getByRole('region', { name: 'Your 2026 story' }).focus();
  await page.keyboard.press('ArrowRight');
  expect(await wideLabel(page)).toBe('1 of 6: Artist race');
  await page.keyboard.press('ArrowLeft');
  expect(await wideLabel(page)).toBe('6 of 6: Your Music Recap poster');

  await page.getByRole('button', { name: 'Slide 3 of 6: Minutes listened' }).click();
  expect(await wideLabel(page)).toBe('3 of 6: Minutes listened');
  await expect(page.getByRole('button', { name: 'Slide 3 of 6: Minutes listened' })).toBeFocused();
});

test('init: the quiz holds the slideshow until answered, then reveals the #1 song', async ({ page }) => {
  await openDialog(page);
  await page.getByRole('button', { name: 'Slide 4 of 6: Top-song quiz' }).click();
  await page.clock.runFor(30000);
  expect(await wideLabel(page)).toBe('4 of 6: Top-song quiz');
  const options = page.locator('.recapQuizOption');
  await expect(options).toHaveCount(4);
  await expect(options.filter({ hasText: 'Hello — Adele' })).toHaveCount(1);
  const wrong = options.filter({ hasNotText: 'Hello — Adele' }).first();
  const wrongText = String(await wrong.textContent());
  await wrong.click();
  await expect(page.locator('.recapQuizResult')).toHaveText('Not quite. Your #1 song was Hello by Adele, with 96 plays.');
  await expect(page.getByRole('status')).toHaveText('Not quite. Your #1 song was Hello by Adele, with 96 plays.');
  await expect(page.locator('.recapQuizRight')).toContainText('Hello — Adele');
  await expect(page.locator('.recapQuizWrong')).toContainText(wrongText);
  await expect(page.locator('.recapQuizWrong')).toBeFocused();
  await page.clock.runFor(8000);
  expect(await wideLabel(page)).toBe('5 of 6: Your top songs');
});

test('init: the slideshow ends on the last slide; Play there starts again from the race', async ({ page }) => {
  await openDialog(page);
  await page.getByRole('button', { name: 'Slide 5 of 6: Your top songs' }).click();
  await page.clock.runFor(8000);
  expect(await wideLabel(page)).toBe('6 of 6: Your Music Recap poster');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.clock.runFor(60000);
  expect(await wideLabel(page)).toBe('6 of 6: Your Music Recap poster');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  expect(await wideLabel(page)).toBe('1 of 6: Artist race');
  await expect(page.locator('.recapRaceMonth')).toHaveText('January');
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
});

test('init: reduced motion shows the final race month with Replay, and nothing moves on its own', async ({ page }) => {
  await openDialog(page, { reducedMotion: 'reduce' });
  await expect(page.locator('.recapRaceMonth')).toHaveText('December');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.clock.runFor(60000);
  expect(await wideLabel(page)).toBe('1 of 6: Artist race');
  await expect(page.locator('.recapRaceMonth')).toHaveText('December');
  await page.getByRole('button', { name: 'Replay' }).click();
  await expect(page.locator('.recapRaceMonth')).toHaveText('January');
  await page.clock.runFor(1000 + 700 * 11);
  await expect(page.locator('.recapRaceMonth')).toHaveText('December');
  expect(await wideLabel(page)).toBe('1 of 6: Artist race');
});

test('init: pictures fill in after the first render', async ({ page }) => {
  await openDialog(page);
  const pic = page.locator('.recapSlideWide .recapPic');
  await expect(pic.locator('img')).toHaveAttribute('alt', '');
  await expect(pic.locator('.recapPicInitial')).toHaveCount(1);
  const calls = await page.evaluate(() => /** @type {any} */ (window).imageCalls);
  expect(calls).toEqual(expect.arrayContaining(['artist:Adele', 'artist:Muse', 'track:11']));
});

test('init: the current year loads together with the year range, and only once', async ({ page }) => {
  await openDialog(page, { holdRange: true });
  // The range has not answered yet, but the current year's stats are already on their way.
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).statsCalls)).toEqual([2026]);
  await page.evaluate(() => /** @type {any} */ (window).releaseRange());
  await expect(page.locator('.recapCarousel')).toBeVisible();
  expect(await page.evaluate(() => /** @type {any} */ (window).statsCalls)).toEqual([2026]);
});

test('init: a picture that arrives after the year changed still fills that artist, without a second lookup', async ({ page }) => {
  await openDialog(page, { images: 'manual' });
  await expect(page.locator('.recapSlideWide .recapPicInitial')).toBeVisible();
  const calls = await page.evaluate(() => /** @type {any} */ (window).imageCalls.length);
  expect(calls).toBeGreaterThan(0);
  // Switch to 2025 (same artists and tracks in this fixture) while the 2026 lookups are still pending.
  await page.evaluate(() => {
    const cb = /** @type {any} */ (document.querySelector('[data-id="cbYear"]'));
    cb.controlClass.focusedIndex = 1;
    cb.dispatchEvent(new Event('change'));
  });
  await expect(page.getByRole('region', { name: 'Your 2025 story' })).toBeVisible();
  expect(await page.evaluate(() => /** @type {any} */ (window).imageCalls.length)).toBe(calls);
  // The answers of the 2026 lookups arrive: an artist's picture is the same in every year.
  await page.evaluate((pixel) => /** @type {any} */ (window).resolveImages(pixel), PIXEL);
  await expect(page.locator('.recapSlideWide img')).toHaveCount(1);
});

test('init: a picture MediaMonkey did not have is asked for again on the next year', async ({ page }) => {
  await openDialog(page, { images: 'manual' });
  await expect(page.locator('.recapSlideWide .recapPicInitial')).toBeVisible();
  const calls = await page.evaluate(() => /** @type {any} */ (window).imageCalls.length);
  // MediaMonkey has none of the pictures yet (e.g. never shown at a cached size this session).
  await page.evaluate(() => /** @type {any} */ (window).resolveImages(''));
  await page.clock.runFor(10);
  await page.evaluate(() => {
    const cb = /** @type {any} */ (document.querySelector('[data-id="cbYear"]'));
    cb.controlClass.focusedIndex = 1;
    cb.dispatchEvent(new Event('change'));
  });
  await expect(page.getByRole('region', { name: 'Your 2025 story' })).toBeVisible();
  // Same artists and tracks: each one is asked for again, and a picture MediaMonkey has now fills in.
  expect(await page.evaluate(() => /** @type {any} */ (window).imageCalls.length)).toBe(calls * 2);
  await page.evaluate((pixel) => /** @type {any} */ (window).resolveImages(pixel), PIXEL);
  await expect(page.locator('.recapSlideWide img')).toHaveCount(1);
});

test('init: works without the picture helper', async ({ page }) => {
  await openDialog(page, { images: 'none' });
  await expect(page.locator('.recapSlideWide .recapPicInitial')).toBeVisible();
  await expect(page.locator('.recapSlideWide img')).toHaveCount(0);
});
