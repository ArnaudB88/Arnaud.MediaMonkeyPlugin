'use strict';

const { loadWrapped } = require('./wrappedLoader');

const DATA = 'C:\\Users\\me\\AppData\\Roaming\\MediaMonkey5\\';
const DIR = DATA + 'ArnaudWrapped\\';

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
    WRAPPED_SCHEMA_VERSION: 1,
    wrappedYearBoundsOle: (year) => ({ start: ole(year, 1, 1), end: ole(year + 1, 1, 1) }),
    wrappedOleToDate: (value) => new Date(Date.UTC(1899, 11, 30) + value * 86400000),
    computeWrappedStats: jest.fn((rows, year, now) => ({
      schemaVersion: 1,
      year,
      computedAt: now.toISOString(),
      totals: { plays: rows.length },
      meta: { rowCount: rows.length, queryMs: null },
    })),
  };
}

function load(app = fakeApp(), extra = {}) {
  return loadWrapped(['helpers/wrappedData.js', 'helpers/wrappedCache.js'], {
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

function entry(overrides = {}) {
  return { schemaVersion: 1, year: 2026, computedAt: SAME_DAY, totals: { plays: 3 }, meta: { rowCount: 3, queryMs: 12 }, ...overrides };
}

describe('wrappedCacheDir', () => {
  test('appends the addon folder to the data folder', () => {
    expect(load().wrappedCacheDir()).toBe(DIR);
  });

  test('adds a separator when the data folder has none', () => {
    const app = fakeApp({ dataFolder: 'D:\\MMData' });
    expect(load(app).wrappedCacheDir()).toBe('D:\\MMData\\ArnaudWrapped\\');
  });
});

describe('wrappedIsFresh', () => {
  const ctx = load();

  test('a past year computed after it ended is always fresh', () => {
    expect(ctx.wrappedIsFresh(entry({ year: 2024, computedAt: '2025-01-02T10:00:00.000Z' }), 2024, NOW)).toBe(true);
  });

  test('a past year computed while it was still running is stale (its last plays are missing)', () => {
    expect(ctx.wrappedIsFresh(entry({ year: 2025, computedAt: new Date(2025, 11, 15, 12).toISOString() }), 2025, NOW)).toBe(false);
  });

  test('the current year is fresh on the day it was computed', () => {
    expect(ctx.wrappedIsFresh(entry(), 2026, NOW)).toBe(true);
  });

  test('the current year computed on a previous day is stale', () => {
    expect(ctx.wrappedIsFresh(entry({ computedAt: PREVIOUS_DAY }), 2026, NOW)).toBe(false);
  });

  test('the current year computed on the same day of another month or year is stale', () => {
    expect(ctx.wrappedIsFresh(entry({ computedAt: new Date(2026, 10, 3, 12).toISOString() }), 2026, NOW)).toBe(false);
    expect(ctx.wrappedIsFresh(entry({ computedAt: new Date(2025, 11, 3, 12).toISOString() }), 2026, NOW)).toBe(false);
  });

  test('a schema version mismatch is stale, even for a past year', () => {
    expect(ctx.wrappedIsFresh(entry({ schemaVersion: 0 }), 2024, NOW)).toBe(false);
    expect(ctx.wrappedIsFresh(entry({ schemaVersion: '1' }), 2026, NOW)).toBe(false);
  });

  test('a missing entry or a bad computedAt is stale', () => {
    expect(ctx.wrappedIsFresh(null, 2024, NOW)).toBe(false);
    expect(ctx.wrappedIsFresh(undefined, 2026, NOW)).toBe(false);
    expect(ctx.wrappedIsFresh(entry({ computedAt: 'not a date' }), 2026, NOW)).toBe(false);
    expect(ctx.wrappedIsFresh(entry({ computedAt: undefined }), 2026, NOW)).toBe(false);
  });
});

describe('wrappedLoadCache', () => {
  test('returns the parsed object', async () => {
    const app = fakeApp({ files: { [DIR + 'wrapped-2024.json']: JSON.stringify(entry({ year: 2024 })) } });
    expect(await load(app).wrappedLoadCache('wrapped-2024')).toEqual(entry({ year: 2024 }));
  });

  test('returns null for a missing file without reading it', async () => {
    const app = fakeApp();
    expect(await load(app).wrappedLoadCache('wrapped-2024')).toBeNull();
    expect(app.filesystem.loadTextFromFileAsync).not.toHaveBeenCalled();
  });

  test.each(['{ broken', '', 'null', '42', '"text"'])('returns null for unusable content %p', async (text) => {
    const app = fakeApp({ files: { [DIR + 'wrapped-2024.json']: text } });
    expect(await load(app).wrappedLoadCache('wrapped-2024')).toBeNull();
  });

  test('returns null when reading fails', async () => {
    const app = fakeApp({ files: { [DIR + 'wrapped-2024.json']: '{}' }, failLoad: true });
    expect(await load(app).wrappedLoadCache('wrapped-2024')).toBeNull();
  });
});

describe('wrappedSaveCache', () => {
  test('makes the cache folder when missing and writes JSON', async () => {
    const app = fakeApp();
    const ok = await load(app).wrappedSaveCache('wrapped-2024', { a: 1 });
    expect(ok).toBe(true);
    expect(app.filesystem.createFolderAsync).toHaveBeenCalledWith(DATA + 'ArnaudWrapped');
    expect(app.filesystem.saveTextToFileAsync).toHaveBeenCalledWith(DIR + 'wrapped-2024.json', '{"a":1}');
    expect(JSON.parse(app.files[DIR + 'wrapped-2024.json'])).toEqual({ a: 1 });
  });

  test('does not make the folder again when it exists', async () => {
    const app = fakeApp({ dirs: [DATA + 'ArnaudWrapped'] });
    expect(await load(app).wrappedSaveCache('wrapped-2024', { a: 1 })).toBe(true);
    expect(app.filesystem.createFolderAsync).not.toHaveBeenCalled();
  });

  test('returns false and logs instead of throwing on failure', async () => {
    const app = fakeApp({ failSave: true });
    const fakeConsole = { error: jest.fn(), log: jest.fn() };
    const ok = await load(app, { console: fakeConsole }).wrappedSaveCache('wrapped-2024', { a: 1 });
    expect(ok).toBe(false);
    expect(fakeConsole.error).toHaveBeenCalledTimes(1);
  });

  test('only ever writes inside the cache folder', async () => {
    const app = fakeApp();
    await load(app).wrappedSaveCache('wrapped-years', {});
    for (const call of app.filesystem.saveTextToFileAsync.mock.calls) {
      expect(call[0].startsWith(DIR)).toBe(true);
    }
  });
});

describe('wrappedGetYearStats', () => {
  const playRows = [[{ IDSong: 1, PlayDate: ole(2026, 3, 1) }, { IDSong: 2, PlayDate: ole(2026, 4, 1) }]];

  test('serves a cached past year without any database call', async () => {
    const cached = entry({ year: 2024, computedAt: '2025-01-02T10:00:00.000Z' });
    const app = fakeApp({ files: { [DIR + 'wrapped-2024.json']: JSON.stringify(cached) } });
    const ctx = load(app);
    const stats = await ctx.wrappedGetYearStats(2024, { now: NOW });
    expect(stats).toEqual({ ...cached, meta: { ...cached.meta, fromCache: true } });
    expect(app.db.getQueryResultAsync).not.toHaveBeenCalled();
    expect(ctx.computeWrappedStats).not.toHaveBeenCalled();
    expect(app.filesystem.saveTextToFileAsync).not.toHaveBeenCalled();
  });

  test('serves the current year from cache when computed today', async () => {
    const app = fakeApp({ files: { [DIR + 'wrapped-2026.json']: JSON.stringify(entry()) } });
    const stats = await load(app).wrappedGetYearStats(2026, { now: NOW });
    expect(stats.meta.fromCache).toBe(true);
    expect(app.db.getQueryResultAsync).not.toHaveBeenCalled();
  });

  test('recomputes a current year cached on a previous day with exactly one query', async () => {
    const app = fakeApp({
      resultSets: playRows,
      files: { [DIR + 'wrapped-2026.json']: JSON.stringify(entry({ computedAt: PREVIOUS_DAY })) },
    });
    const ctx = load(app);
    const stats = await ctx.wrappedGetYearStats(2026, { now: NOW });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(1);
    expect(app.db.getQueryResultAsync).toHaveBeenCalledWith(ctx.wrappedBuildYearQuery(2026));
    expect(ctx.computeWrappedStats).toHaveBeenCalledTimes(1);
    const [rows, year, now] = ctx.computeWrappedStats.mock.calls[0];
    expect(rows.map((r) => r.idSong)).toEqual([1, 2]);
    expect(year).toBe(2026);
    expect(now).toBe(NOW);
    expect(stats.computedAt).toBe(NOW.toISOString());
    expect(stats.meta.rowCount).toBe(2);
    expect(typeof stats.meta.queryMs).toBe('number');
    expect(stats.meta.queryMs).toBeGreaterThanOrEqual(0);
    expect(stats.meta.fromCache).toBe(false);
    expect(JSON.parse(app.files[DIR + 'wrapped-2026.json'])).toEqual(stats);
  });

  test('recomputes when nothing is cached', async () => {
    const app = fakeApp({ resultSets: playRows });
    const stats = await load(app).wrappedGetYearStats(2025, { now: NOW });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(1);
    expect(stats.year).toBe(2025);
    expect(app.files[DIR + 'wrapped-2025.json']).toBeDefined();
  });

  test('recomputes on a schema version mismatch', async () => {
    const app = fakeApp({
      resultSets: playRows,
      files: { [DIR + 'wrapped-2024.json']: JSON.stringify(entry({ year: 2024, schemaVersion: 0 })) },
    });
    const stats = await load(app).wrappedGetYearStats(2024, { now: NOW });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(1);
    expect(stats.schemaVersion).toBe(1);
    expect(JSON.parse(app.files[DIR + 'wrapped-2024.json']).schemaVersion).toBe(1);
  });

  test('recomputes when the cache file is corrupt', async () => {
    const app = fakeApp({ resultSets: playRows, files: { [DIR + 'wrapped-2024.json']: '{"schemaVersion":1,' } });
    const stats = await load(app).wrappedGetYearStats(2024, { now: NOW });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(1);
    expect(stats.meta.fromCache).toBe(false);
  });

  test('force recomputes even when the cache is fresh, with exactly one query', async () => {
    const app = fakeApp({
      resultSets: playRows,
      files: { [DIR + 'wrapped-2024.json']: JSON.stringify(entry({ year: 2024 })) },
    });
    const stats = await load(app).wrappedGetYearStats(2024, { force: true, now: NOW });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(1);
    expect(stats.meta.fromCache).toBe(false);
    expect(JSON.parse(app.files[DIR + 'wrapped-2024.json']).meta.rowCount).toBe(2);
  });

  test('still returns the stats when saving fails', async () => {
    const app = fakeApp({ resultSets: playRows, failSave: true });
    const fakeConsole = { error: jest.fn(), log: jest.fn() };
    const stats = await load(app, { console: fakeConsole }).wrappedGetYearStats(2024, { now: NOW });
    expect(stats.meta.rowCount).toBe(2);
    expect(fakeConsole.error).toHaveBeenCalledTimes(1);
  });

  test('defaults options and now', async () => {
    const app = fakeApp({ resultSets: [[]] });
    const stats = await load(app).wrappedGetYearStats(2020);
    expect(stats.meta.rowCount).toBe(0);
    expect(Number.isNaN(Date.parse(stats.computedAt))).toBe(false);
  });

  test('rejects an invalid year without touching cache or database', async () => {
    const app = fakeApp();
    await expect(load(app).wrappedGetYearStats('2024', { now: NOW })).rejects.toThrow(/invalid year/);
    expect(app.filesystem.fileExistsAsync).not.toHaveBeenCalled();
    expect(app.db.getQueryResultAsync).not.toHaveBeenCalled();
  });
});

describe('wrappedGetYearRange', () => {
  const rangeRows = [[{ FirstPlay: ole(2018, 5, 1), LastPlay: ole(2026, 12, 1) }]];

  test('queries and caches the range when nothing is cached', async () => {
    const app = fakeApp({ resultSets: rangeRows });
    const ctx = load(app);
    expect(await ctx.wrappedGetYearRange({ now: NOW })).toEqual({ firstYear: 2018, lastYear: 2026 });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledWith(ctx.WRAPPED_YEARS_QUERY);
    expect(JSON.parse(app.files[DIR + 'wrapped-years.json'])).toEqual({
      schemaVersion: 1, computedAt: NOW.toISOString(), firstYear: 2018, lastYear: 2026,
    });
  });

  test('serves a range cached today without any database call', async () => {
    const cached = { schemaVersion: 1, computedAt: SAME_DAY, firstYear: 2010, lastYear: 2026 };
    const app = fakeApp({ files: { [DIR + 'wrapped-years.json']: JSON.stringify(cached) } });
    expect(await load(app).wrappedGetYearRange({ now: NOW })).toEqual({ firstYear: 2010, lastYear: 2026 });
    expect(app.db.getQueryResultAsync).not.toHaveBeenCalled();
  });

  test('requeries a range cached on a previous day', async () => {
    const cached = { schemaVersion: 1, computedAt: PREVIOUS_DAY, firstYear: 2010, lastYear: 2025 };
    const app = fakeApp({ resultSets: rangeRows, files: { [DIR + 'wrapped-years.json']: JSON.stringify(cached) } });
    expect(await load(app).wrappedGetYearRange({ now: NOW })).toEqual({ firstYear: 2018, lastYear: 2026 });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(1);
  });

  test('requeries on schema mismatch, malformed years or force', async () => {
    const cases = [
      [{ schemaVersion: 0, computedAt: SAME_DAY, firstYear: 2010, lastYear: 2026 }, {}],
      [{ schemaVersion: 1, computedAt: SAME_DAY, firstYear: null, lastYear: 2026 }, {}],
      [{ schemaVersion: 1, computedAt: SAME_DAY, firstYear: 2010, lastYear: 2026 }, { force: true }],
    ];
    for (const [cached, options] of cases) {
      const app = fakeApp({ resultSets: rangeRows, files: { [DIR + 'wrapped-years.json']: JSON.stringify(cached) } });
      expect(await load(app).wrappedGetYearRange({ ...options, now: NOW })).toEqual({ firstYear: 2018, lastYear: 2026 });
      expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(1);
    }
  });

  test('returns null for an empty Played table and caches nothing', async () => {
    const app = fakeApp({ resultSets: [[{ FirstPlay: null, LastPlay: null }]] });
    expect(await load(app).wrappedGetYearRange({ now: NOW })).toBeNull();
    expect(app.filesystem.saveTextToFileAsync).not.toHaveBeenCalled();
  });
});

describe('uninstall.js', () => {
  function runUninstall(app, extra = {}) {
    return loadWrapped(['uninstall.js'], { app, window: { localPromise: (p) => p }, ...extra });
  }

  test('removes the cache folder without touching the database', async () => {
    const app = fakeApp({ dirs: [DATA + 'ArnaudWrapped'] });
    const ctx = runUninstall(app);
    expect(await ctx.wrappedUninstallPromise).toBe(true);
    expect(app.filesystem.deleteFolderAsync).toHaveBeenCalledTimes(1);
    expect(app.filesystem.deleteFolderAsync).toHaveBeenCalledWith(DATA + 'ArnaudWrapped', false, false, true);
    expect(app.db.getQueryResultAsync).not.toHaveBeenCalled();
  });

  test('does nothing when the folder does not exist', async () => {
    const app = fakeApp();
    expect(await runUninstall(app).wrappedUninstallPromise).toBe(false);
    expect(app.filesystem.deleteFolderAsync).not.toHaveBeenCalled();
  });

  test('does nothing when the data folder is unknown', async () => {
    const app = fakeApp({ dataFolder: '' });
    expect(await runUninstall(app).wrappedUninstallPromise).toBe(false);
    expect(app.filesystem.dirExistsAsync).not.toHaveBeenCalled();
    expect(app.filesystem.deleteFolderAsync).not.toHaveBeenCalled();
  });

  test('logs and resolves false when removal fails', async () => {
    const app = fakeApp({ dirs: [DATA + 'ArnaudWrapped'] });
    app.filesystem.deleteFolderAsync.mockImplementation(async () => { throw new Error('locked'); });
    const fakeConsole = { error: jest.fn(), log: jest.fn() };
    expect(await runUninstall(app, { console: fakeConsole }).wrappedUninstallPromise).toBe(false);
    expect(fakeConsole.error).toHaveBeenCalledTimes(1);
  });
});

describe('wrappedIsYearAvailable / wrappedDaysUntilAvailable (opens on December 1st)', () => {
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
    expect(ctx.wrappedIsYearAvailable(year, now)).toBe(available);
    expect(ctx.wrappedDaysUntilAvailable(year, now)).toBe(days);
  });
});
