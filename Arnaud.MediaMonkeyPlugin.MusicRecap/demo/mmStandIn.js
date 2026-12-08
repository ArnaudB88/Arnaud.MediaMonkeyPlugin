// Music Recap demo: a stand-in for exactly the MediaMonkey globals that dialogs/dlgRecap.js and the helpers use,
// so demo/index.html runs the REAL addon scripts in any Chromium browser (file://, no server, no MediaMonkey).
// Never packaged (build.ps1 lists the items it ships).
//
//   requirejs (no-op: index.html loads the helpers with <script> tags), _ (identity), getAllUIElements,
//   newStringList, window.localPromise, window.localListen, window._cleanUpCalled, requestTimeout,
//   controls on [data-control-class] elements: Dropdown (dataSource, focusedIndex, 'change' event),
//   Button (disabled, 'click'), Buttons (renders btnClose),
//   app.db.getQueryResultAsync (SELECT only, answered by demoRunQuery over window.demoDb, see demoData.js),
//   app.filesystem (in-memory: the JSON cache lives as long as the page),
//   app.getObject (artist / track / album objects whose getThumbAsync answers a generated picture, '-' or ''),
//   app.cancelLoaderToken.
//
// Needs demoData.js loaded first; window.demoDb must be set (index.html does it) before init() runs.

function requirejs() {
    // MediaMonkey loads the addon's helpers here; the demo page loads them with <script> tags.
}

function _(text) {
    return text;
}

window._cleanUpCalled = false;

window.localPromise = function (promise) {
    return promise;
};

window.localListen = function (element, eventName, handler, capture) {
    element.addEventListener(eventName, handler, !!capture);
};

// Like MediaMonkey's: the callback is skipped once the dialog is closed. Returns a setTimeout handle (clearTimeout works).
function requestTimeout(callback, ms) {
    return setTimeout(function () {
        if (!window._cleanUpCalled)
            callback();
    }, ms);
}

function newStringList() {
    var items = [];
    return {
        add: function (text) { items.push(String(text)); },
        getValue: function (index) { return items[index]; },
        get count() { return items.length; }
    };
}

// ---------------------------------------------------------------------------------------------
// Controls (MediaMonkey builds them from data-control-class; here: plain HTML controls)
// ---------------------------------------------------------------------------------------------

var demoControlFactories = {
    // A native <select>; its 'change' event bubbles to the control element, where the dialog listens.
    Dropdown: function (element) {
        var select = document.createElement('select');
        select.className = 'demoControl demoDropdown';
        element.textContent = '';
        element.appendChild(select);
        var source = null;
        return {
            get dataSource() { return source; },
            set dataSource(list) {
                source = list;
                select.textContent = '';
                for (var i = 0; list && i < list.count; i++) {
                    var option = document.createElement('option');
                    option.textContent = list.getValue(i);
                    select.appendChild(option);
                }
            },
            get focusedIndex() { return select.selectedIndex; },
            set focusedIndex(index) { select.selectedIndex = index; }
        };
    },

    // A native <button> with the element's text; a click bubbles to the control element.
    Button: function (element) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'demoControl demoButton';
        button.textContent = element.textContent.trim();
        if (element.getAttribute('data-tip'))
            button.title = element.getAttribute('data-tip');
        element.textContent = '';
        element.appendChild(button);
        return {
            get disabled() { return button.disabled; },
            set disabled(value) { button.disabled = !!value; }
        };
    },

    // The dialog's standard buttons: only btnClose. Closing marks the dialog cleaned up (timers stop) and calls
    // window.demoOnClose (set by index.html).
    Buttons: function (element) {
        element.classList.add('demoButtons');
        var close = element.querySelector('[data-id="btnClose"]');
        if (close) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'demoControl demoButton';
            button.textContent = 'Close';
            close.appendChild(button);
            close.addEventListener('click', function () {
                window._cleanUpCalled = true;
                if (typeof window.demoOnClose === 'function')
                    window.demoOnClose();
            });
        }
        return {};
    }
};

// Builds the controls under `root`, the way MediaMonkey does before it calls init().
function demoInitControls(root) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-control-class]'), function (element) {
        var factory = demoControlFactories[element.getAttribute('data-control-class')];
        if (factory && !element.controlClass)
            element.controlClass = factory(element);
    });
}

function getAllUIElements() {
    var ui = {};
    Array.prototype.forEach.call(document.querySelectorAll('[data-id]'), function (element) {
        ui[element.getAttribute('data-id')] = element;
    });
    return ui;
}

// ---------------------------------------------------------------------------------------------
// app: database (SELECT only), file system (in memory), pictures
// ---------------------------------------------------------------------------------------------

// The in-memory file system: paths compared case-insensitively, without a trailing separator.
var demoFileSystem = { files: {}, folders: {} };

function demoPathKey(path) {
    return String(path).toLowerCase().replace(/[\\/]+$/, '');
}

var app = {
    db: {
        getQueryResultAsync: function (sql) {
            try {
                return Promise.resolve(demoRunQuery(window.demoDb, sql));
            } catch (e) {
                return Promise.reject(e);
            }
        }
    },

    filesystem: {
        getDataFolder: function () {
            return 'C:\\DemoUser\\AppData\\Roaming\\MediaMonkey5\\';
        },
        fileExistsAsync: function (path) {
            return Promise.resolve(Object.prototype.hasOwnProperty.call(demoFileSystem.files, demoPathKey(path)));
        },
        dirExistsAsync: function (path) {
            return Promise.resolve(!!demoFileSystem.folders[demoPathKey(path)]);
        },
        createFolderAsync: function (path) {
            demoFileSystem.folders[demoPathKey(path)] = true;
            return Promise.resolve(true);
        },
        loadTextFromFileAsync: function (path) {
            var key = demoPathKey(path);
            if (!Object.prototype.hasOwnProperty.call(demoFileSystem.files, key))
                return Promise.reject(new Error('File not found: ' + path));
            return Promise.resolve(demoFileSystem.files[key]);
        },
        saveTextToFileAsync: function (path, text) {
            demoFileSystem.files[demoPathKey(path)] = String(text);
            return Promise.resolve(true);
        }
    },

    // Existing objects only (the helpers pass canCreateNew: false): artist by name, track or album by id.
    // getThumbAsync(x, y, callback) answers later, like MediaMonkey: an artist or album with a picture gives an SVG
    // data URL, without one '-' (MediaMonkey: "no image"); a track gives '' (no own picture), so the helper falls back
    // to the track's album. It returns a loader token for app.cancelLoaderToken.
    getObject: function (type, query) {
        var db = window.demoDb;
        var q = query || {};
        var found = null;
        if (type === 'artist') {
            var name = String(q.name || '').toLowerCase();
            var artist = db.artists.filter(function (a) { return a.name.toLowerCase() === name; })[0];
            if (artist)
                found = { name: artist.name, getThumbAsync: demoThumbAsync(artist.picture ? demoPictureUrl('artist', artist.name) : '-') };
        } else if (type === 'track') {
            var song = db.songsById[Number(q.id)];
            if (song) {
                found = {
                    id: song.ID, title: song.SongTitle, artist: song.Artist, album: song.Album, albumArtist: song.AlbumArtist,
                    idalbum: song.IDAlbum, getThumbAsync: demoThumbAsync('')
                };
            }
        } else if (type === 'album') {
            var album = db.albums.filter(function (a) { return a.id === Number(q.id); })[0];
            if (album)
                found = { title: album.name, getThumbAsync: demoThumbAsync(album.picture ? demoPictureUrl('album', album.id) : '-') };
        }
        return Promise.resolve(found);
    },

    cancelLoaderToken: function () { }
};

// A getThumbAsync that answers `link` asynchronously and returns a loader token.
function demoThumbAsync(link) {
    return function (x, y, callback) {
        Promise.resolve().then(function () { callback(link); }); // async, but not on a timer (the tests pause the clock)
        return 1;
    };
}
