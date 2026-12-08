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
  recapSplitMulti: (value) => (value ? String(value).split(';').map((p) => p.trim()).filter(Boolean) : []),
  // Copies each row: the loader reuses one object per song.
  recapStatsAccumulator: (year, earlier) => {
    const rows = [];
    return { add: (row) => rows.push({ ...row }), finish: (now) => ({ year, now, rows, earlier }) };
  },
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

describe('recapBuildSongsQuery / recapBuildPlaysQuery', () => {
  test('the songs played in the year, once each, without the unused Year column', () => {
    expect(load().recapBuildSongsQuery(2024)).toBe(
      'SELECT Songs.ID, Songs.SongTitle, Songs.Artist, Songs.Album, Songs.AlbumArtist, Songs.IDAlbum, ' +
      'Songs.Genre, Songs.SongLength, Songs.DateAdded FROM Songs WHERE Songs.TrackType IN (0, 3, 4) ' +
      'AND Songs.ID IN (SELECT Played.IDSong FROM Played WHERE Played.PlayDate >= 45292 AND Played.PlayDate < 45658)'
    );
  });

  test('the plays of the year: two columns per play', () => {
    expect(load().recapBuildPlaysQuery(2024)).toBe(
      'SELECT Played.IDSong, Played.PlayDate FROM Played JOIN Songs ON Songs.ID = Played.IDSong ' +
      'WHERE Played.PlayDate >= 45292 AND Played.PlayDate < 45658 AND Songs.TrackType IN (0, 3, 4)'
    );
  });

  test('the artists and albums played before the year, from 1990 on', () => {
    expect(load().recapBuildEarlierQuery(2024)).toBe(
      'SELECT DISTINCT Songs.Artist, Songs.IDAlbum FROM Songs WHERE Songs.TrackType IN (0, 3, 4) ' +
      'AND Songs.ID IN (SELECT Played.IDSong FROM Played WHERE Played.PlayDate >= 32874 AND Played.PlayDate < 45292)'
    );
  });

  test('are single read-only statements', () => {
    const ctx = load();
    [ctx.recapBuildSongsQuery(1999), ctx.recapBuildPlaysQuery(1999), ctx.recapBuildEarlierQuery(1999)].forEach((sql) => {
      expect(sql.startsWith('SELECT ')).toBe(true);
      expect(sql).not.toMatch(/;/);
      expect(sql).not.toMatch(/\b(insert|update|delete|replace|create|drop|alter|pragma|vacuum|attach)\b/i);
    });
  });

  test('accept the boundary years', () => {
    const ctx = load();
    [1900, 2999].forEach((year) => {
      expect(() => ctx.recapBuildSongsQuery(year)).not.toThrow();
      expect(() => ctx.recapBuildPlaysQuery(year)).not.toThrow();
      expect(() => ctx.recapBuildEarlierQuery(year)).not.toThrow();
    });
  });

  test.each([1899, 3000, 2024.5, NaN, Infinity, '2024', '2024 OR 1=1', null, undefined, {}])(
    'throw for invalid year %p',
    (year) => {
      const ctx = load();
      expect(() => ctx.recapBuildSongsQuery(year)).toThrow(/invalid year/);
      expect(() => ctx.recapBuildPlaysQuery(year)).toThrow(/invalid year/);
      expect(() => ctx.recapBuildEarlierQuery(year)).toThrow(/invalid year/);
    }
  );

  test('run on SQLite: music played in the year only, each song once', () => {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE Songs (ID INTEGER PRIMARY KEY, SongTitle TEXT, Artist TEXT, Album TEXT, AlbumArtist TEXT, ' +
      'IDAlbum INTEGER, Genre TEXT, SongLength INTEGER, DateAdded REAL, TrackType INTEGER, Year INTEGER)');
    db.exec('CREATE TABLE Played (IDPlayed INTEGER PRIMARY KEY AUTOINCREMENT, IDSong INTEGER, PlayDate REAL, UTCOffset REAL)');
    const song = db.prepare('INSERT INTO Songs (ID, SongTitle, TrackType) VALUES (?, ?, ?)');
    [[1, 'Music', 0], [2, 'Podcast', 1], [3, 'Classical', 3], [4, 'Not played', 0]].forEach((r) => song.run(...r));
    const play = db.prepare('INSERT INTO Played (IDSong, PlayDate) VALUES (?, ?)');
    [[1, ole(2024, 3, 1)], [1, ole(2024, 3, 2)], [2, ole(2024, 3, 1)], [3, ole(2024, 12, 31) + 0.9], [3, ole(2025, 1, 1)]]
      .forEach((r) => play.run(...r));
    const ctx = load();
    expect(db.prepare(ctx.recapBuildSongsQuery(2024)).all().map((r) => r.SongTitle).sort()).toEqual(['Classical', 'Music']);
    expect(db.prepare(ctx.recapBuildPlaysQuery(2024)).all().map((r) => r.IDSong)).toEqual([1, 1, 3]);
    // Before 2025: the music and classical songs once each (DISTINCT), the podcast left out.
    db.prepare('UPDATE Songs SET Artist = ?, IDAlbum = ? WHERE ID IN (1, 3)').run('A; B', 7);
    expect(db.prepare(ctx.recapBuildEarlierQuery(2025)).all()).toEqual([{ Artist: 'A; B', IDAlbum: 7 }]);
    db.prepare('INSERT INTO Played (IDSong, PlayDate) VALUES (?, ?)').run(4, -1.958); // a broken row: not counted as earlier
    expect(db.prepare(ctx.recapBuildEarlierQuery(2024)).all()).toEqual([]);
    db.close();
  });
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

describe('recapReadSongs', () => {
  test('maps every column to the row shape, keyed by song id', () => {
    const qr = fakeQueryResults([{
      ID: 7, SongTitle: 'One', Artist: 'Metallica', Album: '...And Justice for All',
      AlbumArtist: 'Metallica', IDAlbum: 31, Genre: 'Metal; Rock', SongLength: 446000, DateAdded: 44000.25,
    }]);
    const songs = load().recapReadSongs(qr);
    expect([...songs.keys()]).toEqual([7]);
    expect(songs.get(7)).toEqual({
      idSong: 7, playDate: 0, title: 'One', artist: 'Metallica', album: '...And Justice for All',
      albumArtist: 'Metallica', idAlbum: 31, genre: 'Metal; Rock', songLength: 446000, dateAdded: 44000.25,
    });
  });

  test('turns null, missing and numeric-string values into 0, empty strings and numbers', () => {
    const qr = fakeQueryResults([{ ID: '12', SongTitle: 42, Album: undefined, Genre: null, SongLength: 'abc', DateAdded: '45300.75' }]);
    expect(load().recapReadSongs(qr).get(12)).toEqual({
      idSong: 12, playDate: 0, title: '42', artist: '', album: '', albumArtist: '', idAlbum: 0,
      genre: '', songLength: 0, dateAdded: 45300.75,
    });
  });

  test('returns an empty map for empty or missing results', () => {
    const ctx = load();
    expect(ctx.recapReadSongs(fakeQueryResults([])).size).toBe(0);
    expect(ctx.recapReadSongs(null).size).toBe(0);
  });
});

describe('recapReadEarlier', () => {
  test('collects lower-cased artists (split) and album ids', () => {
    const earlier = load().recapReadEarlier(fakeQueryResults([{ Artist: 'Alpha; BETA', IDAlbum: 3 }, { Artist: null, IDAlbum: null }]));
    expect([...earlier.artists]).toEqual(['alpha', 'beta']);
    expect([...earlier.albums]).toEqual([3, 0]);
  });

  test('is null without earlier plays', () => {
    const ctx = load();
    expect(ctx.recapReadEarlier(fakeQueryResults([]))).toBeNull();
    expect(ctx.recapReadEarlier(null)).toBeNull();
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

describe('recapLoadYearStats', () => {
  test('reads the earlier artists and albums, the songs once, then streams every play into the accumulator', async () => {
    const app = fakeApp([
      [{ Artist: 'Old', IDAlbum: 2 }],
      [{ ID: 5, SongTitle: 'Song', SongLength: 1000 }, { ID: 6, SongTitle: 'Other' }],
      [{ IDSong: 5, PlayDate: 45400.5 }, { IDSong: 6, PlayDate: 45401 }, { IDSong: 5, PlayDate: 45402.25 }],
    ]);
    const ctx = load({ app, window: { localPromise: (p) => p } });
    const now = new Date(2024, 11, 3);
    const stats = await ctx.recapLoadYearStats(2024, now);
    expect(app.db.getQueryResultAsync.mock.calls).toEqual(
      [[ctx.recapBuildEarlierQuery(2024)], [ctx.recapBuildSongsQuery(2024)], [ctx.recapBuildPlaysQuery(2024)]]);
    expect(stats.year).toBe(2024);
    expect([...stats.earlier.artists]).toEqual(['old']);
    expect(stats.now).toBe(now);
    // One row per play, each with its own play date, although the loader reuses one object per song.
    expect(stats.rows.map((r) => [r.idSong, r.title, r.playDate])).toEqual([[5, 'Song', 45400.5], [6, 'Other', 45401], [5, 'Song', 45402.25]]);
    expect(stats.rows[0].songLength).toBe(1000);
  });

  test('leaves out a play of a song the songs query did not return (first played between the two queries)', async () => {
    const app = fakeApp([[], [{ ID: 5 }], [{ IDSong: 5, PlayDate: 45400 }, { IDSong: 9, PlayDate: 45401 }]]);
    const stats = await load({ app }).recapLoadYearStats(2024, new Date());
    expect(stats.rows.map((r) => r.idSong)).toEqual([5]);
  });

  test('rejects an invalid year without touching the database', async () => {
    const app = fakeApp();
    await expect(load({ app }).recapLoadYearStats(1234)).rejects.toThrow(/invalid year/);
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
