// Music Recap: pictures for the story slides (artist image, album art of a track).
// Read-only: only the thumbnails MediaMonkey already has in its cache are used (getCachedThumb).
// getThumbAsync is deliberately not called: in MediaMonkey's own code the online image search and the saving
// of found images (saveThumbAsync) sit on top of it, and the native side may still read files and generate
// thumbnails. An artist or album that MediaMonkey has never shown a picture for simply gets the initial-letter fallback.
// Lookups pass canCreateNew: false (the default of app.getObject may add a missing artist/album object).
// Load order: recapStats.js, recapData.js, recapCache.js, recapImages.js.

var RECAP_IMAGE_DEFAULT_SIZE = 300;
var RECAP_IMAGE_MAX_SIZE = 1000;

// Pixel size for getCachedThumb: a positive integer, default 300, at most 1000.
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

// The cached thumbnail path of a MediaMonkey object, or ''. getCachedThumb returns '' when nothing is cached
// at that size yet and '-' when MediaMonkey knows there is no image; both become ''. Never throws.
function recapCachedThumb(obj, size) {
    try {
        if (!obj || typeof obj.getCachedThumb !== 'function')
            return '';
        var px = recapImageSize(size);
        var path = obj.getCachedThumb(px, px);
        if (typeof path !== 'string')
            return '';
        path = path.trim();
        // Only local pictures: a file URL, a drive or UNC path, or an inline image. Never a web or script URL.
        return /^(file:|data:image\/|[a-z]:[\\/]|\\\\)/i.test(path) ? path : '';
    } catch (e) {
        return '';
    }
}

// app.getObject(type, info) resolved to the object, or null when missing / on error. Never throws.
async function recapGetExistingObject(objectType, info) {
    try {
        if (typeof app === 'undefined' || !app || typeof app.getObject !== 'function')
            return null;
        var query = Object.assign({}, info, { canCreateNew: false, canReturnEmpty: true });
        var obj = await recapImagePromise(app.getObject(objectType, query));
        return obj || null;
    } catch (e) {
        return null;
    }
}

// Image URL of the artist called `name`, or '' when MediaMonkey has none cached. Never throws or rejects.
async function recapArtistImage(name, size) {
    try {
        var artistName = typeof name === 'string' ? name.trim() : '';
        if (!artistName)
            return '';
        var artist = await recapGetExistingObject('artist', { name: artistName });
        return recapCachedThumb(artist, size);
    } catch (e) {
        return '';
    }
}

// Album-art URL for the song with id `idSong`: the track's own cached thumbnail, else its album's; '' when none.
// Never throws or rejects.
async function recapTrackImage(idSong, size) {
    try {
        var id = Number(idSong);
        if (!Number.isInteger(id) || id <= 0)
            return '';
        var track = await recapGetExistingObject('track', { id: id });
        if (!track)
            return '';
        var path = recapCachedThumb(track, size);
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
        return recapCachedThumb(album, size);
    } catch (e) {
        return '';
    }
}
