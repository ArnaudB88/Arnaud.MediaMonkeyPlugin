// Music Recap uninstall script (info.json "uninstallScript"). MediaMonkey runs it once, in the main
// window, after the addon is removed. It removes the addon's cache folder <DataFolder>\MusicRecap.
// The helpers are not loaded here, so the path is built locally.

function recapUninstallCacheFolder() {
    var fs = app.filesystem;
    var local = function (promise) {
        return (typeof window !== 'undefined' && window && typeof window.localPromise === 'function') ? window.localPromise(promise) : promise;
    };
    var base = String(fs.getDataFolder() || '');
    if (!/^([A-Za-z]:[\\/]|\\\\)/.test(base))
        return Promise.resolve(false); // a recursive delete only below an absolute drive or UNC path, never a relative one
    if (!/[\\/]$/.test(base))
        base += '\\';
    var dir = base + 'MusicRecap';
    return local(fs.dirExistsAsync(dir)).then(function (exists) {
        if (!exists)
            return false;
        // recycle = false, onlyEmpty = false, dontDeleteFromDB = true: the folder holds only JSON cache files
        // and the MediaMonkey database must stay untouched.
        return local(fs.deleteFolderAsync(dir, false, false, true)).then(function () {
            return true;
        });
    }).catch(function (e) {
        console.error('Music Recap: could not remove cache folder ' + dir, e);
        return false;
    });
}

var recapUninstallPromise = recapUninstallCacheFolder();
