// Music Recap: read-only data access. One SELECT per year on Played joined with Songs,
// read into plain row objects for computeRecapStats (helpers/recapStats.js).
// Load order: recapStats.js, recapData.js, recapCache.js.

// Some libraries hold broken Played rows (e.g. PlayDate -1.958, or 0.4: a time without a date). One of them
// would hide the whole history (issue #4) or list every year from 1900, so plays before 1990 are left out:
// no digital play history is that old. 32874 = OLE date of 1990-01-01.
var RECAP_YEARS_QUERY = 'SELECT MIN(PlayDate) AS FirstPlay, MAX(PlayDate) AS LastPlay FROM Played WHERE PlayDate >= 32874';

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

function recapBuildYearQuery(year) {
    recapCheckYear(year);
    var bounds = recapYearBoundsOle(year);
    return 'SELECT Played.IDSong, Played.PlayDate, Songs.SongTitle, Songs.Artist, Songs.Album, Songs.AlbumArtist, ' +
        'Songs.IDAlbum, Songs.Genre, Songs.SongLength, Songs.Year, Songs.DateAdded ' +
        'FROM Played JOIN Songs ON Songs.ID = Played.IDSong ' +
        'WHERE Played.PlayDate >= ' + Number(bounds.start) + ' AND Played.PlayDate < ' + Number(bounds.end) +
        ' AND Songs.TrackType IN (' + RECAP_MUSIC_TRACK_TYPES + ')';
}

function recapNumber(value) {
    return Number(value) || 0;
}

function recapString(value) {
    return String(value ?? '');
}

// Reads every row of a QueryResults into Row objects (see the shared contract for the shape).
function recapReadRows(qr) {
    var rows = [];
    if (!qr)
        return rows;
    while (!qr.eof) {
        rows.push({
            idSong: recapNumber(qr.fieldByName('IDSong')),
            playDate: recapNumber(qr.fieldByName('PlayDate')),
            title: recapString(qr.fieldByName('SongTitle')),
            artist: recapString(qr.fieldByName('Artist')),
            album: recapString(qr.fieldByName('Album')),
            albumArtist: recapString(qr.fieldByName('AlbumArtist')),
            idAlbum: recapNumber(qr.fieldByName('IDAlbum')),
            genre: recapString(qr.fieldByName('Genre')),
            songLength: recapNumber(qr.fieldByName('SongLength')),
            year: recapNumber(qr.fieldByName('Year')),
            dateAdded: recapNumber(qr.fieldByName('DateAdded'))
        });
        qr.next();
    }
    return rows;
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

async function recapLoadYearRows(year) {
    var sql = recapBuildYearQuery(year);
    var qr = await recapQueryAsync(sql);
    return recapReadRows(qr);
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
