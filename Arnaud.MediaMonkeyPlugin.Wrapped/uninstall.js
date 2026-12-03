// Wrapped uninstall script (info.json "uninstallScript"). MediaMonkey runs it once, in the main
// window, after the addon is removed. It removes the addon's cache folder <DataFolder>\ArnaudWrapped.
// The helpers are not loaded here, so the path is built locally.

function wrappedUninstallCacheFolder() {
    var fs = app.filesystem;
    var local = function (promise) {
        return (typeof window !== 'undefined' && window && typeof window.localPromise === 'function') ? window.localPromise(promise) : promise;
    };
    var base = String(fs.getDataFolder() || '');
    if (!base)
        return Promise.resolve(false); // never fall back to a relative path
    if (!/[\\/]$/.test(base))
        base += '\\';
    var dir = base + 'ArnaudWrapped';
    return local(fs.dirExistsAsync(dir)).then(function (exists) {
        if (!exists)
            return false;
        // recycle = false, onlyEmpty = false, dontDeleteFromDB = true: the folder holds only JSON cache files
        // and the MediaMonkey database must stay untouched.
        return local(fs.deleteFolderAsync(dir, false, false, true)).then(function () {
            return true;
        });
    }).catch(function (e) {
        console.error('Wrapped: could not remove cache folder ' + dir, e);
        return false;
    });
}

var wrappedUninstallPromise = wrappedUninstallCacheFolder();
