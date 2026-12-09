// Music Recap: JSON cache in <DataFolder>\MusicRecap\ (the only thing this addon writes).
// Needs recapStats.js and recapData.js loaded first.

function recapCacheDir() {
    var base = String(app.filesystem.getDataFolder() || '');
    // getDataFolder() ends with a separator (MediaMonkey's own code appends names directly); guard anyway.
    if (base && !/[\\/]$/.test(base))
        base += '\\';
    return base + 'MusicRecap\\';
}

function recapCachePath(key) {
    return recapCacheDir() + key + '.json';
}

// PURE. A year computed after it ended never changes; otherwise the entry is reused only on the day it was computed
// (so a year cached in December is recomputed once in January, to pick up its last plays).
function recapIsFresh(entry, year, now) {
    if (!entry || typeof entry !== 'object' || entry.schemaVersion !== RECAP_SCHEMA_VERSION)
        return false;
    var computed = new Date(entry.computedAt);
    if (isNaN(computed.getTime()))
        return false;
    if (computed.getFullYear() > year)
        return true;
    return computed.getFullYear() === now.getFullYear() &&
        computed.getMonth() === now.getMonth() &&
        computed.getDate() === now.getDate();
}

// PURE. True when a cached year has the stats shape the dialog renders (lists of objects, 12 monthly numbers).
// A corrupt or edited file fails this and is recalculated instead of reaching the renderers.
function recapIsValidStats(stats, year) {
    var isObject = function (v) { return !!v && typeof v === 'object' && !Array.isArray(v); };
    var isList = function (v) { return Array.isArray(v) && v.every(isObject); };
    return isObject(stats) && stats.year === year && isObject(stats.totals) && Number.isFinite(stats.totals.plays) &&
        ['topArtists', 'topTracks', 'topAlbums', 'topGenres', 'quizTracks'].every(function (k) { return isList(stats[k]); }) &&
        isObject(stats.race) && isList(stats.race.artists) &&
        (stats.newcomers === null || (isObject(stats.newcomers) && isList(stats.newcomers.topArtists) && isList(stats.newcomers.topAlbums))) &&
        Array.isArray(stats.monthly) && stats.monthly.length === 12 && stats.monthly.every(Number.isFinite);
}

// PURE. A year's Music Recap opens on December 1st of that year (local time); earlier years are always available.
function recapIsYearAvailable(year, now) {
    var current = now.getFullYear();
    return year < current || (year === current && now.getMonth() === 11);
}

// PURE. Calendar days from `now` until December 1st of `year`; 0 once it is available.
function recapDaysUntilAvailable(year, now) {
    if (recapIsYearAvailable(year, now))
        return 0;
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.max(0, Math.round((new Date(year, 11, 1) - today) / 86400000)); // round: DST days are 23/25 h
}

// Parsed cache object, or null when the file is missing or unreadable. Never throws.
// One native call: a missing file reads as empty or rejects, like MediaMonkey's own Last.fm cache reader expects.
async function recapLoadCache(key) {
    try {
        var text = await recapLocalPromise(app.filesystem.loadTextFromFileAsync(recapCachePath(key)));
        if (!text)
            return null;
        var obj = JSON.parse(text);
        return obj && typeof obj === 'object' ? obj : null;
    } catch (e) {
        return null;
    }
}

// True once the cache folder is known to exist: later saves skip the folder check.
var recapCacheDirReady = false;

// Writes <dir><key>.json. Returns true on success, false (logged) on failure. Never throws.
async function recapSaveCache(key, obj) {
    try {
        var fs = app.filesystem;
        var dir = recapCacheDir();
        if (!recapCacheDirReady) {
            var dirNoSep = dir.slice(0, -1);
            if (!await recapLocalPromise(fs.dirExistsAsync(dirNoSep)))
                await recapLocalPromise(fs.createFolderAsync(dirNoSep));
            recapCacheDirReady = true;
        }
        await recapLocalPromise(fs.saveTextToFileAsync(dir + key + '.json', JSON.stringify(obj)));
        return true;
    } catch (e) {
        recapCacheDirReady = false; // e.g. the folder was removed: check it again next time
        console.error('Music Recap: could not save cache ' + key, e);
        return false;
    }
}

// Stats for one year: from a fresh cache (no DB call) or recomputed from the database (recapLoadYearStats).
// meta.fromCache tells the dialog which of the two happened.
async function recapGetYearStats(year, options) {
    recapCheckYear(year);
    var opts = options || {};
    var now = opts.now || new Date();
    var key = 'recap-' + year;
    if (!opts.force) {
        var cached = await recapLoadCache(key);
        if (recapIsFresh(cached, year, now) && recapIsValidStats(cached, year)) {
            cached.meta = cached.meta || {};
            cached.meta.fromCache = true;
            return cached;
        }
    }
    var t0 = Date.now();
    var stats = await recapLoadYearStats(year, now);
    stats.meta.queryMs = Date.now() - t0;
    stats.meta.fromCache = false;
    // An empty year that is not over is not cached: its first play should show up right away (like the year range).
    if (stats.totals.plays > 0 || year < now.getFullYear())
        await recapSaveCache(key, stats);
    return stats;
}

// { firstYear, lastYear } of the play history, or null when nothing was ever played.
async function recapGetYearRange(options) {
    var opts = options || {};
    var now = opts.now || new Date();
    var key = 'recap-years';
    if (!opts.force) {
        var cached = await recapLoadCache(key);
        if (recapIsFresh(cached, now.getFullYear(), now) &&
            Number.isInteger(cached.firstYear) && Number.isInteger(cached.lastYear))
            return { firstYear: cached.firstYear, lastYear: cached.lastYear };
    }
    var range = await recapLoadYearRange();
    // An empty history is not cached: the first play should show up right away.
    if (range) {
        await recapSaveCache(key, {
            schemaVersion: RECAP_SCHEMA_VERSION,
            computedAt: now.toISOString(),
            firstYear: range.firstYear,
            lastYear: range.lastYear
        });
    }
    return range;
}
