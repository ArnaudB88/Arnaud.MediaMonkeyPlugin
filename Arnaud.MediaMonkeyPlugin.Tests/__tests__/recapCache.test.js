'use strict';

const { loadRecap } = require('./recapLoader');

const DATA = 'C:\\Users\\me\\AppData\\Roaming\\MediaMonkey5\\';
const DIR = DATA + 'MusicRecap\\';

function ole(y, m, d) {
  return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
}

function fakeQueryResults(rows) {
  let index = 0;
  return {
    get eof() { return index >= rows.length; },
    next() { index++; },
    fieldByName(name) { return rows[index][name]; },
  };
}

// Fake MediaMonkey `app`: query results are served from a queue, files live in an in-memory map.
function fakeApp({ resultSets = [], files = {}, dirs = [], dataFolder = DATA, failSave = false, failLoad = false } = {}) {
  const queue = resultSets.slice();
  const folders = new Set(dirs);
  return {
    files,
    folders,
    db: {
      getQueryResultAsync: jest.fn(async () => fakeQueryResults(queue.shift() || [])),
    },
    filesystem: {
      getDataFolder: jest.fn(() => dataFolder),
      fileExistsAsync: jest.fn(async (p) => Object.prototype.hasOwnProperty.call(files, p)),
      loadTextFromFileAsync: jest.fn(async (p) => {
        if (failLoad) throw new Error('read error');
        return files[p];
      }),
      saveTextToFileAsync: jest.fn(async (p, text) => {
        if (failSave) throw new Error('disk full');
        files[p] = text;
      }),
      dirExistsAsync: jest.fn(async (p) => folders.has(p)),
      createFolderAsync: jest.fn(async (p) => { folders.add(p); }),
      deleteFolderAsync: jest.fn(async (p) => { folders.delete(p); }),
    },
  };
}

function statsStubs() {
  return {
    RECAP_SCHEMA_VERSION: 1,
    recapYearBoundsOle: (year) => ({ start: ole(year, 1, 1), end: ole(year + 1, 1, 1) }),
    recapOleToDate: (value) => new Date(Date.UTC(1899, 11, 30) + value * 86400000),
    // Records the idSong of every play it is given (helpers/recapStats.js owns the real one).
    recapStatsAccumulator: jest.fn((year) => {
      const ids = [];
      return {
        add: (row) => { ids.push(row.idSong); },
        finish: (now) => ({
          schemaVersion: 1,
          year,
          computedAt: now.toISOString(),
          totals: { plays: ids.length },
          topArtists: [], topTracks: [], topAlbums: [], topGenres: [], quizTracks: [], race: { artists: [] }, monthly: Array(12).fill(0), newcomers: null,
          meta: { rowCount: ids.length, queryMs: null },
          ids,
        }),
      };
    }),
  };
}

function load(app = fakeApp(), extra = {}) {
  return loadRecap(['helpers/recapData.js', 'helpers/recapCache.js'], {
    ...statsStubs(),
    app,
    window: { localPromise: (p) => p },
    ...extra,
  });
}

// Local-time dates, so "same calendar day" is independent of the machine's time zone.
const NOW = new Date(2026, 11, 3, 15, 30);
const SAME_DAY = new Date(2026, 11, 3, 0, 5).toISOString();
const PREVIOUS_DAY = new Date(2026, 11, 2, 23, 55).toISOString();

// The lists and monthly numbers every stats object has (recapIsValidStats checks them on a cached year).
const SHAPE = { topArtists: [], topTracks: [], topAlbums: [], topGenres: [], quizTracks: [], race: { artists: [] }, monthly: Array(12).fill(0), newcomers: null };

function entry(overrides = {}) {
  return { schemaVersion: 1, year: 2026, computedAt: SAME_DAY, totals: { plays: 3 }, ...structuredClone(SHAPE), meta: { rowCount: 3, queryMs: 12 }, ...overrides };
}

describe('recapCacheDir', () => {
  test('appends the addon folder to the data folder', () => {
    expect(load().recapCacheDir()).toBe(DIR);
  });

  test('adds a separator when the data folder has none', () => {
    const app = fakeApp({ dataFolder: 'D:\\MMData' });
    expect(load(app).recapCacheDir()).toBe('D:\\MMData\\MusicRecap\\');
  });
});

describe('recapIsFresh', () => {
  const ctx = load();

  test('a past year computed after it ended is always fresh', () => {
    expect(ctx.recapIsFresh(entry({ year: 2024, computedAt: '2025-01-02T10:00:00.000Z' }), 2024, NOW)).toBe(true);
  });

  test('a past year computed while it was still running is stale (its last plays are missing)', () => {
    expect(ctx.recapIsFresh(entry({ year: 2025, computedAt: new Date(2025, 11, 15, 12).toISOString() }), 2025, NOW)).toBe(false);
  });

  test('the current year is fresh on the day it was computed', () => {
    expect(ctx.recapIsFresh(entry(), 2026, NOW)).toBe(true);
  });

  test('the current year computed on a previous day is stale', () => {
    expect(ctx.recapIsFresh(entry({ computedAt: PREVIOUS_DAY }), 2026, NOW)).toBe(false);
  });

  test('the current year computed on the same day of another month or year is stale', () => {
    expect(ctx.recapIsFresh(entry({ computedAt: new Date(2026, 10, 3, 12).toISOString() }), 2026, NOW)).toBe(false);
    expect(ctx.recapIsFresh(entry({ computedAt: new Date(2025, 11, 3, 12).toISOString() }), 2026, NOW)).toBe(false);
  });

  test('a schema version mismatch is stale, even for a past year', () => {
    expect(ctx.recapIsFresh(entry({ schemaVersion: 0 }), 2024, NOW)).toBe(false);
    expect(ctx.recapIsFresh(entry({ schemaVersion: '1' }), 2026, NOW)).toBe(false);
  });

  test('a missing entry or a bad computedAt is stale', () => {
    expect(ctx.recapIsFresh(null, 2024, NOW)).toBe(false);
    expect(ctx.recapIsFresh(undefined, 2026, NOW)).toBe(false);
    expect(ctx.recapIsFresh(entry({ computedAt: 'not a date' }), 2026, NOW)).toBe(false);
    expect(ctx.recapIsFresh(entry({ computedAt: undefined }), 2026, NOW)).toBe(false);
  });
});

describe('recapLoadCache', () => {
  test('returns the parsed object', async () => {
    const app = fakeApp({ files: { [DIR + 'recap-2024.json']: JSON.stringify(entry({ year: 2024 })) } });
    expect(await load(app).recapLoadCache('recap-2024')).toEqual(entry({ year: 2024 }));
  });

  test.each(['{ broken', '', 'null', '42', '"text"'])('returns null for unusable content %p', async (text) => {
    const app = fakeApp({ files: { [DIR + 'recap-2024.json']: text } });
    expect(await load(app).recapLoadCache('recap-2024')).toBeNull();
  });

  test('reads with one native call, without checking that the file exists first', async () => {
    const app = fakeApp({ files: { [DIR + 'recap-2024.json']: '{"a":1}' } });
    expect(await load(app).recapLoadCache('recap-2024')).toEqual({ a: 1 });
    expect(await load(app).recapLoadCache('recap-1999')).toBeNull(); // missing: reads as empty
    expect(app.filesystem.fileExistsAsync).not.toHaveBeenCalled();
    expect(app.filesystem.loadTextFromFileAsync).toHaveBeenCalledTimes(2);
  });

  test('returns null when reading fails', async () => {
    const app = fakeApp({ files: { [DIR + 'recap-2024.json']: '{}' }, failLoad: true });
    expect(await load(app).recapLoadCache('recap-2024')).toBeNull();
  });
});

describe('recapSaveCache', () => {
  test('makes the cache folder when missing and writes JSON', async () => {
    const app = fakeApp();
    const ok = await load(app).recapSaveCache('recap-2024', { a: 1 });
    expect(ok).toBe(true);
    expect(app.filesystem.createFolderAsync).toHaveBeenCalledWith(DATA + 'MusicRecap');
    expect(app.filesystem.saveTextToFileAsync).toHaveBeenCalledWith(DIR + 'recap-2024.json', '{"a":1}');
    expect(JSON.parse(app.files[DIR + 'recap-2024.json'])).toEqual({ a: 1 });
  });

  test('checks the folder once per session, and again after a failed save', async () => {
    const app = fakeApp();
    const ctx = load(app);
    await ctx.recapSaveCache('recap-2024', { a: 1 });
    await ctx.recapSaveCache('recap-2025', { a: 2 });
    expect(app.filesystem.dirExistsAsync).toHaveBeenCalledTimes(1);
    app.filesystem.saveTextToFileAsync.mockRejectedValueOnce(new Error('folder removed'));
    expect(await ctx.recapSaveCache('recap-2026', { a: 3 })).toBe(false);
    await ctx.recapSaveCache('recap-2026', { a: 3 });
    expect(app.filesystem.dirExistsAsync).toHaveBeenCalledTimes(2);
  });

  test('does not make the folder again when it exists', async () => {
    const app = fakeApp({ dirs: [DATA + 'MusicRecap'] });
    expect(await load(app).recapSaveCache('recap-2024', { a: 1 })).toBe(true);
    expect(app.filesystem.createFolderAsync).not.toHaveBeenCalled();
  });

  test('returns false and logs instead of throwing on failure', async () => {
    const app = fakeApp({ failSave: true });
    const fakeConsole = { error: jest.fn(), log: jest.fn() };
    const ok = await load(app, { console: fakeConsole }).recapSaveCache('recap-2024', { a: 1 });
    expect(ok).toBe(false);
    expect(fakeConsole.error).toHaveBeenCalledTimes(1);
  });

  test('only ever writes inside the cache folder', async () => {
    const app = fakeApp();
    await load(app).recapSaveCache('recap-years', {});
    for (const call of app.filesystem.saveTextToFileAsync.mock.calls) {
      expect(call[0].startsWith(DIR)).toBe(true);
    }
  });
});

describe('recapIsValidStats', () => {
  const valid = () => entry({ year: 2024 });

  test('accepts the stats shape of the year asked for', () => {
    expect(load().recapIsValidStats(valid(), 2024)).toBe(true);
    expect(load().recapIsValidStats({ ...valid(), newcomers: { artists: 1, albums: 0, topArtists: [{ name: 'A' }], topAlbums: [] } }, 2024)).toBe(true);
  });

  test.each([
    ['another year', (e) => { e.year = 2023; }],
    ['no totals', (e) => { delete e.totals; }],
    ['totals.plays not a number', (e) => { e.totals.plays = '<b>3</b>'; }],
    ['a list that is a string', (e) => { e.topArtists = '<img src=x>'; }],
    ['a list item that is not an object', (e) => { e.topTracks = ['x']; }],
    ['no race artists', (e) => { e.race = {}; }],
    ['11 months', (e) => { e.monthly = Array(11).fill(0); }],
    ['a month that is not a number', (e) => { e.monthly[3] = 'x'; }],
    ['no newcomers field (an older shape)', (e) => { delete e.newcomers; }],
    ['newcomers that is a string', (e) => { e.newcomers = '<img src=x>'; }],
    ['newcomer artists that are a string', (e) => { e.newcomers = { artists: 1, albums: 0, topArtists: 'x', topAlbums: [] }; }],
    ['a newcomer album that is not an object', (e) => { e.newcomers = { artists: 0, albums: 1, topArtists: [], topAlbums: ['x'] }; }],
  ])('rejects %s', (_, change) => {
    const e = valid();
    change(e);
    expect(load().recapIsValidStats(e, 2024)).toBe(false);
  });

  test.each([null, 42, 'text', []])('rejects %p', (v) => {
    expect(load().recapIsValidStats(v, 2024)).toBe(false);
  });
});

describe('recapGetYearStats', () => {
  // The earlier query (no earlier plays), the songs query, then the plays query.
  const playRows = [[], [{ ID: 1 }, { ID: 2 }], [{ IDSong: 1, PlayDate: ole(2026, 3, 1) }, { IDSong: 2, PlayDate: ole(2026, 4, 1) }]];

  test('serves a cached past year without any database call', async () => {
    const cached = entry({ year: 2024, computedAt: '2025-01-02T10:00:00.000Z' });
    const app = fakeApp({ files: { [DIR + 'recap-2024.json']: JSON.stringify(cached) } });
    const ctx = load(app);
    const stats = await ctx.recapGetYearStats(2024, { now: NOW });
    expect(stats).toEqual({ ...cached, meta: { ...cached.meta, fromCache: true } });
    expect(app.db.getQueryResultAsync).not.toHaveBeenCalled();
    expect(ctx.recapStatsAccumulator).not.toHaveBeenCalled();
    expect(app.filesystem.saveTextToFileAsync).not.toHaveBeenCalled();
  });

  test('serves the current year from cache when computed today', async () => {
    const app = fakeApp({ files: { [DIR + 'recap-2026.json']: JSON.stringify(entry()) } });
    const stats = await load(app).recapGetYearStats(2026, { now: NOW });
    expect(stats.meta.fromCache).toBe(true);
    expect(app.db.getQueryResultAsync).not.toHaveBeenCalled();
  });

  test('recomputes a current year cached on a previous day with the earlier, songs and plays queries', async () => {
    const app = fakeApp({
      resultSets: playRows,
      files: { [DIR + 'recap-2026.json']: JSON.stringify(entry({ computedAt: PREVIOUS_DAY })) },
    });
    const ctx = load(app);
    const stats = await ctx.recapGetYearStats(2026, { now: NOW });
    expect(app.db.getQueryResultAsync.mock.calls).toEqual([[ctx.recapBuildEarlierQuery(2026)], [ctx.recapBuildSongsQuery(2026)], [ctx.recapBuildPlaysQuery(2026)]]);
    expect(stats.ids).toEqual([1, 2]);
    expect(stats.year).toBe(2026);
    expect(stats.computedAt).toBe(NOW.toISOString());
    expect(stats.meta.rowCount).toBe(2);
    expect(typeof stats.meta.queryMs).toBe('number');
    expect(stats.meta.queryMs).toBeGreaterThanOrEqual(0);
    expect(stats.meta.fromCache).toBe(false);
    expect(JSON.parse(app.files[DIR + 'recap-2026.json'])).toEqual(stats);
  });

  test('recomputes when nothing is cached', async () => {
    const app = fakeApp({ resultSets: playRows });
    const stats = await load(app).recapGetYearStats(2025, { now: NOW });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(3);
    expect(stats.year).toBe(2025);
    expect(app.files[DIR + 'recap-2025.json']).toBeDefined();
  });

  test('recomputes on a schema version mismatch', async () => {
    const app = fakeApp({
      resultSets: playRows,
      files: { [DIR + 'recap-2024.json']: JSON.stringify(entry({ year: 2024, schemaVersion: 0 })) },
    });
    const stats = await load(app).recapGetYearStats(2024, { now: NOW });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(3);
    expect(stats.schemaVersion).toBe(1);
    expect(JSON.parse(app.files[DIR + 'recap-2024.json']).schemaVersion).toBe(1);
  });

  test('recomputes a fresh cached year whose shape is wrong (edited or damaged file)', async () => {
    const bad = entry({ year: 2024, computedAt: '2025-01-02T10:00:00.000Z', topArtists: '<img src=x onerror=alert(1)>' });
    const app = fakeApp({ resultSets: playRows, files: { [DIR + 'recap-2024.json']: JSON.stringify(bad) } });
    const stats = await load(app).recapGetYearStats(2024, { now: NOW });
    expect(stats.meta.fromCache).toBe(false);
    expect(stats.topArtists).toEqual([]);
  });

  test('recomputes when the cache file is corrupt', async () => {
    const app = fakeApp({ resultSets: playRows, files: { [DIR + 'recap-2024.json']: '{"schemaVersion":1,' } });
    const stats = await load(app).recapGetYearStats(2024, { now: NOW });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(3);
    expect(stats.meta.fromCache).toBe(false);
  });

  test('force recomputes even when the cache is fresh', async () => {
    const app = fakeApp({
      resultSets: playRows,
      files: { [DIR + 'recap-2024.json']: JSON.stringify(entry({ year: 2024 })) },
    });
    const stats = await load(app).recapGetYearStats(2024, { force: true, now: NOW });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(3);
    expect(stats.meta.fromCache).toBe(false);
    expect(JSON.parse(app.files[DIR + 'recap-2024.json']).meta.rowCount).toBe(2);
  });

  test('still returns the stats when saving fails', async () => {
    const app = fakeApp({ resultSets: playRows, failSave: true });
    const fakeConsole = { error: jest.fn(), log: jest.fn() };
    const stats = await load(app, { console: fakeConsole }).recapGetYearStats(2024, { now: NOW });
    expect(stats.meta.rowCount).toBe(2);
    expect(fakeConsole.error).toHaveBeenCalledTimes(1);
  });

  test('does not cache an empty current year (its first play shows up right away), but does cache an empty past year', async () => {
    const app = fakeApp({ resultSets: [[], [], [], []] });
    const ctx = load(app);
    expect((await ctx.recapGetYearStats(2026, { now: NOW })).meta.rowCount).toBe(0);
    expect(app.files[DIR + 'recap-2026.json']).toBeUndefined();
    await ctx.recapGetYearStats(2025, { now: NOW });
    expect(app.files[DIR + 'recap-2025.json']).toBeDefined();
  });

  test('defaults options and now', async () => {
    const app = fakeApp({ resultSets: [[]] });
    const stats = await load(app).recapGetYearStats(2020);
    expect(stats.meta.rowCount).toBe(0);
    expect(Number.isNaN(Date.parse(stats.computedAt))).toBe(false);
  });

  test('rejects an invalid year without touching cache or database', async () => {
    const app = fakeApp();
    await expect(load(app).recapGetYearStats('2024', { now: NOW })).rejects.toThrow(/invalid year/);
    expect(app.filesystem.fileExistsAsync).not.toHaveBeenCalled();
    expect(app.db.getQueryResultAsync).not.toHaveBeenCalled();
  });
});

describe('recapGetYearRange', () => {
  const rangeRows = [[{ FirstPlay: ole(2018, 5, 1), LastPlay: ole(2026, 12, 1) }]];

  test('queries and caches the range when nothing is cached', async () => {
    const app = fakeApp({ resultSets: rangeRows });
    const ctx = load(app);
    expect(await ctx.recapGetYearRange({ now: NOW })).toEqual({ firstYear: 2018, lastYear: 2026 });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledWith(ctx.RECAP_YEARS_QUERY);
    expect(JSON.parse(app.files[DIR + 'recap-years.json'])).toEqual({
      schemaVersion: 1, computedAt: NOW.toISOString(), firstYear: 2018, lastYear: 2026,
    });
  });

  test('serves a range cached today without any database call', async () => {
    const cached = { schemaVersion: 1, computedAt: SAME_DAY, firstYear: 2010, lastYear: 2026 };
    const app = fakeApp({ files: { [DIR + 'recap-years.json']: JSON.stringify(cached) } });
    expect(await load(app).recapGetYearRange({ now: NOW })).toEqual({ firstYear: 2010, lastYear: 2026 });
    expect(app.db.getQueryResultAsync).not.toHaveBeenCalled();
  });

  test('requeries a range cached on a previous day', async () => {
    const cached = { schemaVersion: 1, computedAt: PREVIOUS_DAY, firstYear: 2010, lastYear: 2025 };
    const app = fakeApp({ resultSets: rangeRows, files: { [DIR + 'recap-years.json']: JSON.stringify(cached) } });
    expect(await load(app).recapGetYearRange({ now: NOW })).toEqual({ firstYear: 2018, lastYear: 2026 });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(1);
  });

  test('requeries on schema mismatch, malformed years or force', async () => {
    const cases = [
      [{ schemaVersion: 0, computedAt: SAME_DAY, firstYear: 2010, lastYear: 2026 }, {}],
      [{ schemaVersion: 1, computedAt: SAME_DAY, firstYear: null, lastYear: 2026 }, {}],
      [{ schemaVersion: 1, computedAt: SAME_DAY, firstYear: 2010, lastYear: 2026 }, { force: true }],
    ];
    for (const [cached, options] of cases) {
      const app = fakeApp({ resultSets: rangeRows, files: { [DIR + 'recap-years.json']: JSON.stringify(cached) } });
      expect(await load(app).recapGetYearRange({ ...options, now: NOW })).toEqual({ firstYear: 2018, lastYear: 2026 });
      expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(1);
    }
  });

  test('returns null for an empty Played table and caches nothing', async () => {
    const app = fakeApp({ resultSets: [[{ FirstPlay: null, LastPlay: null }]] });
    expect(await load(app).recapGetYearRange({ now: NOW })).toBeNull();
    expect(app.filesystem.saveTextToFileAsync).not.toHaveBeenCalled();
  });
});

describe('uninstall.js', () => {
  function runUninstall(app, extra = {}) {
    return loadRecap(['uninstall.js'], { app, window: { localPromise: (p) => p }, ...extra });
  }

  test('removes the cache folder without touching the database', async () => {
    const app = fakeApp({ dirs: [DATA + 'MusicRecap'] });
    const ctx = runUninstall(app);
    expect(await ctx.recapUninstallPromise).toBe(true);
    expect(app.filesystem.deleteFolderAsync).toHaveBeenCalledTimes(1);
    expect(app.filesystem.deleteFolderAsync).toHaveBeenCalledWith(DATA + 'MusicRecap', false, false, true);
    expect(app.db.getQueryResultAsync).not.toHaveBeenCalled();
  });

  test('does nothing when the folder does not exist', async () => {
    const app = fakeApp();
    expect(await runUninstall(app).recapUninstallPromise).toBe(false);
    expect(app.filesystem.deleteFolderAsync).not.toHaveBeenCalled();
  });

  test.each(['MediaMonkey5\\', '.\\', '/data/', 'file:///C:/data/'])('does nothing when the data folder is not an absolute drive or UNC path: %p', async (dataFolder) => {
    const app = fakeApp({ dataFolder, dirs: [dataFolder + 'MusicRecap'] });
    expect(await runUninstall(app).recapUninstallPromise).toBe(false);
    expect(app.filesystem.deleteFolderAsync).not.toHaveBeenCalled();
  });

  test('removes the cache folder below a UNC data folder', async () => {
    const app = fakeApp({ dataFolder: '\\\\server\\share\\MM\\', dirs: ['\\\\server\\share\\MM\\MusicRecap'] });
    expect(await runUninstall(app).recapUninstallPromise).toBe(true);
    expect(app.filesystem.deleteFolderAsync).toHaveBeenCalledWith('\\\\server\\share\\MM\\MusicRecap', false, false, true);
  });

  test('does nothing when the data folder is unknown', async () => {
    const app = fakeApp({ dataFolder: '' });
    expect(await runUninstall(app).recapUninstallPromise).toBe(false);
    expect(app.filesystem.dirExistsAsync).not.toHaveBeenCalled();
    expect(app.filesystem.deleteFolderAsync).not.toHaveBeenCalled();
  });

  test('logs and resolves false when removal fails', async () => {
    const app = fakeApp({ dirs: [DATA + 'MusicRecap'] });
    app.filesystem.deleteFolderAsync.mockImplementation(async () => { throw new Error('locked'); });
    const fakeConsole = { error: jest.fn(), log: jest.fn() };
    expect(await runUninstall(app, { console: fakeConsole }).recapUninstallPromise).toBe(false);
    expect(fakeConsole.error).toHaveBeenCalledTimes(1);
  });
});

describe('recapIsYearAvailable / recapDaysUntilAvailable (opens on December 1st)', () => {
  const ctx = load();

  test.each([
    [2026, new Date(2026, 10, 30, 23, 59), false, 1],  // November 30th: tomorrow
    [2026, new Date(2026, 11, 1, 0, 0), true, 0],      // December 1st, midnight
    [2026, new Date(2026, 11, 31, 23, 59), true, 0],
    [2026, new Date(2026, 0, 1, 9, 0), false, 334],    // January 1st
    [2025, new Date(2026, 0, 1, 9, 0), true, 0],       // previous years are always available
    [2020, new Date(2026, 5, 15), true, 0],
    [2027, new Date(2026, 11, 3), false, 363]          // a future year
  ])('year %p at %p -> available %p, %p days to go', (year, now, available, days) => {
    expect(ctx.recapIsYearAvailable(year, now)).toBe(available);
    expect(ctx.recapDaysUntilAvailable(year, now)).toBe(days);
  });
});
