'use strict';

const { loadWrapped } = require('./wrappedLoader');

const ctx = loadWrapped(['helpers/wrappedStats.js']);
const NOW = new Date('2026-12-03T10:00:00Z');

// OLE date for a naive wall-clock time.
function ole(y, m, d, h = 0, min = 0) {
  return (Date.UTC(y, m - 1, d, h, min) - Date.UTC(1899, 11, 30)) / 86400000;
}

let nextId = 1000;
function row(overrides = {}) {
  return {
    idSong: nextId++,
    playDate: ole(2026, 3, 10, 12),
    title: 'Song',
    artist: 'Artist',
    album: 'Album',
    albumArtist: '',
    genre: 'Rock',
    songLength: 180000,
    year: 0,
    dateAdded: 0,
    ...overrides
  };
}

function stats(rows) {
  return ctx.computeWrappedStats(rows, 2026, NOW);
}

describe('OLE date helpers', () => {
  test('schema version is 1', () => {
    expect(ctx.WRAPPED_SCHEMA_VERSION).toBe(1);
  });

  test('year bounds are Jan 1 of the year and of the next year', () => {
    expect(ctx.wrappedYearBoundsOle(2026)).toEqual({ start: 46023, end: 46388 });
    expect(ctx.wrappedYearBoundsOle(2024)).toEqual({ start: 45292, end: 45658 }); // leap year: 366 days
  });

  test('OLE 46023 is 2026-01-01 00:00 wall-clock', () => {
    const d = ctx.wrappedOleToDate(46023);
    expect([d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()]).toEqual([2026, 0, 1, 0, 0]);
    expect(ctx.wrappedOleToDayKey(46023)).toBe('2026-01-01');
  });

  test('the fraction is the time of day', () => {
    const d = ctx.wrappedOleToDate(46023.75);
    expect([d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()]).toEqual([1, 18, 0]);
    expect(ctx.wrappedOleToDayKey(46023.75)).toBe('2026-01-01');
    expect(ctx.wrappedOleToDayKey(ole(2026, 12, 31, 23, 59))).toBe('2026-12-31');
  });
});

describe('wrappedSplitMulti', () => {
  test.each([
    ['A; B ;C', ['A', 'B', 'C']],
    ['Solo', ['Solo']],
    ['A;; ;B', ['A', 'B']],
    ['', []],
    [null, []],
    [undefined, []]
  ])('%p -> %p', (input, expected) => {
    expect(ctx.wrappedSplitMulti(input)).toEqual(expected);
  });
});

describe('computeWrappedStats', () => {
  test('empty rows give zeros, empty arrays and nulls', () => {
    expect(stats([])).toEqual({
      schemaVersion: 1,
      year: 2026,
      computedAt: '2026-12-03T10:00:00.000Z',
      totals: { plays: 0, minutes: 0, tracks: 0, artists: 0, albums: 0 },
      topArtists: [],
      topTracks: [],
      topAlbums: [],
      topGenres: [],
      monthly: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      busiestMonth: null,
      busiestWeekday: null,
      longestStreak: null,
      onRepeat: null,
      newThisYear: { tracks: 0, plays: 0 },
      meta: { rowCount: 0, queryMs: null }
    });
  });

  test('totals count plays, minutes and distinct tracks, artists and albums', () => {
    const s = stats([
      row({ idSong: 1, artist: 'A; B', album: 'X', albumArtist: 'A', songLength: 200000 }),
      row({ idSong: 1, artist: 'A; B', album: 'X', albumArtist: 'A', songLength: 200000 }),
      row({ idSong: 2, artist: 'a', album: 'x', songLength: 100000 }), // same artist + album, other case
      row({ idSong: 3, artist: 'C', album: '', songLength: 50000 }),    // no album
      row({ idSong: 4, artist: 'C', album: 'X', albumArtist: 'B' })     // album X by B: a different album
    ]);
    expect(s.totals).toEqual({ plays: 5, minutes: 12, tracks: 4, artists: 3, albums: 2 });
    expect(s.meta).toEqual({ rowCount: 5, queryMs: null });
  });

  test('top artists split on ";", merge case-insensitively and keep the first spelling', () => {
    const s = stats([
      row({ artist: 'Queen; David Bowie', songLength: 240000 }),
      row({ artist: 'QUEEN', songLength: 120000 }),
      row({ artist: 'david bowie', songLength: 60000 }),
      row({ artist: 'Queen' })
    ]);
    expect(s.topArtists).toEqual([
      { name: 'Queen', plays: 3, minutes: 9 },
      { name: 'David Bowie', plays: 2, minutes: 5 }
    ]);
  });

  test('top lists are capped at 5 and ties sort by name ascending', () => {
    const rows = ['Echo', 'delta', 'Charlie', 'bravo', 'Alpha', 'Foxtrot'].map((artist) => row({ artist }));
    rows.push(row({ artist: 'Zulu' }), row({ artist: 'Zulu' }));
    expect(stats(rows).topArtists.map((a) => a.name)).toEqual(['Zulu', 'Alpha', 'bravo', 'Charlie', 'delta']);
  });

  test('top tracks group by idSong, ties sort by title then artist', () => {
    const s = stats([
      row({ idSong: 1, title: 'Beta', artist: 'A' }),
      row({ idSong: 2, title: 'Alpha', artist: 'B' }),
      row({ idSong: 3, title: 'Alpha', artist: 'A' }),
      row({ idSong: 4, title: 'Zed', artist: 'A' }),
      row({ idSong: 4, title: 'Zed', artist: 'A' })
    ]);
    expect(s.topTracks).toEqual([
      { title: 'Zed', artist: 'A', plays: 2 },
      { title: 'Alpha', artist: 'A', plays: 1 },
      { title: 'Alpha', artist: 'B', plays: 1 },
      { title: 'Beta', artist: 'A', plays: 1 }
    ]);
  });

  test('top albums skip empty albums, use albumArtist || artist and merge case-insensitively', () => {
    const s = stats([
      row({ album: 'Hits', albumArtist: 'Various', artist: 'A' }),
      row({ album: 'HITS', albumArtist: 'various', artist: 'B' }),
      row({ album: 'Solo', albumArtist: '', artist: 'C' }),
      row({ album: 'Another', albumArtist: '', artist: 'C' }),
      row({ album: '', artist: 'D' })
    ]);
    expect(s.topAlbums).toEqual([
      { album: 'Hits', artist: 'Various', plays: 2 },
      { album: 'Another', artist: 'C', plays: 1 },
      { album: 'Solo', artist: 'C', plays: 1 }
    ]);
  });

  test('top genres split on ";", skip empty and merge case-insensitively', () => {
    const s = stats([
      row({ genre: 'Rock; Pop' }),
      row({ genre: 'rock' }),
      row({ genre: '' }),
      row({ genre: 'Jazz' })
    ]);
    expect(s.topGenres).toEqual([
      { name: 'Rock', plays: 2 },
      { name: 'Jazz', plays: 1 },
      { name: 'Pop', plays: 1 }
    ]);
  });

  test('monthly counts and busiest month / weekday', () => {
    const s = stats([
      row({ playDate: ole(2026, 1, 1, 0, 0) }),    // Thursday
      row({ playDate: ole(2026, 1, 31, 23, 59) }), // Saturday
      row({ playDate: ole(2026, 3, 1, 10) }),      // Sunday
      row({ playDate: ole(2026, 3, 8, 10) }),      // Sunday
      row({ playDate: ole(2026, 12, 31, 23) })     // Thursday
    ]);
    expect(s.monthly).toEqual([2, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(s.busiestMonth).toEqual({ month: 1, plays: 2 }); // tie with March: earliest month wins
    expect(s.busiestWeekday).toEqual({ weekday: 0, plays: 2 }); // tie with Thursday: Sunday (0) wins
  });

  test('longest streak crosses a month boundary', () => {
    const s = stats([
      row({ playDate: ole(2026, 1, 5, 9) }),
      row({ playDate: ole(2026, 1, 6, 9) }),
      row({ playDate: ole(2026, 3, 30, 22) }),
      row({ playDate: ole(2026, 3, 30, 23) }),
      row({ playDate: ole(2026, 3, 31, 0, 30) }),
      row({ playDate: ole(2026, 4, 1, 12) }),
      row({ playDate: ole(2026, 4, 3, 12) })
    ]);
    expect(s.longestStreak).toEqual({ days: 3, from: '2026-03-30', to: '2026-04-01' });
  });

  test('longest streak ties keep the earliest run', () => {
    const s = stats([
      row({ playDate: ole(2026, 6, 1) }),
      row({ playDate: ole(2026, 6, 2) }),
      row({ playDate: ole(2026, 2, 1) }),
      row({ playDate: ole(2026, 2, 2) })
    ]);
    expect(s.longestStreak).toEqual({ days: 2, from: '2026-02-01', to: '2026-02-02' });
  });

  test('a single day of plays is a one-day streak', () => {
    const s = stats([row({ playDate: ole(2026, 7, 4, 8) }), row({ playDate: ole(2026, 7, 4, 20) })]);
    expect(s.longestStreak).toEqual({ days: 1, from: '2026-07-04', to: '2026-07-04' });
  });

  test('onRepeat is the most plays of one song on one day', () => {
    const s = stats([
      row({ idSong: 1, title: 'Loop', artist: 'A', playDate: ole(2026, 5, 2, 10) }),
      row({ idSong: 1, title: 'Loop', artist: 'A', playDate: ole(2026, 5, 2, 11) }),
      row({ idSong: 1, title: 'Loop', artist: 'A', playDate: ole(2026, 5, 2, 23, 59) }),
      row({ idSong: 1, title: 'Loop', artist: 'A', playDate: ole(2026, 5, 3, 0, 1) }),
      row({ idSong: 2, title: 'Other', artist: 'B', playDate: ole(2026, 6, 1, 10) }),
      row({ idSong: 2, title: 'Other', artist: 'B', playDate: ole(2026, 6, 1, 11) })
    ]);
    expect(s.onRepeat).toEqual({ title: 'Loop', artist: 'A', date: '2026-05-02', plays: 3 });
  });

  test('onRepeat ties keep the earliest day', () => {
    const s = stats([
      row({ idSong: 2, title: 'Later', playDate: ole(2026, 8, 1, 10) }),
      row({ idSong: 2, title: 'Later', playDate: ole(2026, 8, 1, 11) }),
      row({ idSong: 1, title: 'Earlier', playDate: ole(2026, 2, 1, 10) }),
      row({ idSong: 1, title: 'Earlier', playDate: ole(2026, 2, 1, 11) })
    ]);
    expect(s.onRepeat).toEqual({ title: 'Earlier', artist: 'Artist', date: '2026-02-01', plays: 2 });
  });

  test('newThisYear counts songs added inside the year and their plays', () => {
    const s = stats([
      row({ idSong: 1, dateAdded: ole(2026, 1, 1) }),         // first moment of the year: new
      row({ idSong: 1, dateAdded: ole(2026, 1, 1) }),
      row({ idSong: 2, dateAdded: ole(2026, 12, 31, 23) }),   // new
      row({ idSong: 3, dateAdded: ole(2025, 12, 31, 23) }),   // last year: not new
      row({ idSong: 4, dateAdded: ole(2027, 1, 1) }),         // next year's start: not new
      row({ idSong: 5, dateAdded: 0 })                        // unknown: not new
    ]);
    expect(s.newThisYear).toEqual({ tracks: 2, plays: 3 });
  });
});
