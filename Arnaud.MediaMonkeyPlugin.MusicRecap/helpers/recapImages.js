// Music Recap: pictures for the story slides (artist image, album art of a track).
// Pictures come from getThumbAsync, the call MediaMonkey's own artist and album headers use: it reads MediaMonkey's
// thumbnail cache and, when that size is missing, MediaMonkey makes it from the local picture (a file in its own
// Thumbs folder). getCachedThumb is not enough: it only answers for pictures already loaded in this session (issue
// found with a picture log: the 500 px file on disk still gave ''). Nothing online and nothing saved: in MediaMonkey
// the online search and saveThumbAsync sit on top of getThumbAsync, in the views' own code, and are never called here.
// An artist or album without a local picture gets the initial-letter fallback.
// Lookups pass canCreateNew: false (the default of app.getObject may add a missing artist/album object).
// Load order: recapStats.js, recapData.js, recapCache.js, recapImages.js.

// Picture log: true in an installed copy shows every lookup step in a box under the dialog, to copy into an issue.
// Keep it false in the repo (recapImages.test.js checks).
var RECAP_DEBUG = false;
var recapDebugLog = [];
var recapDebugListener = null; // set by the dialog while it shows the log

function recapDebug(text) {
    if (!RECAP_DEBUG)
        return;
    recapDebugLog.push(new Date().toISOString().slice(11, 23) + ' ' + text);
    if (typeof recapDebugListener === 'function')
        recapDebugListener();
}

var RECAP_IMAGE_DEFAULT_SIZE = 300;
var RECAP_IMAGE_MAX_SIZE = 1000;
var RECAP_IMAGE_TIMEOUT_MS = 10000; // a lookup that has not answered by then is cancelled and shows the initial

// Pixel size for getThumbAsync: a positive integer, default 300, at most 1000.
function recapImageSize(size) {
    var n = Math.round(Number(size));
    if (!(n > 0))
        return RECAP_IMAGE_DEFAULT_SIZE;
    return Math.min(n, RECAP_IMAGE_MAX_SIZE);
}

// Uses recapLocalPromise (recapData.js) when it is loaded, so the promise follows the window's lifetime.
function recapImagePromise(promise) {
    if (typeof recapLocalPromise === 'function')
        return recapLocalPromise(promise);
    return promise;
}

// The thumbnail of a MediaMonkey object at `size` px: a local path, or '' (none, '-' = MediaMonkey knows there is
// no image, an error or the time limit). Never rejects.
function recapThumb(obj, size) {
    return new Promise(function (resolve) {
        var label = JSON.stringify((obj && (obj.name || obj.title)) || '');
        var px = recapImageSize(size);
        var finished = false;
        var token, timer;
        var finish = function (raw, note) {
            if (finished)
                return;
            finished = true;
            clearTimeout(timer);
            var path = (typeof raw === 'string') ? raw.trim() : '';
            // Only local pictures: a file URL, a drive or UNC path, or an inline image. Never a web or script URL.
            var ok = /^(file:|data:image\/|[a-z]:[\\/]|\\\\)/i.test(path);
            if (RECAP_DEBUG) {
                var shown = JSON.stringify(raw);
                recapDebug('  ' + label + ' getThumbAsync(' + px + ') -> ' + (note ||
                    (shown && shown.length > 140 ? shown.slice(0, 140) + '..."' : shown) + (ok ? ' (used)' : '')));
            }
            resolve(ok ? path : '');
        };
        try {
            if (!obj || typeof obj.getThumbAsync !== 'function')
                return finish('', 'no getThumbAsync');
            timer = setTimeout(function () {
                try {
                    if (token !== undefined && typeof app !== 'undefined' && app && typeof app.cancelLoaderToken === 'function')
                        app.cancelLoaderToken(token);
                } catch (e) { /* the lookup is given up either way */ }
                finish('', 'timed out after ' + RECAP_IMAGE_TIMEOUT_MS + ' ms');
            }, RECAP_IMAGE_TIMEOUT_MS);
            token = obj.getThumbAsync(px, px, function (link) { finish(link); });
        } catch (e) {
            finish('', 'threw: ' + (e && e.message ? e.message : String(e)));
        }
    });
}

// app.getObject(type, info) resolved to the object, or null when missing / on error. Never throws.
async function recapGetExistingObject(objectType, info) {
    try {
        if (typeof app === 'undefined' || !app || typeof app.getObject !== 'function')
            return null;
        var query = Object.assign({}, info, { canCreateNew: false, canReturnEmpty: true });
        var obj = await recapImagePromise(app.getObject(objectType, query));
        recapDebug('getObject(' + objectType + ', ' + JSON.stringify(info) + ') -> ' +
            (obj ? 'id ' + obj.id + ', name ' + JSON.stringify(obj.name || obj.title || '') : String(obj)));
        return obj || null;
    } catch (e) {
        recapDebug('getObject(' + objectType + ', ' + JSON.stringify(info) + ') threw: ' + (e && e.message ? e.message : String(e)));
        return null;
    }
}

// Image URL of the artist called `name`, or '' when MediaMonkey has no local picture. Never throws or rejects.
async function recapArtistImage(name, size) {
    try {
        var artistName = typeof name === 'string' ? name.trim() : '';
        if (!artistName)
            return '';
        var artist = await recapGetExistingObject('artist', { name: artistName });
        return artist ? await recapImagePromise(recapThumb(artist, size)) : '';
    } catch (e) {
        return '';
    }
}

// Album-art URL for the song with id `idSong`: the track's own picture, else its album's; '' when none.
// Never throws or rejects.
async function recapTrackImage(idSong, size) {
    try {
        var id = Number(idSong);
        if (!Number.isInteger(id) || id <= 0)
            return '';
        var track = await recapGetExistingObject('track', { id: id });
        if (!track)
            return '';
        var path = await recapImagePromise(recapThumb(track, size));
        if (path)
            return path;
        var idAlbum = Number(track.idalbum);
        if (!Number.isInteger(idAlbum) || idAlbum <= 0)
            return '';
        var album = await recapGetExistingObject('album', {
            id: idAlbum,
            name: track.album,
            artist: track.albumArtist || track.artist
        });
        return album ? await recapImagePromise(recapThumb(album, size)) : '';
    } catch (e) {
        return '';
    }
}
