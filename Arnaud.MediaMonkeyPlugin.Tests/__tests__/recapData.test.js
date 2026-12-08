'use strict';

const { loadRecap } = require('./recapLoader');

// OLE day number of a naive wall-clock date (contract formula).
function ole(y, m, d) {
  return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
}

// Stand-ins for helpers/recapStats.js (owned by another file), per the shared contract.
const statsStubs = {
  RECAP_SCHEMA_VERSION: 1,
  recapYearBoundsOle: (year) => ({ start: ole(year, 1, 1), end: ole(year + 1, 1, 1) }),
  recapOleToDate: (value) => new Date(Date.UTC(1899, 11, 30) + value * 86400000),
};

// Minimal QueryResults over an array of { column: value } objects.
function fakeQueryResults(rows) {
  let index = 0;
  return {
    get eof() { return index >= rows.length; },
    next() { index++; },
    fieldByName(name) { return rows[index][name]; },
  };
}

function fakeApp(resultSets = []) {
  const queue = resultSets.slice();
  return {
    db: {
      getQueryResultAsync: jest.fn(async () => fakeQueryResults(queue.shift() || [])),
    },
  };
}

function load({ app = fakeApp(), window } = {}) {
  const globals = { ...statsStubs, app };
  if (window) globals.window = window;
  return loadRecap(['helpers/recapData.js'], globals);
}

describe('recapBuildYearQuery', () => {
  test('builds the contract SELECT with the OLE bounds of the year', () => {
    const ctx = load();
    expect(ctx.recapBuildYearQuery(2024)).toBe(
      'SELECT Played.IDSong, Played.PlayDate, Songs.SongTitle, Songs.Artist, Songs.Album, Songs.AlbumArtist, ' +
      'Songs.IDAlbum, Songs.Genre, Songs.SongLength, Songs.Year, Songs.DateAdded ' +
      'FROM Played JOIN Songs ON Songs.ID = Played.IDSong ' +
      'WHERE Played.PlayDate >= 45292 AND Played.PlayDate < 45658 AND Songs.TrackType IN (0, 3, 4)'
    );
  });

  test('is a single read-only statement', () => {
    const sql = load().recapBuildYearQuery(1999);
    expect(sql.startsWith('SELECT ')).toBe(true);
    expect(sql).not.toMatch(/;/);
    expect(sql).not.toMatch(/\b(insert|update|delete|replace|create|drop|alter|pragma|vacuum|attach)\b/i);
  });

  test('accepts the boundary years', () => {
    const ctx = load();
    expect(() => ctx.recapBuildYearQuery(1900)).not.toThrow();
    expect(() => ctx.recapBuildYearQuery(2999)).not.toThrow();
  });

  test.each([1899, 3000, 2024.5, NaN, Infinity, '2024', '2024 OR 1=1', null, undefined, {}])(
    'throws for invalid year %p',
    (year) => {
      expect(() => load().recapBuildYearQuery(year)).toThrow(/invalid year/);
    }
  );
});

describe('RECAP_YEARS_QUERY', () => {
  test('selects the first and last play date from 1990 on', () => {
    expect(load().RECAP_YEARS_QUERY).toBe(
      'SELECT MIN(PlayDate) AS FirstPlay, MAX(PlayDate) AS LastPlay FROM Played WHERE PlayDate >= 32874');
    expect(ole(1990, 1, 1)).toBe(32874);
  });

  // Issue #4: one Played row with PlayDate -1.958 (in a 176k history) made MIN() negative,
  // the range was rejected and the dialog said "No plays recorded yet". A time without a date (0.4)
  // or a 1900 date would list every year from 1900. Runs the real SQL in SQLite.
  test('ignores invalid play dates (before 1990) when run on SQLite', async () => {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE Played (IDPlayed INTEGER PRIMARY KEY AUTOINCREMENT, IDSong INTEGER, PlayDate REAL, UTCOffset REAL)');
    const insert = db.prepare('INSERT INTO Played (IDSong, PlayDate) VALUES (?, ?)');
    [-1.958333333333333, 0, null, 0.4, 2.5, ole(1989, 12, 31) + 0.9, ole(2021, 11, 13) + 0.4, ole(2026, 12, 3) + 0.8]
      .forEach((d, i) => insert.run(i + 1, d));

    const ctx = load();
    const [row] = db.prepare(ctx.RECAP_YEARS_QUERY).all();
    const app = fakeApp([[row]]);
    expect(await load({ app }).recapLoadYearRange()).toEqual({ firstYear: 2021, lastYear: 2026 });
    db.close();
  });
});

describe('recapReadRows', () => {
  test('maps every column to the row shape', () => {
    const qr = fakeQueryResults([{
      IDSong: 7, PlayDate: 45300.5, SongTitle: 'One', Artist: 'Metallica', Album: '...And Justice for All',
      AlbumArtist: 'Metallica', IDAlbum: 31, Genre: 'Metal; Rock', SongLength: 446000, Year: 19880825, DateAdded: 44000.25,
    }]);
    expect(load().recapReadRows(qr)).toEqual([{
      idSong: 7, playDate: 45300.5, title: 'One', artist: 'Metallica', album: '...And Justice for All',
      albumArtist: 'Metallica', idAlbum: 31, genre: 'Metal; Rock', songLength: 446000, year: 19880825, dateAdded: 44000.25,
    }]);
  });

  test('reads all rows in order', () => {
    const qr = fakeQueryResults([{ IDSong: 1 }, { IDSong: 2 }, { IDSong: 3 }]);
    expect(load().recapReadRows(qr).map((r) => r.idSong)).toEqual([1, 2, 3]);
  });

  test('turns null and missing values into 0 and empty strings', () => {
    const qr = fakeQueryResults([{
      IDSong: null, PlayDate: undefined, SongTitle: null, Album: undefined, Genre: null, SongLength: 'abc',
    }]);
    expect(load().recapReadRows(qr)).toEqual([{
      idSong: 0, playDate: 0, title: '', artist: '', album: '', albumArtist: '', idAlbum: 0,
      genre: '', songLength: 0, year: 0, dateAdded: 0,
    }]);
  });

  test('coerces numeric strings and keeps -1 for an unknown year', () => {
    const qr = fakeQueryResults([{ IDSong: '12', PlayDate: '45300.75', SongLength: '180000', Year: -1, SongTitle: 42 }]);
    const [row] = load().recapReadRows(qr);
    expect(row.idSong).toBe(12);
    expect(row.playDate).toBe(45300.75);
    expect(row.songLength).toBe(180000);
    expect(row.year).toBe(-1);
    expect(row.title).toBe('42');
  });

  test('returns an empty array for empty or missing results', () => {
    const ctx = load();
    expect(ctx.recapReadRows(fakeQueryResults([]))).toEqual([]);
    expect(ctx.recapReadRows(null)).toEqual([]);
  });
});

describe('recapQueryAsync', () => {
  test('wraps the query promise in window.localPromise when available', async () => {
    const app = fakeApp([[{ IDSong: 1 }]]);
    const window = { localPromise: jest.fn((p) => p) };
    const ctx = load({ app, window });
    const qr = await ctx.recapQueryAsync('SELECT 1');
    expect(app.db.getQueryResultAsync).toHaveBeenCalledWith('SELECT 1');
    expect(window.localPromise).toHaveBeenCalledTimes(1);
    expect(qr.eof).toBe(false);
  });

  test('works without a window object', async () => {
    const app = fakeApp([[]]);
    const qr = await load({ app }).recapQueryAsync('SELECT 1');
    expect(qr.eof).toBe(true);
  });
});

describe('recapLoadYearRows', () => {
  test('runs exactly one query for the year and returns its rows', async () => {
    const app = fakeApp([[{ IDSong: 5, PlayDate: 45400, SongTitle: 'Song' }]]);
    const ctx = load({ app, window: { localPromise: (p) => p } });
    const rows = await ctx.recapLoadYearRows(2024);
    expect(app.db.getQueryResultAsync).toHaveBeenCalledTimes(1);
    expect(app.db.getQueryResultAsync).toHaveBeenCalledWith(ctx.recapBuildYearQuery(2024));
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Song');
  });

  test('rejects an invalid year without touching the database', async () => {
    const app = fakeApp();
    await expect(load({ app }).recapLoadYearRows(1234)).rejects.toThrow(/invalid year/);
    expect(app.db.getQueryResultAsync).not.toHaveBeenCalled();
  });
});

describe('recapLoadYearRange', () => {
  test('returns the first and last play year', async () => {
    const app = fakeApp([[{ FirstPlay: ole(2019, 3, 5) + 0.5, LastPlay: ole(2026, 12, 2) + 0.9 }]]);
    const ctx = load({ app });
    expect(await ctx.recapLoadYearRange()).toEqual({ firstYear: 2019, lastYear: 2026 });
    expect(app.db.getQueryResultAsync).toHaveBeenCalledWith(ctx.RECAP_YEARS_QUERY);
  });

  test('treats the play date as wall-clock time at year boundaries', async () => {
    const app = fakeApp([[{ FirstPlay: ole(2020, 1, 1), LastPlay: ole(2020, 12, 31) + 0.9999 }]]);
    expect(await load({ app }).recapLoadYearRange()).toEqual({ firstYear: 2020, lastYear: 2020 });
  });

  test('accepts numeric strings', async () => {
    const app = fakeApp([[{ FirstPlay: String(ole(2021, 6, 1)), LastPlay: String(ole(2022, 6, 1)) }]]);
    expect(await load({ app }).recapLoadYearRange()).toEqual({ firstYear: 2021, lastYear: 2022 });
  });

  test('returns null when Played is empty (MIN/MAX are null)', async () => {
    const app = fakeApp([[{ FirstPlay: null, LastPlay: null }]]);
    expect(await load({ app }).recapLoadYearRange()).toBeNull();
  });

  test('returns null when the query yields no row or empty values', async () => {
    expect(await load({ app: fakeApp([[]]) }).recapLoadYearRange()).toBeNull();
    expect(await load({ app: fakeApp([[{ FirstPlay: '', LastPlay: '' }]]) }).recapLoadYearRange()).toBeNull();
  });
});
