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
async function recapLoadCache(key) {
    try {
        var path = recapCachePath(key);
        var exists = await recapLocalPromise(app.filesystem.fileExistsAsync(path));
        if (!exists)
            return null;
        var text = await recapLocalPromise(app.filesystem.loadTextFromFileAsync(path));
        if (!text)
            return null;
        var obj = JSON.parse(text);
        return obj && typeof obj === 'object' ? obj : null;
    } catch (e) {
        return null;
    }
}

// Writes <dir><key>.json. Returns true on success, false (logged) on failure. Never throws.
async function recapSaveCache(key, obj) {
    try {
        var fs = app.filesystem;
        var dir = recapCacheDir();
        var dirNoSep = dir.slice(0, -1);
        var dirExists = await recapLocalPromise(fs.dirExistsAsync(dirNoSep));
        if (!dirExists)
            await recapLocalPromise(fs.createFolderAsync(dirNoSep));
        await recapLocalPromise(fs.saveTextToFileAsync(dir + key + '.json', JSON.stringify(obj)));
        return true;
    } catch (e) {
        console.error('Music Recap: could not save cache ' + key, e);
        return false;
    }
}

// Stats for one year: from a fresh cache (no DB call) or recomputed with one SELECT.
// meta.fromCache tells the dialog which of the two happened.
async function recapGetYearStats(year, options) {
    recapCheckYear(year);
    var opts = options || {};
    var now = opts.now || new Date();
    var key = 'recap-' + year;
    if (!opts.force) {
        var cached = await recapLoadCache(key);
        if (recapIsFresh(cached, year, now)) {
            cached.meta = cached.meta || {};
            cached.meta.fromCache = true;
            return cached;
        }
    }
    var t0 = Date.now();
    var rows = await recapLoadYearRows(year);
    var stats = computeRecapStats(rows, year, now);
    stats.meta = stats.meta || { rowCount: rows.length };
    stats.meta.queryMs = Date.now() - t0;
    stats.meta.fromCache = false;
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
