// Wrapped: pure statistics engine. No `app`, `window` or DOM access.
// PlayDate / DateAdded are OLE dates (days since 1899-12-30, fraction = time of day) holding
// NAIVE wall-clock time, so every conversion here works in UTC to stay independent of the time zone.

var WRAPPED_SCHEMA_VERSION = 1;
var WRAPPED_OLE_EPOCH_MS = Date.UTC(1899, 11, 30);
var WRAPPED_MS_PER_DAY = 86400000;
var WRAPPED_TOP_COUNT = 5;

function wrappedYearBoundsOle(year) {
  return {
    start: (Date.UTC(year, 0, 1) - WRAPPED_OLE_EPOCH_MS) / WRAPPED_MS_PER_DAY,
    end: (Date.UTC(year + 1, 0, 1) - WRAPPED_OLE_EPOCH_MS) / WRAPPED_MS_PER_DAY
  };
}

// The returned Date carries the wall-clock value in its UTC fields: read it with getUTC* only.
function wrappedOleToDate(ole) {
  return new Date(WRAPPED_OLE_EPOCH_MS + Math.round(ole * WRAPPED_MS_PER_DAY));
}

function wrappedOleToDayKey(ole) {
  var d = wrappedOleToDate(ole);
  var month = String(d.getUTCMonth() + 1).padStart(2, '0');
  var day = String(d.getUTCDate()).padStart(2, '0');
  return d.getUTCFullYear() + '-' + month + '-' + day;
}

function wrappedSplitMulti(value) {
  if (value === null || value === undefined) return [];
  return String(value).split(';').map(function (part) { return part.trim(); }).filter(function (part) { return part !== ''; });
}

// Deterministic, locale-independent string order (case-insensitive first, then exact).
function wrappedCompareText(a, b) {
  var la = String(a).toLowerCase();
  var lb = String(b).toLowerCase();
  if (la !== lb) return la < lb ? -1 : 1;
  if (a !== b) return a < b ? -1 : 1;
  return 0;
}

// Adds one play to a Map keyed case-insensitively; the first-seen entry keeps its display fields.
function wrappedCount(map, key, makeEntry, songLength) {
  var entry = map.get(key);
  if (!entry) {
    entry = makeEntry();
    entry.plays = 0;
    entry.ms = 0;
    map.set(key, entry);
  }
  entry.plays++;
  entry.ms += songLength;
  return entry;
}

// Sorts by plays desc, then by the given text fields asc; returns the top entries.
function wrappedTop(map, textFields) {
  return Array.from(map.values()).sort(function (a, b) {
    if (b.plays !== a.plays) return b.plays - a.plays;
    for (var i = 0; i < textFields.length; i++) {
      var c = wrappedCompareText(a[textFields[i]], b[textFields[i]]);
      if (c !== 0) return c;
    }
    return 0;
  }).slice(0, WRAPPED_TOP_COUNT);
}

function computeWrappedStats(rows, year, now) {
  rows = rows || [];
  now = now || new Date();
  var bounds = wrappedYearBoundsOle(year);

  var totalMs = 0;
  var artists = new Map();
  var tracks = new Map();
  var albums = new Map();
  var genres = new Map();
  var monthly = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  var weekdays = [0, 0, 0, 0, 0, 0, 0];
  var playDays = new Set();       // integer OLE day numbers with >= 1 play
  var songDays = new Map();       // idSong + day -> { title, artist, day, plays }
  var newSongs = new Set();
  var newPlays = 0;

  rows.forEach(function (row) {
    var length = Number(row.songLength) || 0;
    totalMs += length;

    wrappedSplitMulti(row.artist).forEach(function (name) {
      wrappedCount(artists, name.toLowerCase(), function () { return { name: name }; }, length);
    });

    wrappedCount(tracks, row.idSong, function () { return { title: row.title, artist: row.artist }; }, length);

    if (row.album) {
      var albumArtist = row.albumArtist || row.artist || '';
      var albumKey = row.album.toLowerCase() + '\u0000' + albumArtist.toLowerCase();
      wrappedCount(albums, albumKey, function () { return { album: row.album, artist: albumArtist }; }, length);
    }

    wrappedSplitMulti(row.genre).forEach(function (name) {
      wrappedCount(genres, name.toLowerCase(), function () { return { name: name }; }, length);
    });

    var date = wrappedOleToDate(row.playDate);
    monthly[date.getUTCMonth()]++;
    weekdays[date.getUTCDay()]++;

    var day = Math.floor(row.playDate);
    playDays.add(day);
    wrappedCount(songDays, row.idSong + '|' + day, function () { return { title: row.title, artist: row.artist, day: day }; }, length);

    if (row.dateAdded >= bounds.start && row.dateAdded < bounds.end) {
      newSongs.add(row.idSong);
      newPlays++;
    }
  });

  return {
    schemaVersion: WRAPPED_SCHEMA_VERSION,
    year: year,
    computedAt: now.toISOString(),
    totals: {
      plays: rows.length,
      minutes: Math.round(totalMs / 60000),
      tracks: tracks.size,
      artists: artists.size,
      albums: albums.size
    },
    topArtists: wrappedTop(artists, ['name']).map(function (e) {
      return { name: e.name, plays: e.plays, minutes: Math.round(e.ms / 60000) };
    }),
    topTracks: wrappedTop(tracks, ['title', 'artist']).map(function (e) {
      return { title: e.title, artist: e.artist, plays: e.plays };
    }),
    topAlbums: wrappedTop(albums, ['album', 'artist']).map(function (e) {
      return { album: e.album, artist: e.artist, plays: e.plays };
    }),
    topGenres: wrappedTop(genres, ['name']).map(function (e) {
      return { name: e.name, plays: e.plays };
    }),
    monthly: monthly,
    busiestMonth: wrappedBusiest(monthly, 'month', 1),
    busiestWeekday: wrappedBusiest(weekdays, 'weekday', 0),
    longestStreak: wrappedLongestStreak(playDays),
    onRepeat: wrappedOnRepeat(songDays),
    newThisYear: { tracks: newSongs.size, plays: newPlays },
    meta: { rowCount: rows.length, queryMs: null }
  };
}

// Highest bucket (earliest index wins a tie), or null when there are no plays.
function wrappedBusiest(counts, field, indexOffset) {
  var best = -1;
  for (var i = 0; i < counts.length; i++) {
    if (counts[i] > 0 && (best < 0 || counts[i] > counts[best])) best = i;
  }
  if (best < 0) return null;
  var result = {};
  result[field] = best + indexOffset;
  result.plays = counts[best];
  return result;
}

// Longest run of consecutive day numbers (earliest run wins a tie), or null when empty.
function wrappedLongestStreak(daySet) {
  var days = Array.from(daySet).sort(function (a, b) { return a - b; });
  if (days.length === 0) return null;
  var bestStart = days[0];
  var bestLength = 1;
  var runStart = days[0];
  for (var i = 1; i <= days.length; i++) {
    if (i < days.length && days[i] === days[i - 1] + 1) continue;
    var runLength = days[i - 1] - runStart + 1;
    if (runLength > bestLength) {
      bestLength = runLength;
      bestStart = runStart;
    }
    if (i < days.length) runStart = days[i];
  }
  return { days: bestLength, from: wrappedOleToDayKey(bestStart), to: wrappedOleToDayKey(bestStart + bestLength - 1) };
}

// Most plays of one song on one day (earliest day, then title, wins a tie), or null when empty.
function wrappedOnRepeat(songDays) {
  var best = null;
  songDays.forEach(function (e) {
    if (!best || e.plays > best.plays ||
      (e.plays === best.plays && (e.day < best.day || (e.day === best.day && wrappedCompareText(e.title, best.title) < 0)))) {
      best = e;
    }
  });
  if (!best) return null;
  return { title: best.title, artist: best.artist, date: wrappedOleToDayKey(best.day), plays: best.plays };
}
