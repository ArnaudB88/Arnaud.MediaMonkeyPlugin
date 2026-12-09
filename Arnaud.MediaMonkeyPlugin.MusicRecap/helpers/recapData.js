// Music Recap: read-only data access. Per year three SELECTs: the artists and albums played before the year,
// the songs played (once each), then the plays (IDSong, PlayDate), streamed into recapStatsAccumulator (helpers/recapStats.js).
// Load order: recapStats.js, recapData.js, recapCache.js.

// Some libraries hold broken Played rows (e.g. PlayDate -1.958, or 0.4: a time without a date). One of them
// would hide the whole history (issue #4) or list every year from 1900, so plays before 1990 are left out:
// no digital play history is that old. 32874 = OLE date of 1990-01-01.
var RECAP_FIRST_VALID_PLAY = 32874;
var RECAP_YEARS_QUERY = 'SELECT MIN(PlayDate) AS FirstPlay, MAX(PlayDate) AS LastPlay FROM Played WHERE PlayDate >= ' + RECAP_FIRST_VALID_PLAY;

// Songs.TrackType values that count as music: 0 music, 3 classical, 4 music video
// (MediaMonkey's order: music, podcast, audiobook, classical, musicvideo, video, tv, videopodcast).
// Podcasts, audiobooks and videos would otherwise dominate minutes and top artists.
var RECAP_MUSIC_TRACK_TYPES = '0, 3, 4';

// Throws unless year is an integer in 1900..2999 (it ends up inside SQL text).
function recapCheckYear(year) {
    if (typeof year !== 'number' || !Number.isInteger(year) || year < 1900 || year > 2999)
        throw new Error('Music Recap: invalid year ' + String(year));
    return year;
}

function recapPlayDateFilter(year) {
    recapCheckYear(year);
    var bounds = recapYearBoundsOle(year);
    return 'Played.PlayDate >= ' + Number(bounds.start) + ' AND Played.PlayDate < ' + Number(bounds.end);
}

// The songs played in the year, once each. Every fieldByName is a call into MediaMonkey's native side
// (the main cost of a recap), so song fields are read per song, not per play.
function recapBuildSongsQuery(year) {
    return 'SELECT Songs.ID, Songs.SongTitle, Songs.Artist, Songs.Album, Songs.AlbumArtist, Songs.IDAlbum, ' +
        'Songs.Genre, Songs.SongLength, Songs.DateAdded FROM Songs ' +
        'WHERE Songs.TrackType IN (' + RECAP_MUSIC_TRACK_TYPES + ') ' +
        'AND Songs.ID IN (SELECT Played.IDSong FROM Played WHERE ' + recapPlayDateFilter(year) + ')';
}

// The artists and albums played before the year (from 1990, like RECAP_YEARS_QUERY): whatever is not in it is a newcomer.
function recapBuildEarlierQuery(year) {
    recapCheckYear(year);
    return 'SELECT DISTINCT Songs.Artist, Songs.IDAlbum FROM Songs ' +
        'WHERE Songs.TrackType IN (' + RECAP_MUSIC_TRACK_TYPES + ') ' +
        'AND Songs.ID IN (SELECT Played.IDSong FROM Played WHERE Played.PlayDate >= ' + RECAP_FIRST_VALID_PLAY + ' AND Played.PlayDate < ' +
        Number(recapYearBoundsOle(year).start) + ')';
}

// The plays of the year: two columns per play.
function recapBuildPlaysQuery(year) {
    return 'SELECT Played.IDSong, Played.PlayDate FROM Played JOIN Songs ON Songs.ID = Played.IDSong ' +
        'WHERE ' + recapPlayDateFilter(year) + ' AND Songs.TrackType IN (' + RECAP_MUSIC_TRACK_TYPES + ')';
}

function recapNumber(value) {
    return Number(value) || 0;
}

function recapString(value) {
    return String(value ?? '');
}

// Reads the songs query into a Map idSong -> row object (the stats row shape, playDate set per play).
function recapReadSongs(qr) {
    var songs = new Map();
    while (qr && !qr.eof) {
        var idSong = recapNumber(qr.fieldByName('ID'));
        songs.set(idSong, {
            idSong: idSong,
            playDate: 0,
            title: recapString(qr.fieldByName('SongTitle')),
            artist: recapString(qr.fieldByName('Artist')),
            album: recapString(qr.fieldByName('Album')),
            albumArtist: recapString(qr.fieldByName('AlbumArtist')),
            idAlbum: recapNumber(qr.fieldByName('IDAlbum')),
            genre: recapString(qr.fieldByName('Genre')),
            songLength: recapNumber(qr.fieldByName('SongLength')),
            dateAdded: recapNumber(qr.fieldByName('DateAdded'))
        });
        qr.next();
    }
    return songs;
}

// Reads the earlier query into { artists: Set of lower-cased names, albums: Set of IDAlbum }, or null without earlier plays.
function recapReadEarlier(qr) {
    if (!qr || qr.eof)
        return null;
    var earlier = { artists: new Set(), albums: new Set() };
    while (!qr.eof) {
        recapSplitMulti(qr.fieldByName('Artist')).forEach(function (name) { earlier.artists.add(name.toLowerCase()); });
        earlier.albums.add(recapNumber(qr.fieldByName('IDAlbum')));
        qr.next();
    }
    return earlier;
}

// Ties a native promise to the current window's lifetime when MediaMonkey offers that.
function recapLocalPromise(promise) {
    if (typeof window !== 'undefined' && window && typeof window.localPromise === 'function')
        return window.localPromise(promise);
    return promise;
}

function recapQueryAsync(sql) {
    return recapLocalPromise(app.db.getQueryResultAsync(sql));
}

// Stats of one year: the songs once, then each play streamed into the accumulator (no array of all plays).
async function recapLoadYearStats(year, now) {
    var earlier = recapReadEarlier(await recapQueryAsync(recapBuildEarlierQuery(year)));
    var songs = recapReadSongs(await recapQueryAsync(recapBuildSongsQuery(year)));
    var acc = recapStatsAccumulator(year, earlier);
    var qr = await recapQueryAsync(recapBuildPlaysQuery(year));
    while (qr && !qr.eof) {
        // A song first played between the songs and plays queries is not in the map: that one play is left out.
        var song = songs.get(recapNumber(qr.fieldByName('IDSong')));
        if (song) {
            song.playDate = recapNumber(qr.fieldByName('PlayDate')); // add() only reads the row: reuse the song object
            acc.add(song);
        }
        qr.next();
    }
    return acc.finish(now || new Date());
}

// { firstYear, lastYear } of the Played history, or null when Played is empty.
async function recapLoadYearRange() {
    var qr = await recapQueryAsync(RECAP_YEARS_QUERY);
    if (!qr || qr.eof)
        return null;
    var first = Number(qr.fieldByName('FirstPlay'));
    var last = Number(qr.fieldByName('LastPlay'));
    if (!(first > 0) || !(last > 0))
        return null;
    return {
        firstYear: recapOleToDate(first).getUTCFullYear(),
        lastYear: recapOleToDate(last).getUTCFullYear()
    };
}
