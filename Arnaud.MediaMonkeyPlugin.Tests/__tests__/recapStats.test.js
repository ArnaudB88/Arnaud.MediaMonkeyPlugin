'use strict';

const { loadRecap } = require('./recapLoader');

const ctx = loadRecap(['helpers/recapStats.js']);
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
  return ctx.computeRecapStats(rows, 2026, NOW);
}

describe('OLE date helpers', () => {
  test('schema version is 4', () => {
    expect(ctx.RECAP_SCHEMA_VERSION).toBe(4);
  });

  test('year bounds are Jan 1 of the year and of the next year', () => {
    expect(ctx.recapYearBoundsOle(2026)).toEqual({ start: 46023, end: 46388 });
    expect(ctx.recapYearBoundsOle(2024)).toEqual({ start: 45292, end: 45658 }); // leap year: 366 days
  });

  test('OLE 46023 is 2026-01-01 00:00 wall-clock', () => {
    const d = ctx.recapOleToDate(46023);
    expect([d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()]).toEqual([2026, 0, 1, 0, 0]);
    expect(ctx.recapOleToDayKey(46023)).toBe('2026-01-01');
  });

  test('the fraction is the time of day', () => {
    const d = ctx.recapOleToDate(46023.75);
    expect([d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()]).toEqual([1, 18, 0]);
    expect(ctx.recapOleToDayKey(46023.75)).toBe('2026-01-01');
    expect(ctx.recapOleToDayKey(ole(2026, 12, 31, 23, 59))).toBe('2026-12-31');
  });
});

describe('recapSplitMulti', () => {
  test.each([
    ['A; B ;C', ['A', 'B', 'C']],
    ['Solo', ['Solo']],
    ['A;; ;B', ['A', 'B']],
    ['', []],
    [null, []],
    [undefined, []]
  ])('%p -> %p', (input, expected) => {
    expect(ctx.recapSplitMulti(input)).toEqual(expected);
  });
});

describe('computeRecapStats', () => {
  test('empty rows give zeros, empty arrays and nulls', () => {
    expect(stats([])).toEqual({
      schemaVersion: 4,
      year: 2026,
      computedAt: '2026-12-03T10:00:00.000Z',
      totals: { plays: 0, minutes: 0, tracks: 0, artists: 0, albums: 0 },
      topArtists: [],
      topTracks: [],
      topAlbums: [],
      topGenres: [],
      quizTracks: [],
      race: { artists: [] },
      monthly: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      busiestMonth: null,
      busiestWeekday: null,
      longestStreak: null,
      onRepeat: null,
      newThisYear: { tracks: 0, plays: 0 },
      newcomers: null,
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
      { name: 'Queen', plays: 3, minutes: 9, days: 1 },
      { name: 'David Bowie', plays: 2, minutes: 5, days: 1 }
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
      { idSong: 4, idAlbum: 0, title: 'Zed', artist: 'A', plays: 2 },
      { idSong: 3, idAlbum: 0, title: 'Alpha', artist: 'A', plays: 1 },
      { idSong: 2, idAlbum: 0, title: 'Alpha', artist: 'B', plays: 1 },
      { idSong: 1, idAlbum: 0, title: 'Beta', artist: 'A', plays: 1 }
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
      { idAlbum: 0, album: 'Hits', artist: 'Various', plays: 2 },
      { idAlbum: 0, album: 'Another', artist: 'C', plays: 1 },
      { idAlbum: 0, album: 'Solo', artist: 'C', plays: 1 }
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

describe('computeRecapStats albums', () => {
  test('albums with an IDAlbum group by id, even when names or album artists differ', () => {
    const s = stats([
      row({ idAlbum: 7, album: 'Live', albumArtist: 'Band' }),
      row({ idAlbum: 7, album: 'Live ', albumArtist: 'The Band' }),
      row({ idAlbum: 8, album: 'Live', albumArtist: 'Band' }) // same name, other album id: another album
    ]);
    expect(s.topAlbums).toEqual([
      { idAlbum: 7, album: 'Live', artist: 'Band', plays: 2 },
      { idAlbum: 8, album: 'Live', artist: 'Band', plays: 1 }
    ]);
    expect(s.totals.albums).toBe(2);
  });

  test('a compilation without album artist is one album credited to "Various Artists"', () => {
    const s = stats([
      row({ idAlbum: 9, album: 'Hits 2026', albumArtist: '', artist: 'A' }),
      row({ idAlbum: 9, album: 'Hits 2026', albumArtist: '', artist: 'B' }),
      row({ idAlbum: 9, album: 'Hits 2026', albumArtist: '', artist: 'a' })
    ]);
    expect(s.topAlbums).toEqual([{ idAlbum: 9, album: 'Hits 2026', artist: 'Various Artists', plays: 3 }]);
    expect(s.totals.albums).toBe(1);
  });
});

describe('computeRecapStats v3 fields', () => {
  test('artist days count distinct calendar days, not plays', () => {
    const s = stats([
      row({ artist: 'A', playDate: ole(2026, 2, 1, 9) }),
      row({ artist: 'A', playDate: ole(2026, 2, 1, 23, 59) }), // same day: still 1
      row({ artist: 'a; B', playDate: ole(2026, 2, 2, 0, 1) }),
      row({ artist: 'A', playDate: ole(2026, 9, 9, 12) }),
      row({ artist: 'B', playDate: ole(2026, 2, 2, 18) })       // B: same day as its first play
    ]);
    expect(s.topArtists.map(({ name, plays, days }) => ({ name, plays, days }))).toEqual([
      { name: 'A', plays: 4, days: 3 },
      { name: 'B', plays: 2, days: 1 }
    ]);
  });

  test('top tracks carry idSong and the idAlbum of their first row (0 when unknown)', () => {
    const s = stats([
      row({ idSong: 1, idAlbum: 42, title: 'With album' }),
      row({ idSong: 1, idAlbum: 42, title: 'With album' }),
      row({ idSong: 2, idAlbum: 0, title: 'No id' }),
      row({ idSong: 3, idAlbum: undefined, title: 'Missing id' })
    ]);
    expect(s.topTracks.map(({ idSong, idAlbum }) => ({ idSong, idAlbum }))).toEqual([
      { idSong: 1, idAlbum: 42 },
      { idSong: 3, idAlbum: 0 },
      { idSong: 2, idAlbum: 0 }
    ]);
  });

  test('top albums grouped by name have idAlbum 0, grouped by id keep the id', () => {
    const s = stats([
      row({ idAlbum: 5, album: 'By id' }),
      row({ idAlbum: 5, album: 'By id' }),
      row({ idAlbum: 0, album: 'By name' })
    ]);
    expect(s.topAlbums.map(({ idAlbum, album }) => ({ idAlbum, album }))).toEqual([
      { idAlbum: 5, album: 'By id' },
      { idAlbum: 0, album: 'By name' }
    ]);
  });

  test('quizTracks are the top 10 tracks in topTracks order, without idAlbum', () => {
    const rows = [];
    for (let id = 1; id <= 12; id++) {
      for (let n = 0; n < 13 - id; n++) rows.push(row({ idSong: id, idAlbum: 100 + id, title: 'T' + String(id).padStart(2, '0'), artist: 'A' }));
    }
    rows.push(row({ idSong: 99, title: 'T00', artist: 'A' })); // 1 play: ties with T12 and sorts before it, still outside the top 10
    const s = stats(rows);
    expect(s.quizTracks).toHaveLength(10);
    expect(s.quizTracks[0]).toEqual({ idSong: 1, title: 'T01', artist: 'A', plays: 12 });
    expect(s.quizTracks.map((t) => t.idSong)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(s.quizTracks.slice(0, 5)).toEqual(s.topTracks.map(({ idSong, title, artist, plays }) => ({ idSong, title, artist, plays })));
  });

  test('quizTracks keep fewer than 10 when fewer tracks were played', () => {
    const s = stats([row({ idSong: 1, title: 'Only' }), row({ idSong: 2, title: 'Two' })]);
    expect(s.quizTracks.map((t) => t.title)).toEqual(['Only', 'Two']);
  });

  test('race months are cumulative: plays only in March give [0, 0, n, n, ...]', () => {
    const s = stats([
      row({ artist: 'March', playDate: ole(2026, 3, 1, 0, 0) }),
      row({ artist: 'March', playDate: ole(2026, 3, 31, 23, 59) }),
      row({ artist: 'March', playDate: ole(2026, 3, 15, 12) })
    ]);
    expect(s.race).toEqual({ artists: [{ name: 'March', monthly: [0, 0, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3] }] });
  });

  test('race accumulates across months and splits multi-artist rows case-insensitively', () => {
    const s = stats([
      row({ artist: 'A; B', playDate: ole(2026, 1, 10) }),
      row({ artist: 'a', playDate: ole(2026, 6, 10) }),
      row({ artist: 'B', playDate: ole(2026, 12, 31, 23) })
    ]);
    expect(s.race.artists).toEqual([
      { name: 'A', monthly: [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2] },
      { name: 'B', monthly: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2] }
    ]);
  });

  test('race holds the top 6 artists in topArtists order (ties by name)', () => {
    const rows = ['Golf', 'Echo', 'delta', 'Charlie', 'bravo', 'Alpha', 'Foxtrot'].map((artist) => row({ artist }));
    rows.push(row({ artist: 'Zulu' }), row({ artist: 'Zulu' }));
    const s = stats(rows);
    expect(s.race.artists.map((a) => a.name)).toEqual(['Zulu', 'Alpha', 'bravo', 'Charlie', 'delta', 'Echo']);
    expect(s.race.artists.slice(0, 5).map((a) => a.name)).toEqual(s.topArtists.map((a) => a.name));
  });
});

describe('computeRecapStats newcomers', () => {
  const earlier = { artists: new Set(['old', 'b']), albums: new Set([1]) };

  test('artists and albums not played before the year, ranked by plays, with the year their songs were added', () => {
    const s = ctx.computeRecapStats([
      row({ artist: 'Old', idAlbum: 1, album: 'Old Album' }),
      row({ artist: 'New; B', idAlbum: 2, album: 'Fresh', dateAdded: ole(2019, 5, 1) }),
      row({ artist: 'new', idAlbum: 2, album: 'Fresh', dateAdded: ole(2026, 2, 1) }),
      row({ artist: 'Newer', idAlbum: 3, album: 'Debut', dateAdded: ole(2026, 6, 1) }),
      row({ artist: 'Newer', album: 'No id' }),
    ], 2026, NOW, earlier);
    expect(s.newcomers).toEqual({
      artists: 2,
      albums: 2,
      topArtists: [{ name: 'New', plays: 2, addedYear: 2019 }, { name: 'Newer', plays: 2, addedYear: 2026 }],
      topAlbums: [
        { idAlbum: 2, album: 'Fresh', artist: 'Various Artists', plays: 2, addedYear: 2019 },
        { idAlbum: 3, album: 'Debut', artist: 'Newer', plays: 1, addedYear: 2026 },
      ],
    });
  });

  test('no new artists or albums: zero counts and empty lists; unknown DateAdded gives a null year', () => {
    const s = ctx.computeRecapStats([row({ artist: 'Old', idAlbum: 1 })], 2026, NOW, earlier);
    expect(s.newcomers).toEqual({ artists: 0, albums: 0, topArtists: [], topAlbums: [] });
    const t = ctx.computeRecapStats([row({ artist: 'X', idAlbum: 5 })], 2026, NOW, earlier);
    expect(t.newcomers.topArtists[0].addedYear).toBeNull();
  });

  test('null without plays before the year', () => {
    expect(stats([row()]).newcomers).toBeNull();
  });
});

// Independent re-calculation: a brute-force reference over a seeded random year of plays.
describe('computeRecapStats cross-check against a brute-force reference', () => {
  function random(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rnd = random(2026);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const artistPool = ['Adele', 'Björk', 'Coldplay', 'Daft Punk', 'Eels', 'Adele; Björk', 'Coldplay; Daft Punk'];
  const songs = Array.from({ length: 40 }, (_, i) => ({
    idSong: i + 1, title: 'Song ' + i, artist: pick(artistPool), idAlbum: 1 + (i % 9), album: 'Album ' + (i % 9),
    albumArtist: '', genre: pick(['Pop', 'Rock', 'Pop; Electronic', '']), songLength: 60000 + Math.floor(rnd() * 300000)
  }));
  const rows = Array.from({ length: 3000 }, () => {
    const day = Math.floor(rnd() * 365);                       // 2026 has 365 days
    const time = Math.floor(rnd() * 1440) / 1440;              // whole minutes
    return { ...pick(songs), playDate: ole(2026, 1, 1) + day + time, year: 0, dateAdded: 0 };
  });
  const s = stats(rows);

  const dayOf = (r) => Math.floor(r.playDate);
  const monthOf = (r) => new Date(Date.UTC(1899, 11, 30) + dayOf(r) * 86400000).getUTCMonth();
  const countBy = (keysOf) => {
    const m = new Map();
    rows.forEach((r) => keysOf(r).forEach((k) => m.set(k, (m.get(k) || 0) + 1)));
    return m;
  };
  const top5 = (m) => [...m.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0].toLowerCase() < b[0].toLowerCase() ? -1 : 1))
    .slice(0, 5).map(([name, plays]) => ({ name, plays }));
  const split = (v) => v.split(';').map((x) => x.trim()).filter(Boolean);

  test('totals', () => {
    expect(s.totals.plays).toBe(3000);
    expect(s.totals.minutes).toBe(Math.round(rows.reduce((sum, r) => sum + r.songLength, 0) / 60000));
    expect(s.totals.tracks).toBe(new Set(rows.map((r) => r.idSong)).size);
    expect(s.totals.artists).toBe(new Set(rows.flatMap((r) => split(r.artist))).size);
    expect(s.totals.albums).toBe(new Set(rows.map((r) => r.idAlbum)).size);
  });

  test('top artists and genres', () => {
    expect(s.topArtists.map(({ name, plays }) => ({ name, plays }))).toEqual(top5(countBy((r) => split(r.artist))));
    expect(s.topGenres).toEqual(top5(countBy((r) => split(r.genre))));
  });

  test('top tracks play counts', () => {
    const counts = [...countBy((r) => [r.idSong]).values()].sort((a, b) => b - a).slice(0, 5);
    expect(s.topTracks.map((t) => t.plays)).toEqual(counts);
  });

  test('plays per month add up and match a date-based count', () => {
    const monthly = Array(12).fill(0);
    rows.forEach((r) => monthly[monthOf(r)]++);
    expect(s.monthly).toEqual(monthly);
    expect(s.monthly.reduce((a, b) => a + b, 0)).toBe(3000);
  });

  test('artist days and race match a brute-force count', () => {
    const daysBy = new Map();
    const playsBy = new Map();
    const monthsBy = new Map();
    rows.forEach((r) => split(r.artist).forEach((name) => {
      if (!daysBy.has(name)) { daysBy.set(name, new Set()); monthsBy.set(name, Array(12).fill(0)); }
      daysBy.get(name).add(dayOf(r));
      monthsBy.get(name)[monthOf(r)]++;
      playsBy.set(name, (playsBy.get(name) || 0) + 1);
    }));
    s.topArtists.forEach((a) => expect(a.days).toBe(daysBy.get(a.name).size));

    const top6 = [...playsBy.entries()]
      .sort((a, b) => b[1] - a[1] || (a[0].toLowerCase() < b[0].toLowerCase() ? -1 : 1))
      .slice(0, 6).map(([name]) => name);
    expect(s.race.artists.map((a) => a.name)).toEqual(top6);
    s.race.artists.forEach((a) => {
      let total = 0;
      expect(a.monthly).toEqual(monthsBy.get(a.name).map((n) => (total += n)));
      expect(a.monthly[11]).toBe(playsBy.get(a.name));
    });
  });

  test('quiz tracks play counts', () => {
    const counts = [...countBy((r) => [r.idSong]).values()].sort((a, b) => b - a).slice(0, 10);
    expect(s.quizTracks.map((t) => t.plays)).toEqual(counts);
  });

  test('longest streak and on repeat', () => {
    const days = new Set(rows.map(dayOf));
    let best = 0;
    days.forEach((d) => { let n = 0; while (days.has(d + n)) n++; best = Math.max(best, n); });
    expect(s.longestStreak.days).toBe(best);
    expect(s.onRepeat.plays).toBe(Math.max(...countBy((r) => [r.idSong + '|' + dayOf(r)]).values()));
  });
});
