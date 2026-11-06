'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const { load } = require('./moduleLoader');

const GENIUS_URL_AUGUST_BURNS_RED_MARTYR = 'https://genius.com/August-burns-red-martyr-lyrics';
const FIXTURE_PATH_AUGUST_BURNS_RED_MARTYR = path.resolve(__dirname, '../resources/August-burns-red-martyr-lyrics.html');

const GENIUS_URL_GUILT_TRIP_DUSK = 'https://genius.com/Guilt-trip-dusk-lyrics';
const FIXTURE_PATH_GUILT_TRIP_DUSK = path.resolve(__dirname, '../resources/Guilt-trip-dusk.html');

const GENIUS_URL_METALLICA_WELCOME_HOME_SANITARIUM = 'https://genius.com/Metallica-welcome-home-sanitarium-lyrics';
const FIXTURE_PATH_METALLICA_WELCOME_HOME_SANITARIUM = path.resolve(__dirname, '../resources/Metallica-welcome-home-sanitarium-lyrics.html');

const GENIUS_URL_MARILYN_MANSON_IRRESPONSIBLE_HATE_ANTHEM = 'https://genius.com/Marilyn-manson-irresponsible-hate-anthem-lyrics';
const FIXTURE_PATH_MARILYN_MANSON_IRRESPONSIBLE_HATE_ANTHEM = path.resolve(__dirname, '../resources/Marilyn-manson-irresponsible-hate-anthem-lyrics.html');

/**
 * Fetches the raw HTML of a URL, following up to one redirect.
 */
function fetchHtml(url) {
  return new Promise((resolve, reject) => {
    const options = {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
          'AppleWebKit/537.36 (KHTML, like Gecko) ' +
          'Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
      },
    };

    https.get(url, options, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return fetchHtml(res.headers.location).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      }
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}

/**
 * Returns the HTML for the Genius page, using a local fixture cache when available.
 * Fetches from the network and saves the fixture on first run.
 */
async function getHtml(url, fixturePath) {
  if (fs.existsSync(fixturePath)) {
    return fs.readFileSync(fixturePath, 'utf8');
  }
  const html = await fetchHtml(url);
  fs.writeFileSync(fixturePath, html, 'utf8');
  return html;
}

/**
 * Runs rGenius.onSuccess over the given HTML and returns the cleaned lyrics string.
 * <br> / <br/> tags are converted to newlines by cleanupLyrics.
 */
function parseLyrics(html) {
  let capturedLyrics = '';

  const { rGenius } = load({
    cleanupLyrics: (l) => l
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/&#x27;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    whatNext: (l) => { capturedLyrics = l; },
  });

  rGenius.onSuccess(html, null);
  return capturedLyrics;
}

// ---------------------------------------------------------------------------
// Integration test – Genius.com HTML (cached fixture after first fetch)
// ---------------------------------------------------------------------------
describe('rGenius.onSuccess – real Genius.com HTML (August Burns Red – Martyr)', () => {
  let lyrics;

  beforeAll(async () => {
    const html = await getHtml(GENIUS_URL_AUGUST_BURNS_RED_MARTYR, FIXTURE_PATH_AUGUST_BURNS_RED_MARTYR);
    lyrics = parseLyrics(html);
  }, 30_000);

  test('parses all lyric sections from the Genius page', () => {
    const expectedLyrics = fs
      .readFileSync(path.resolve(__dirname, '../resources/August-burns-red-martyr-lyrics.txt'), 'utf8')
      .replace(/\r\n/g, '\n')
      .trim();

    expect(lyrics).toBe(expectedLyrics);
  });
});

// ---------------------------------------------------------------------------
// Regression test – Metallica: Welcome Home (Sanitarium)
// ---------------------------------------------------------------------------
describe('rGenius.onSuccess – Metallica: Welcome Home (Sanitarium)', () => {
  let lyrics;

  beforeAll(async () => {
    const html = await getHtml(GENIUS_URL_METALLICA_WELCOME_HOME_SANITARIUM, FIXTURE_PATH_METALLICA_WELCOME_HOME_SANITARIUM);
    lyrics = parseLyrics(html);
  }, 30_000);

  test('matches the expected output fixture', () => {
    const expectedLyrics = fs
      .readFileSync(path.resolve(__dirname, '../resources/Metallica-welcome-home-sanitarium-lyrics.txt'), 'utf8')
      .replace(/\r\n/g, '\n')
      .trim();

    expect(lyrics).toBe(expectedLyrics);
  });
});

// ---------------------------------------------------------------------------
// Regression test – Marilyn Manson: Irresponsible Hate Anthem
// ---------------------------------------------------------------------------
describe('rGenius.onSuccess – Marilyn Manson: Irresponsible Hate Anthem', () => {
  let lyrics;

  beforeAll(async () => {
    const html = await getHtml(GENIUS_URL_MARILYN_MANSON_IRRESPONSIBLE_HATE_ANTHEM, FIXTURE_PATH_MARILYN_MANSON_IRRESPONSIBLE_HATE_ANTHEM);
    lyrics = parseLyrics(html);
  }, 30_000);

  test('matches the expected output fixture', () => {
    const expectedLyrics = fs
      .readFileSync(path.resolve(__dirname, '../resources/Marilyn-manson-irresponsible-hate-anthem-lyrics.txt'), 'utf8')
      .replace(/\r\n/g, '\n')
      .trim();

    expect(lyrics).toBe(expectedLyrics);
  });
});

// ---------------------------------------------------------------------------
// Integration test – Genius.com HTML (cached fixture after first fetch)
// ---------------------------------------------------------------------------
describe('rGenius.onSuccess – real Genius.com HTML (Guilt Trip – Dusk)', () => {
  let lyrics;

  beforeAll(async () => {
    const html = await getHtml(GENIUS_URL_GUILT_TRIP_DUSK, FIXTURE_PATH_GUILT_TRIP_DUSK);
    lyrics = parseLyrics(html);
  }, 30_000);

  test('parses all lyric sections from the Genius page', () => {
    const expectedLyrics = fs
      .readFileSync(path.resolve(__dirname, '../resources/Guilt-trip-dusk.txt'), 'utf8')
      .replace(/\r\n/g, '\n')
      .trim();

    expect(lyrics).toBe(expectedLyrics);
  });
});
