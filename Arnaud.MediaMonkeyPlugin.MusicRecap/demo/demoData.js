// Music Recap demo: a seeded, deterministic library and play history for demo/index.html.
// Every artist, album and song name here is made up. Never packaged (build.ps1 lists the items it ships).
//
// DOM-free on purpose, so Jest can load it in a vm (see __tests__/recapDemo.test.js).
// Read-only like the addon: demoRunQuery only answers the SELECTs the helpers send (helpers/recapData.js: range, earlier, songs, plays; the earlier one through the songs branch)
// and honours the PlayDate bounds and the TrackType list it parses from the SQL text.
//
// Shape of the fake database (window.demoDb):
//   songs:  [{ ID, SongTitle, Artist, Album, AlbumArtist, IDAlbum, Genre, SongLength, Year, DateAdded, TrackType }]
//   played: [{ IDSong, PlayDate }]                 PlayDate / DateAdded: OLE dates holding naive wall-clock time
//   albums: [{ id, name, albumArtist, picture }]   artists: [{ name, picture }]
//   log: every SQL text received; rangeQueries / yearQueries: how many range and plays SELECTs were answered.

var DEMO_OLE_EPOCH_MS = Date.UTC(1899, 11, 30);
var DEMO_DAY_MS = 86400000;

// Track types as MediaMonkey numbers them: 0 music, 1 podcast, 2 audiobook, 3 classical, 4 music video, 5 video.
var DEMO_TRACK_TYPE = { music: 0, podcast: 1, audiobook: 2, classical: 3, musicVideo: 4, video: 5 };

var DEMO_ARTISTS = [
    'Nova Harbor', 'The Paper Comets', 'Lumi Vale', 'Orchid Static', 'Kiko Marlow', 'Saltwater Choir',
    'Desmond Rook', 'Velvet Lanterns', 'Ama Solenne', 'The Quiet Atlas', 'Juniper & Flint', 'Rosa Ventura',
    'Midnight Cartographers', 'Teo Larkspur', 'Glass Pavilion', 'Hollow Pines', 'Inez Calder', 'Static Bloom',
    'The Lemon Engines', 'Yara Nightingale', 'Copperline Coast', 'Felix Ombre', 'Neon Orchard', 'Sable & the Tides',
    'Wren Holloway', 'Mosaic Youth', 'Otto Brightwater', 'Parallel Kites', 'Celeste Moreau',
    'Zoë & the <Brackets>' // shows that library text is escaped
];

var DEMO_GENRES = ['Indie Pop', 'Synthwave', 'Folk', 'Jazz', 'Electronic', 'Rock', 'Soul', 'Hip-Hop', 'Ambient', 'Pop'];

var DEMO_TITLE_FIRST = ['Paper', 'Golden', 'Midnight', 'Electric', 'Silver', 'Quiet', 'Neon', 'Wild', 'Velvet', 'Broken',
    'Summer', 'Winter', 'Hidden', 'Faraway', 'Crystal', 'Lazy', 'Northern', 'Burning', 'Slow', 'Tiny'];
var DEMO_TITLE_SECOND = ['Hearts', 'Skies', 'Signals', 'Rivers', 'Avenue', 'Echoes', 'Lights', 'Machines', 'Gardens',
    'Letters', 'Waves', 'Satellites', 'Parade', 'Shadows', 'Mornings', 'Horizon', 'Fever', 'Postcards', 'Lullaby', 'Orbit'];
var DEMO_ALBUM_WORDS = ['Blue Hour', 'Tidal', 'Afterglow', 'Field Notes', 'Lantern Light', 'Low Tide', 'Paper Moon',
    'Long Way Round', 'Kaleidoscope', 'Open Windows', 'Second Nature', 'Daydreamer', 'Slow Motion', 'Weather Report'];

// Data sizes offered by the demo toolbar.
var DEMO_SIZES = ['empty', 'small', 'full'];

// mulberry32: a small seeded PRNG returning 0..1.
function demoRandom(seed) {
    var a = seed >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        var t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// FNV-1a hash of a text, for seeds.
function demoHash(text) {
    var h = 2166136261;
    var s = String(text);
    for (var i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function demoPick(rnd, list) {
    return list[Math.floor(rnd() * list.length)];
}

function demoShuffle(rnd, list) {
    var copy = list.slice();
    for (var i = copy.length - 1; i > 0; i--) {
        var j = Math.floor(rnd() * (i + 1));
        var swap = copy[i];
        copy[i] = copy[j];
        copy[j] = swap;
    }
    return copy;
}

// Index picked with probability proportional to weights[i].
function demoWeightedIndex(rnd, weights) {
    var total = 0;
    for (var i = 0; i < weights.length; i++)
        total += weights[i];
    var r = rnd() * total;
    for (var k = 0; k < weights.length; k++) {
        r -= weights[k];
        if (r < 0)
            return k;
    }
    return weights.length - 1;
}

// OLE date (days since 1899-12-30) of a naive wall-clock day; minutes = time of day.
function demoOle(year, monthIndex, day, minutes) {
    return (Date.UTC(year, monthIndex, day) - DEMO_OLE_EPOCH_MS) / DEMO_DAY_MS + (minutes || 0) / 1440;
}

// { year, month (0..11), day } of an integer OLE day number.
function demoOleDay(oleDay) {
    var d = new Date(DEMO_OLE_EPOCH_MS + Math.floor(oleDay) * DEMO_DAY_MS);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() };
}

// A generated picture (SVG data URL): a portrait-like shape for artists, a record sleeve for albums.
function demoPictureUrl(kind, key) {
    var rnd = demoRandom(demoHash(kind + ':' + String(key).toLowerCase()));
    var hue = Math.floor(rnd() * 360);
    var hue2 = (hue + 40 + Math.floor(rnd() * 140)) % 360;
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">' +
        '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0" stop-color="hsl(' + hue + ',70%,58%)"/><stop offset="1" stop-color="hsl(' + hue2 + ',60%,24%)"/>' +
        '</linearGradient></defs><rect width="300" height="300" fill="url(#g)"/>';
    if (kind === 'artist') {
        svg += '<circle cx="150" cy="118" r="58" fill="hsl(' + hue2 + ',45%,16%)" fill-opacity="0.75"/>' +
            '<path d="M40 300 C55 205 245 205 260 300 Z" fill="hsl(' + hue2 + ',45%,16%)" fill-opacity="0.75"/>';
    } else {
        var rings = 3 + Math.floor(rnd() * 4);
        for (var i = rings; i > 0; i--)
            svg += '<circle cx="150" cy="150" r="' + (i * 120 / rings) + '" fill="none" stroke="hsl(' + ((hue + i * 25) % 360) +
                ',80%,85%)" stroke-opacity="0.5" stroke-width="' + (2 + Math.floor(rnd() * 8)) + '"/>';
        svg += '<circle cx="150" cy="150" r="14" fill="hsl(' + hue + ',30%,12%)"/>';
    }
    svg += '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

// The library: about 30 artists with 1-3 albums each, two compilations, classical and music videos (music),
// plus a podcast, an audiobook and videos that the helpers' TrackType filter must leave out.
// firstYear = the first year of the play history; albums get added between the year before and the last year.
function demoBuildLibrary(firstYear, lastYear) {
    var rnd = demoRandom(demoHash('library'));
    var songs = [];
    var albums = [];
    var artists = [];
    var span = Math.max(1, lastYear - firstYear + 2); // years over which albums are added

    function addAlbum(name, albumArtist, picture) {
        var album = { id: albums.length + 1, name: name, albumArtist: albumArtist, picture: picture };
        albums.push(album);
        return album;
    }

    function addSong(fields) {
        var song = {
            ID: songs.length + 1,
            SongTitle: fields.title,
            Artist: fields.artist,
            Album: fields.album ? fields.album.name : '',
            AlbumArtist: fields.album ? fields.album.albumArtist : '',
            IDAlbum: fields.album ? fields.album.id : 0,
            Genre: fields.genre,
            SongLength: fields.length,
            Year: fields.year,
            DateAdded: fields.dateAdded,
            TrackType: fields.trackType,
            lead: fields.lead // index into artists of the artist "behind" the song (used for picking plays)
        };
        songs.push(song);
        return song;
    }

    function songTitle() {
        return demoPick(rnd, DEMO_TITLE_FIRST) + ' ' + demoPick(rnd, DEMO_TITLE_SECOND);
    }

    function addedOn(yearOffset) {
        var year = firstYear - 1 + yearOffset;
        return demoOle(year, Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 28), 600 + Math.floor(rnd() * 600));
    }

    DEMO_ARTISTS.forEach(function (name, index) {
        artists.push({ name: name, picture: index % 4 !== 3 && name.indexOf('<') < 0 });
        var genre = DEMO_GENRES[index % DEMO_GENRES.length] + (index % 7 === 3 ? '; ' + DEMO_GENRES[(index + 4) % DEMO_GENRES.length] : '');
        var albumCount = 1 + Math.floor(rnd() * 3);
        for (var a = 0; a < albumCount; a++) {
            var album = addAlbum(DEMO_ALBUM_WORDS[(index * 3 + a) % DEMO_ALBUM_WORDS.length] + (a === 2 ? ' (Deluxe)' : ''),
                name, albums.length % 3 !== 1);
            // The first album was already in the library when the history starts; later ones arrive over the years.
            var dateAdded = addedOn(a === 0 ? 0 : 1 + Math.floor(rnd() * (span - 1)));
            var releaseYear = demoOleDay(dateAdded).year - Math.floor(rnd() * 2);
            var trackCount = 6 + Math.floor(rnd() * 5);
            for (var t = 0; t < trackCount; t++) {
                var featuring = rnd() < 0.15 ? DEMO_ARTISTS[(index + 5 + t) % DEMO_ARTISTS.length] : '';
                addSong({
                    title: songTitle(), artist: featuring ? name + '; ' + featuring : name, album: album, genre: genre,
                    length: 150000 + Math.floor(rnd() * 180000), year: releaseYear, dateAdded: dateAdded,
                    trackType: DEMO_TRACK_TYPE.music, lead: index
                });
            }
        }
    });

    // Compilations: one with "Various Artists" as album artist, one without an album artist.
    var sampler = addAlbum('Summer Sampler', 'Various Artists', true);
    var mixtape = addAlbum('Late Night Mixtape', '', false);
    [sampler, mixtape].forEach(function (album, c) {
        var dateAdded = addedOn(1 + c * 2);
        for (var i = 0; i < 8; i++) {
            var lead = (c * 11 + i * 3) % DEMO_ARTISTS.length;
            addSong({
                title: songTitle(), artist: DEMO_ARTISTS[lead], album: album, genre: 'Pop',
                length: 170000 + Math.floor(rnd() * 90000), year: demoOleDay(dateAdded).year, dateAdded: dateAdded,
                trackType: DEMO_TRACK_TYPE.music, lead: lead
            });
        }
    });

    // Classical (counts as music) and music videos (count as music).
    var orchestraIndex = artists.length;
    artists.push({ name: 'Orchestra of the Seven Hills', picture: true });
    var suite = addAlbum('Harbour Suite', 'Orchestra of the Seven Hills', true);
    for (var m = 0; m < 6; m++) {
        addSong({
            title: 'Harbour Suite: ' + ['Prelude', 'Morning Fog', 'Gulls', 'Storm', 'Calm Water', 'Finale'][m],
            artist: 'Orchestra of the Seven Hills', album: suite, genre: 'Classical', length: 240000 + Math.floor(rnd() * 360000),
            year: firstYear - 2, dateAdded: addedOn(0), trackType: DEMO_TRACK_TYPE.classical, lead: orchestraIndex
        });
    }
    [0, 4].forEach(function (lead) {
        addSong({
            title: songTitle() + ' (Live Video)', artist: DEMO_ARTISTS[lead], album: null, genre: DEMO_GENRES[lead % DEMO_GENRES.length],
            length: 260000, year: firstYear, dateAdded: addedOn(1), trackType: DEMO_TRACK_TYPE.musicVideo, lead: lead
        });
    });

    // Not music: played a lot, so a missing TrackType filter would push them to the top of every list.
    var podcastIndex = artists.length;
    artists.push({ name: 'The Long Commute Podcast', picture: true });
    var podcast = addAlbum('The Long Commute', 'The Long Commute Podcast', true);
    for (var e = 1; e <= 60; e++) {
        addSong({
            title: 'Episode ' + e, artist: 'The Long Commute Podcast', album: podcast, genre: 'Podcast', length: 2700000,
            year: firstYear, dateAdded: addedOn(0), trackType: DEMO_TRACK_TYPE.podcast, lead: podcastIndex
        });
    }
    var bookIndex = artists.length;
    artists.push({ name: 'June Fairweather', picture: false });
    var book = addAlbum('The Lighthouse Keeper (Audiobook)', 'June Fairweather', true);
    for (var ch = 1; ch <= 20; ch++) {
        addSong({
            title: 'Chapter ' + ch, artist: 'June Fairweather', album: book, genre: 'Audiobook', length: 1800000,
            year: firstYear, dateAdded: addedOn(0), trackType: DEMO_TRACK_TYPE.audiobook, lead: bookIndex
        });
    }
    var videoIndex = artists.length;
    artists.push({ name: 'Tour Diary Crew', picture: false });
    for (var v = 1; v <= 5; v++) {
        addSong({
            title: 'Tour Diary, part ' + v, artist: 'Tour Diary Crew', album: null, genre: 'Video', length: 1500000,
            year: firstYear, dateAdded: addedOn(0), trackType: DEMO_TRACK_TYPE.video, lead: videoIndex
        });
    }

    // Two debut artists, added early in the last year: the newcomers of that year. Added last, so the rest stays the same.
    ['Marigold Avenue', 'Pico Sundance'].forEach(function (name, d) {
        var lead = artists.length;
        artists.push({ name: name, picture: d === 0, debut: true });
        var debut = addAlbum(['First Light', 'Pocket Planets'][d], name, true);
        var dateAdded = demoOle(lastYear, 1 + d * 2, 10, 720);
        for (var i = 0; i < 8; i++) {
            addSong({
                title: songTitle(), artist: name, album: debut, genre: DEMO_GENRES[d], length: 180000 + i * 9000,
                year: lastYear, dateAdded: dateAdded, trackType: DEMO_TRACK_TYPE.music, lead: lead
            });
        }
    });

    return { songs: songs, albums: albums, artists: artists };
}

// Plays of one year, up to and including the OLE day `lastDay`. Seeded by the year and size, so a year always
// gets the same plays. Each year has its own favourites; the top six peak in different months (the race re-sorts).
function demoBuildYearPlays(library, year, lastDay, options) {
    var opts = options || {};
    var rnd = demoRandom(demoHash('plays:' + year + ':' + (opts.size || 'full')));
    var played = [];
    var musicTypes = [DEMO_TRACK_TYPE.music, DEMO_TRACK_TYPE.classical, DEMO_TRACK_TYPE.musicVideo];
    var firstDay = Math.round(demoOle(year, 0, 1));
    var endDay = Math.min(lastDay, Math.round(demoOle(year + 1, 0, 1)) - 1);
    // The debut artists get their own plays below, so the other artists' plays stay as they were.
    var byArtist = {};
    var debutSongs = [];
    library.songs.forEach(function (s) {
        if (musicTypes.indexOf(s.TrackType) < 0)
            return;
        if (library.artists[s.lead].debut)
            debutSongs.push(s);
        else
            (byArtist[s.lead] = byArtist[s.lead] || []).push(s);
    });
    if (opts.recentDays)
        firstDay = Math.max(firstDay, endDay - opts.recentDays + 1);
    // Within an artist, the year's favourite songs come first (only songs already in the library by the year's end).
    var favourites = {};
    var leads = demoShuffle(rnd, Object.keys(byArtist).map(Number)).filter(function (lead) {
        favourites[lead] = demoShuffle(rnd, byArtist[lead].filter(function (s) { return Math.floor(s.DateAdded) <= endDay; }))
            .slice(0, opts.songsPerArtist || 1000);
        return favourites[lead].length > 0;
    });
    if (opts.artistLimit)
        leads = leads.slice(0, opts.artistLimit);
    var peaks = [9, 2, 6, 0, 4, 11];
    var monthWeights = [];
    for (var m = 0; m < 12; m++) {
        monthWeights.push(leads.map(function (lead, rank) {
            var base = 1 / Math.pow(rank + 1.5, 1.15);
            if (rank < peaks.length)
                base *= 0.35 + 1.65 * Math.exp(-Math.pow(m - peaks[rank], 2) / 8);
            return base;
        }));
    }
    var nonMusic = library.songs.filter(function (s) { return musicTypes.indexOf(s.TrackType) < 0; });

    // Two breaks without music (so streaks end), and one day with a song on repeat.
    var breaks = [0, 1].map(function () {
        var start = firstDay + Math.floor(rnd() * 330);
        return { from: start, to: start + 4 + Math.floor(rnd() * 7) };
    });
    var repeatDay = firstDay + 20 + Math.floor(rnd() * 300);
    var listenChance = opts.listenChance || 0.82;

    for (var day = firstDay; day <= endDay; day++) {
        var inBreak = breaks.some(function (b) { return day >= b.from && day <= b.to; });
        var month = demoOleDay(day).month;
        if (!inBreak && rnd() < listenChance) {
            var count = (opts.maxPerDay ? 1 + Math.floor(rnd() * opts.maxPerDay) : 2 + Math.floor(rnd() * 13));
            for (var k = 0; k < count; k++) {
                var lead = leads[demoWeightedIndex(rnd, monthWeights[month])];
                var songs = favourites[lead].filter(function (s) { return Math.floor(s.DateAdded) <= day; });
                if (!songs.length)
                    continue;
                var song = songs[demoWeightedIndex(rnd, songs.map(function (s, i) { return 1 / (i + 1); }))];
                played.push({ IDSong: song.ID, PlayDate: day + (420 + Math.floor(rnd() * 1019)) / 1440 });
            }
        }
        if (day === repeatDay && !opts.artistLimit) {
            var favourite = favourites[leads[0]][0];
            for (var r = 0; r < 9; r++)
                played.push({ IDSong: favourite.ID, PlayDate: day + (600 + r * 4) / 1440 });
        }
        // Podcasts nearly every other day, an audiobook now and then, a video rarely.
        nonMusic.forEach(function (s) {
            var chance = s.TrackType === DEMO_TRACK_TYPE.podcast ? 0.02 : (s.TrackType === DEMO_TRACK_TYPE.audiobook ? 0.01 : 0.004);
            if (rnd() < chance)
                played.push({ IDSong: s.ID, PlayDate: day + (480 + Math.floor(rnd() * 600)) / 1440 });
        });
    }
    // The debut artists, from the day their album arrives: a few plays now and then, from a generator of their own.
    var debutRnd = demoRandom(demoHash('debuts:' + year));
    for (var dd = firstDay; dd <= endDay && !opts.artistLimit; dd++) {
        var arrived = debutSongs.filter(function (s) { return Math.floor(s.DateAdded) <= dd; });
        if (arrived.length && debutRnd() < 0.3)
            played.push({ IDSong: demoPick(debutRnd, arrived).ID, PlayDate: dd + (480 + Math.floor(debutRnd() * 900)) / 1440 });
    }
    return played;
}

// The fake database for a data size and a "today" (a Date; only its local calendar day is used).
//   empty: no plays at all. small: a few weeks of three songs in the current year. full: five years with a gap
//   (the year three years back has no plays, so the "No plays recorded" message can be seen).
function demoBuildDatabase(options) {
    var opts = options || {};
    var size = DEMO_SIZES.indexOf(opts.size) >= 0 ? opts.size : 'full';
    // Not `instanceof Date`: that is false for a Date from another realm (the tests load this file in a vm).
    var today = opts.today ? new Date(opts.today) : new Date();
    var currentYear = today.getFullYear();
    var lastDay = Math.round(demoOle(currentYear, today.getMonth(), today.getDate()));
    var library = demoBuildLibrary(currentYear - 4, currentYear);
    var played = [];
    if (size === 'small') {
        played = demoBuildYearPlays(library, currentYear, lastDay,
            { size: size, artistLimit: 3, songsPerArtist: 1, recentDays: 45, maxPerDay: 3, listenChance: 0.7 });
    } else if (size === 'full') {
        [currentYear - 4, currentYear - 2, currentYear - 1, currentYear].forEach(function (year) {
            played = played.concat(demoBuildYearPlays(library, year, lastDay, { size: size }));
        });
    }
    played.sort(function (a, b) { return a.PlayDate - b.PlayDate; });
    var songsById = {};
    library.songs.forEach(function (s) { songsById[s.ID] = s; });
    return {
        size: size,
        songs: library.songs,
        songsById: songsById,
        albums: library.albums,
        artists: library.artists,
        played: played,
        log: [],
        rangeQueries: 0,
        yearQueries: 0
    };
}

// A QueryResults-like cursor over plain row objects (eof / next / fieldByName), as app.db.getQueryResultAsync gives.
function demoQueryResults(rows) {
    var index = 0;
    return {
        get eof() { return index >= rows.length; },
        next: function () { index++; },
        fieldByName: function (name) {
            var row = rows[index];
            return (row && row[name] !== undefined) ? row[name] : null;
        }
    };
}

// Answers the helpers' SELECTs over the fake database; throws for anything else.
function demoRunQuery(db, sql) {
    var text = String(sql);
    db.log.push(text);
    if (!/^\s*SELECT\b/i.test(text))
        throw new Error('Demo database: only SELECT queries are answered: ' + text);

    if (/MIN\(\s*PlayDate\s*\)/i.test(text) && /MAX\(\s*PlayDate\s*\)/i.test(text)) {
        db.rangeQueries++;
        var first = null;
        var last = null;
        db.played.forEach(function (p) {
            if (first === null || p.PlayDate < first) first = p.PlayDate;
            if (last === null || p.PlayDate > last) last = p.PlayDate;
        });
        return demoQueryResults([{ FirstPlay: first, LastPlay: last }]); // like SQL: one row, NULLs when empty
    }

    // A year: the songs played (FROM Songs ... IN (SELECT ... FROM Played ...)) or the plays (FROM Played JOIN Songs).
    var songsQuery = /FROM\s+Songs\s+WHERE/i.test(text);
    if (songsQuery || /FROM\s+Played\s+JOIN\s+Songs/i.test(text)) {
        if (!songsQuery)
            db.yearQueries++;
        var low = /Played\.PlayDate\s*>=\s*(-?[\d.]+)/i.exec(text);
        var high = /Played\.PlayDate\s*<\s*(-?[\d.]+)/i.exec(text);
        var types = /TrackType\s+IN\s*\(([^)]*)\)/i.exec(text);
        var from = low ? Number(low[1]) : -Infinity;
        var to = high ? Number(high[1]) : Infinity;
        var allowed = types ? types[1].split(',').map(function (t) { return Number(t.trim()); }) : null;
        var rows = [];
        var seen = {};
        db.played.forEach(function (p) {
            if (p.PlayDate < from || p.PlayDate >= to)
                return;
            var s = db.songsById[p.IDSong];
            if (!s || (allowed && allowed.indexOf(s.TrackType) < 0))
                return;
            if (!songsQuery)
                rows.push({ IDSong: s.ID, PlayDate: p.PlayDate });
            else if (!seen[s.ID]) {
                seen[s.ID] = true;
                rows.push(s); // the song row: ID, SongTitle, Artist, ...
            }
        });
        return demoQueryResults(rows);
    }

    throw new Error('Demo database: query not supported: ' + text);
}
