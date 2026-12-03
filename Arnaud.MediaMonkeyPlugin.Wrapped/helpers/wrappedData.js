// Wrapped: read-only data access. One SELECT per year on Played joined with Songs,
// read into plain row objects for computeWrappedStats (helpers/wrappedStats.js).
// Load order: wrappedStats.js, wrappedData.js, wrappedCache.js.

var WRAPPED_YEARS_QUERY = 'SELECT MIN(PlayDate) AS FirstPlay, MAX(PlayDate) AS LastPlay FROM Played';

// Songs.TrackType values that count as music: 0 music, 3 classical, 4 music video
// (MediaMonkey's order: music, podcast, audiobook, classical, musicvideo, video, tv, videopodcast).
// Podcasts, audiobooks and videos would otherwise dominate minutes and top artists.
var WRAPPED_MUSIC_TRACK_TYPES = '0, 3, 4';

// Throws unless year is an integer in 1900..2999 (it ends up inside SQL text).
function wrappedCheckYear(year) {
    if (typeof year !== 'number' || !Number.isInteger(year) || year < 1900 || year > 2999)
        throw new Error('Wrapped: invalid year ' + String(year));
    return year;
}

function wrappedBuildYearQuery(year) {
    wrappedCheckYear(year);
    var bounds = wrappedYearBoundsOle(year);
    return 'SELECT Played.IDSong, Played.PlayDate, Songs.SongTitle, Songs.Artist, Songs.Album, Songs.AlbumArtist, ' +
        'Songs.IDAlbum, Songs.Genre, Songs.SongLength, Songs.Year, Songs.DateAdded ' +
        'FROM Played JOIN Songs ON Songs.ID = Played.IDSong ' +
        'WHERE Played.PlayDate >= ' + Number(bounds.start) + ' AND Played.PlayDate < ' + Number(bounds.end) +
        ' AND Songs.TrackType IN (' + WRAPPED_MUSIC_TRACK_TYPES + ')';
}

function wrappedNumber(value) {
    return Number(value) || 0;
}

function wrappedString(value) {
    return String(value ?? '');
}

// Reads every row of a QueryResults into Row objects (see the shared contract for the shape).
function wrappedReadRows(qr) {
    var rows = [];
    if (!qr)
        return rows;
    while (!qr.eof) {
        rows.push({
            idSong: wrappedNumber(qr.fieldByName('IDSong')),
            playDate: wrappedNumber(qr.fieldByName('PlayDate')),
            title: wrappedString(qr.fieldByName('SongTitle')),
            artist: wrappedString(qr.fieldByName('Artist')),
            album: wrappedString(qr.fieldByName('Album')),
            albumArtist: wrappedString(qr.fieldByName('AlbumArtist')),
            idAlbum: wrappedNumber(qr.fieldByName('IDAlbum')),
            genre: wrappedString(qr.fieldByName('Genre')),
            songLength: wrappedNumber(qr.fieldByName('SongLength')),
            year: wrappedNumber(qr.fieldByName('Year')),
            dateAdded: wrappedNumber(qr.fieldByName('DateAdded'))
        });
        qr.next();
    }
    return rows;
}

// Ties a native promise to the current window's lifetime when MediaMonkey offers that.
function wrappedLocalPromise(promise) {
    if (typeof window !== 'undefined' && window && typeof window.localPromise === 'function')
        return window.localPromise(promise);
    return promise;
}

function wrappedQueryAsync(sql) {
    return wrappedLocalPromise(app.db.getQueryResultAsync(sql));
}

async function wrappedLoadYearRows(year) {
    var sql = wrappedBuildYearQuery(year);
    var qr = await wrappedQueryAsync(sql);
    return wrappedReadRows(qr);
}

// { firstYear, lastYear } of the Played history, or null when Played is empty.
async function wrappedLoadYearRange() {
    var qr = await wrappedQueryAsync(WRAPPED_YEARS_QUERY);
    if (!qr || qr.eof)
        return null;
    var first = Number(qr.fieldByName('FirstPlay'));
    var last = Number(qr.fieldByName('LastPlay'));
    if (!(first > 0) || !(last > 0))
        return null;
    return {
        firstYear: wrappedOleToDate(first).getUTCFullYear(),
        lastYear: wrappedOleToDate(last).getUTCFullYear()
    };
}
