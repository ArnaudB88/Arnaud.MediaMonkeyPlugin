// Music Recap: pure statistics engine. No `app`, `window` or DOM access.
// PlayDate / DateAdded are OLE dates (days since 1899-12-30, fraction = time of day) holding
// NAIVE wall-clock time, so every conversion here works in UTC to stay independent of the time zone.

// 4: newcomers (3: artist days, track/album ids, quizTracks and the monthly artist race; 2: music track types only, albums grouped by IDAlbum).
var RECAP_SCHEMA_VERSION = 4;
var RECAP_VARIOUS_ARTISTS = 'Various Artists';
var RECAP_OLE_EPOCH_MS = Date.UTC(1899, 11, 30);
var RECAP_MS_PER_DAY = 86400000;
var RECAP_TOP_COUNT = 5;
var RECAP_QUIZ_COUNT = 10;
var RECAP_RACE_COUNT = 6;

function recapYearBoundsOle(year) {
  return {
    start: (Date.UTC(year, 0, 1) - RECAP_OLE_EPOCH_MS) / RECAP_MS_PER_DAY,
    end: (Date.UTC(year + 1, 0, 1) - RECAP_OLE_EPOCH_MS) / RECAP_MS_PER_DAY
  };
}

// The returned Date carries the wall-clock value in its UTC fields: read it with getUTC* only.
function recapOleToDate(ole) {
  return new Date(RECAP_OLE_EPOCH_MS + Math.round(ole * RECAP_MS_PER_DAY));
}

function recapOleToDayKey(ole) {
  var d = recapOleToDate(ole);
  var month = String(d.getUTCMonth() + 1).padStart(2, '0');
  var day = String(d.getUTCDate()).padStart(2, '0');
  return d.getUTCFullYear() + '-' + month + '-' + day;
}

function recapSplitMulti(value) {
  if (value === null || value === undefined) return [];
  return String(value).split(';').map(function (part) { return part.trim(); }).filter(function (part) { return part !== ''; });
}

// Deterministic, locale-independent string order (case-insensitive first, then exact).
function recapCompareText(a, b) {
  var la = String(a).toLowerCase();
  var lb = String(b).toLowerCase();
  if (la !== lb) return la < lb ? -1 : 1;
  if (a !== b) return a < b ? -1 : 1;
  return 0;
}

// Adds one play to a Map keyed case-insensitively; the first-seen entry keeps its display fields.
function recapCount(map, key, makeEntry, songLength) {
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

// Sorts by plays desc, then by the given text fields asc; returns the top `count` entries (default 5).
function recapTop(map, textFields, count) {
  return Array.from(map.values()).sort(function (a, b) {
    if (b.plays !== a.plays) return b.plays - a.plays;
    for (var i = 0; i < textFields.length; i++) {
      var c = recapCompareText(a[textFields[i]], b[textFields[i]]);
      if (c !== 0) return c;
    }
    return 0;
  }).slice(0, count || RECAP_TOP_COUNT);
}

// Keeps the earliest DateAdded (0 = unknown) of the songs played for an entry.
function recapKeepAdded(entry, dateAdded) {
  if (dateAdded > 0 && !(entry.added <= dateAdded)) entry.added = dateAdded;
}

function recapAddedYear(entry) {
  return entry.added > 0 ? recapOleToDate(entry.added).getUTCFullYear() : null;
}

// Artists and albums first played in the year, or null without plays before the year (nothing to compare with).
// earlier: { artists: Set of lower-cased names, albums: Set of IDAlbum } (recapReadEarlier in recapData.js).
// shortcut: albums without an IDAlbum are never newcomers, add a name key when MediaMonkey leaves IDAlbum empty.
function recapNewcomers(artists, albums, earlier) {
  if (!earlier) return null;
  var newArtists = Array.from(artists.values()).filter(function (e) { return !earlier.artists.has(e.name.toLowerCase()); });
  var newAlbums = Array.from(recapAlbumArtists(albums).values()).filter(function (e) { return e.idAlbum > 0 && !earlier.albums.has(e.idAlbum); });
  return {
    artists: newArtists.length,
    albums: newAlbums.length,
    topArtists: recapTop(newArtists, ['name']).map(function (e) {
      return { name: e.name, plays: e.plays, addedYear: recapAddedYear(e) };
    }),
    topAlbums: recapTop(newAlbums, ['album', 'artist']).map(function (e) {
      return { idAlbum: e.idAlbum, album: e.album, artist: e.artist, plays: e.plays, addedYear: recapAddedYear(e) };
    })
  };
}

// Aggregates plays one at a time: add(row) for each play, then finish(now) builds the stats object.
// recapData streams the query into it, so no array with every play is held in memory.
// earlier (optional): the artists and albums played before the year, for the newcomers (see recapNewcomers).
function recapStatsAccumulator(year, earlier) {
  var bounds = recapYearBoundsOle(year);
  var playCount = 0;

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

  function add(row) {
    playCount++;
    var length = Number(row.songLength) || 0;
    totalMs += length;
    var date = recapOleToDate(row.playDate);
    var month = date.getUTCMonth();
    var day = Math.floor(row.playDate);
    var idAlbum = row.idAlbum > 0 ? row.idAlbum : 0;

    recapSplitMulti(row.artist).forEach(function (name) {
      var artist = recapCount(artists, name.toLowerCase(), function () {
        return { name: name, days: new Set(), months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
      }, length);
      artist.days.add(day);
      artist.months[month]++;
      recapKeepAdded(artist, row.dateAdded);
    });

    recapCount(tracks, row.idSong, function () {
      return { idSong: row.idSong, idAlbum: idAlbum, title: row.title, artist: row.artist };
    }, length);

    if (row.album) {
      // Same identity as MediaMonkey's own album views: Songs.IDAlbum; names only when there is no album id.
      var albumKey = idAlbum ? 'id:' + idAlbum
        : 'name:' + row.album.toLowerCase() + '\u0000' + (row.albumArtist || row.artist || '').toLowerCase();
      var album = recapCount(albums, albumKey, function () {
        return { idAlbum: idAlbum, album: row.album, albumArtist: row.albumArtist || '', trackArtist: row.artist || '', trackArtists: new Set() };
      }, length);
      album.trackArtists.add(String(row.artist || '').toLowerCase());
      recapKeepAdded(album, row.dateAdded);
    }

    recapSplitMulti(row.genre).forEach(function (name) {
      recapCount(genres, name.toLowerCase(), function () { return { name: name }; }, length);
    });

    monthly[month]++;
    weekdays[date.getUTCDay()]++;

    playDays.add(day);
    recapCount(songDays, row.idSong + '|' + day, function () { return { title: row.title, artist: row.artist, day: day }; }, length);

    if (row.dateAdded >= bounds.start && row.dateAdded < bounds.end) {
      newSongs.add(row.idSong);
      newPlays++;
    }
  }

  function finish(now) {
    return {
      schemaVersion: RECAP_SCHEMA_VERSION,
      year: year,
      computedAt: now.toISOString(),
      totals: {
        plays: playCount,
        minutes: Math.round(totalMs / 60000),
        tracks: tracks.size,
        artists: artists.size,
        albums: albums.size
      },
      topArtists: recapTop(artists, ['name']).map(function (e) {
        return { name: e.name, plays: e.plays, minutes: Math.round(e.ms / 60000), days: e.days.size };
      }),
      topTracks: recapTop(tracks, ['title', 'artist']).map(function (e) {
        return { idSong: e.idSong, idAlbum: e.idAlbum, title: e.title, artist: e.artist, plays: e.plays };
      }),
      topAlbums: recapTop(recapAlbumArtists(albums), ['album', 'artist']).map(function (e) {
        return { idAlbum: e.idAlbum, album: e.album, artist: e.artist, plays: e.plays };
      }),
      quizTracks: recapTop(tracks, ['title', 'artist'], RECAP_QUIZ_COUNT).map(function (e) {
        return { idSong: e.idSong, title: e.title, artist: e.artist, plays: e.plays };
      }),
      // Top artists' CUMULATIVE plays at the end of each month (index 0 = January).
      race: {
        artists: recapTop(artists, ['name'], RECAP_RACE_COUNT).map(function (e) {
          var total = 0;
          return { name: e.name, monthly: e.months.map(function (n) { return (total += n); }) };
        })
      },
      topGenres: recapTop(genres, ['name']).map(function (e) {
        return { name: e.name, plays: e.plays };
      }),
      monthly: monthly,
      busiestMonth: recapBusiest(monthly, 'month', 1),
      busiestWeekday: recapBusiest(weekdays, 'weekday', 0),
      longestStreak: recapLongestStreak(playDays),
      onRepeat: recapOnRepeat(songDays),
      newThisYear: { tracks: newSongs.size, plays: newPlays },
      newcomers: recapNewcomers(artists, albums, earlier),
      meta: { rowCount: playCount, queryMs: null }
    };
  }

  return { add: add, finish: finish };
}

function computeRecapStats(rows, year, now, earlier) {
  var acc = recapStatsAccumulator(year, earlier);
  (rows || []).forEach(acc.add);
  return acc.finish(now || new Date());
}

// Sets each album's display artist: its album artist, else its only track artist, else "Various Artists".
function recapAlbumArtists(albums) {
  albums.forEach(function (e) {
    e.artist = e.albumArtist || (e.trackArtists.size > 1 ? RECAP_VARIOUS_ARTISTS : e.trackArtist);
  });
  return albums;
}

// Highest bucket (earliest index wins a tie), or null when there are no plays.
function recapBusiest(counts, field, indexOffset) {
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
function recapLongestStreak(daySet) {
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
  return { days: bestLength, from: recapOleToDayKey(bestStart), to: recapOleToDayKey(bestStart + bestLength - 1) };
}

// Most plays of one song on one day (earliest day, then title, wins a tie), or null when empty.
function recapOnRepeat(songDays) {
  var best = null;
  songDays.forEach(function (e) {
    if (!best || e.plays > best.plays ||
      (e.plays === best.plays && (e.day < best.day || (e.day === best.day && recapCompareText(e.title, best.title) < 0)))) {
      best = e;
    }
  });
  if (!best) return null;
  return { title: best.title, artist: best.artist, date: recapOleToDayKey(best.day), plays: best.plays };
}
