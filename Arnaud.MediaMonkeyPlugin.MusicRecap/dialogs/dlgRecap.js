// Music Recap: year-in-review dialog.
// Read-only: it only displays the stats object produced by the helpers (see helpers/recapCache.js).
//
// Everything above init() is a pure function (no DOM access, no `app` calls) so it can be unit-tested
// in Jest and rendered in a browser. Only init() touches the dialog: DOM wiring, timers and pictures.

// Load the helpers the way MediaMonkey loads addon scripts: requirejs() resolves paths against the
// virtual app root, where the addon's helpers/ folder is mirrored. The scripts are evaluated in the
// global scope, so their top-level functions become callable from here.
// Order matters: recapStats.js, recapData.js, recapCache.js, recapImages.js.
if (typeof requirejs === 'function') {
    requirejs('helpers/recapStats');
    requirejs('helpers/recapData');
    requirejs('helpers/recapCache');
    requirejs('helpers/recapImages');
}

var RECAP_MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
var RECAP_MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var RECAP_WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Story slides: order, timing and colours.
var RECAP_SLIDE_COUNT = 7;
var RECAP_SLIDE_TITLES = ['Artist race', 'Your top artist', 'Minutes listened', 'Top-song quiz', 'Your top songs', 'Your newcomers', 'Your Music Recap poster'];
var RECAP_SLIDE_RACE = 0;
var RECAP_SLIDE_QUIZ = 3;
var RECAP_SLIDE_NEWCOMERS = 5;
var RECAP_AUTO_ADVANCE_MS = 8000;  // time on one slide while playing
var RECAP_RACE_STEP_MS = 700;      // one month of the artist race
var RECAP_RACE_START_DELAY_MS = 1000; // January stays still this long before the race starts
var RECAP_RACE_HOLD_MS = 3000;     // time on the race's final month before moving on
var RECAP_QUIZ_POOL = 10;          // the quiz picks its wrong answers from the top 10
var RECAP_PICTURE_SIZE = 500;      // the size MediaMonkey's artist and album headers use: their cached files are reused

// One theme per slide. fg and muted reach at least 4.5:1 against bg, accent at least 3:1 (see dlgRecap.test.js).
var RECAP_SLIDE_THEMES = [
    { bg: '#121212', fg: '#FFFFFF', muted: '#B3B3B3', accent: '#1ED760' }, // artist race: black and green
    { bg: '#5B0E2D', fg: '#FFFFFF', muted: '#FBCFE8', accent: '#FF8FAB' }, // top artist: wine and pink
    { bg: '#0B3D3A', fg: '#FFFFFF', muted: '#A7F3D0', accent: '#2DD4BF' }, // minutes: deep teal
    { bg: '#7C2D12', fg: '#FFFFFF', muted: '#FED7AA', accent: '#FDBA74' }, // quiz: rust and apricot
    { bg: '#0C2D6B', fg: '#FFFFFF', muted: '#BFDBFE', accent: '#60A5FA' }, // top songs: royal blue
    { bg: '#14532D', fg: '#FFFFFF', muted: '#BBF7D0', accent: '#86EFAC' }, // newcomers: forest and mint
    { bg: '#2E1065', fg: '#FFFFFF', muted: '#DDD6FE', accent: '#F0ABFC' }  // poster: violet and orchid
];

// ---------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------

// The dialog's clock. Everything that needs "now" calls this, so the demo page can pin a date.
function recapNow() {
    return new Date();
}

// MediaMonkey's translation function `_` when available, the text itself otherwise.
function recapT(text) {
    return (typeof _ === 'function') ? _(text) : text;
}

// Replaces each '%s' in order with the next argument.
function recapFormat(template, args) {
    var i = 0;
    var list = args || [];
    return String(template).replace(/%s/g, function () {
        var value = list[i++];
        return (value === undefined || value === null) ? '' : String(value);
    });
}

function recapEscapeHtml(value) {
    if (value === undefined || value === null)
        return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function recapFormatNumber(value) {
    var n = Number(value);
    if (!Number.isFinite(n))
        n = 0;
    return n.toLocaleString();
}

function recapPlural(count, one, many) {
    return (Number(count) === 1) ? recapT(one) : recapFormat(recapT(many), [recapFormatNumber(count)]);
}

function recapPlaysText(count) {
    return recapPlural(count, '1 play', '%s plays');
}

// month: 1..12
function recapMonthName(month) {
    var name = RECAP_MONTH_NAMES[Number(month) - 1];
    return name ? recapT(name) : '';
}

// weekday: 0 = Sunday .. 6 = Saturday
function recapWeekdayName(weekday) {
    var name = RECAP_WEEKDAY_NAMES[Number(weekday)];
    return name ? recapT(name) : '';
}

// 'YYYY-MM-DD' (a wall-clock day) to a short local date text; anything else is returned as text.
function recapFormatDayKey(dayKey) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey || ''));
    if (!m)
        return String(dayKey || '');
    var date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return date.toLocaleDateString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
}

// ISO timestamp to local date + time text.
function recapFormatTimestamp(iso) {
    var date = new Date(iso);
    return isNaN(date.getTime()) ? String(iso || '') : date.toLocaleString();
}

function recapOrUnknown(text) {
    var s = (text === undefined || text === null) ? '' : String(text).trim();
    return s || recapT('Unknown');
}

// Deterministic, locale-independent name order (case-insensitive first, then exact).
function recapCompareNames(a, b) {
    var sa = String(a === undefined || a === null ? '' : a);
    var sb = String(b === undefined || b === null ? '' : b);
    var la = sa.toLowerCase();
    var lb = sb.toLowerCase();
    if (la !== lb) return la < lb ? -1 : 1;
    if (sa !== sb) return sa < sb ? -1 : 1;
    return 0;
}

// Years offered in the picker, newest first, and the one to select (the current year).
// The current year is always listed once there is any play history: before December it shows the teaser.
// range: { firstYear, lastYear } or null. Years are clamped to 1900..2999 (the range the query accepts).
// The list ends at the current year: a play dated later (a wrong PC clock) would only add empty future years.
function recapYearOptions(range, currentYear) {
    var none = { years: [], selected: null };
    if (!range)
        return none;
    var first = Math.max(1900, Math.floor(Number(range.firstYear)));
    var last = Math.min(2999, currentYear);
    if (!Number.isFinite(first) || !Number.isFinite(last) || first > last)
        return none;
    var years = [];
    for (var y = last; y >= first; y--)
        years.push(y);
    return { years: years, selected: (years.indexOf(currentYear) >= 0) ? currentYear : years[0] };
}

// True when the stats came from the cache instead of a fresh calculation.
// recapGetYearStats sets meta.fromCache; that is what is used. Fallback for objects without it: a fresh calculation stamps computedAt
// with the `now` passed in the request, so any other computedAt means the object came from the cache.
function recapIsFromCache(stats, requestNow) {
    var meta = (stats && stats.meta) || {};
    if (typeof meta.fromCache === 'boolean')
        return meta.fromCache;
    if (!(requestNow instanceof Date) || !stats)
        return false;
    return stats.computedAt !== requestNow.toISOString();
}

// True when the stats object has plays to show (the slides and cards need that).
function recapHasPlays(stats) {
    return !!(stats && stats.totals && Number(stats.totals.plays));
}

function recapRenderMessageHtml(text) {
    return '<div class="recapMessage">' + recapEscapeHtml(text) + '</div>';
}

var RECAP_TEASERS = [
    'Your %s Music Recap is still in the making. The monkeys are busy counting every beat.',
    'Still mixing your %s Music Recap... Keep the music playing!',
    'Your %s Music Recap is warming up backstage. No peeking!',
    'Shh... your %s Music Recap is still being pressed on vinyl.'
];

// The countdown line of the teaser, as plain text.
function recapCountdownText(daysToGo) {
    return (Number(daysToGo) === 1) ? recapT('It opens tomorrow, December 1st.')
        : recapFormat(recapT('It opens on December 1st: %s days to go.'), [recapFormatNumber(daysToGo)]);
}

// Shown instead of the stats before December 1st of the current year. Picks a teaser by the day count.
function recapRenderTeaserHtml(year, daysToGo) {
    var teaser = RECAP_TEASERS[Math.abs(Number(daysToGo) || 0) % RECAP_TEASERS.length];
    return '<div class="recapMessage">' + recapEscapeHtml(recapFormat(recapT(teaser), [year])) +
        '<br><span class="recapDetail">' + recapEscapeHtml(recapCountdownText(daysToGo)) + '</span></div>';
}

function recapLoadingText(year) {
    return recapFormat(recapT('Calculating your %s in music...'), [year]);
}

function recapRenderLoadingHtml(year) {
    return recapRenderMessageHtml(recapLoadingText(year));
}

function recapRenderErrorHtml(err) {
    var detail = (err && err.message) ? err.message : String(err);
    return '<div class="recapError"><b>' + recapEscapeHtml(recapT('Could not calculate the statistics.')) + '</b><br>' +
        recapEscapeHtml(detail) + '</div>';
}

// ---------------------------------------------------------------------------------------------
// Cards (below the slides)
// ---------------------------------------------------------------------------------------------

function recapRenderCard(title, bodyHtml, extraClass) {
    return '<div class="recapCard' + (extraClass ? ' ' + extraClass : '') + '">' +
        '<h3 class="recapCardTitle">' + recapEscapeHtml(title) + '</h3>' + bodyHtml + '</div>';
}

// items: [{ name, detail }] as plain text.
function recapRenderTopList(title, items) {
    var body;
    if (!items || !items.length) {
        body = '<div class="recapNone">' + recapEscapeHtml(recapT('Nothing to show')) + '</div>';
    } else {
        body = '<ol class="recapList">' + items.map(function (item) {
            return '<li>' + recapEscapeHtml(item.name) +
                '<span class="recapDetail">' + recapEscapeHtml(item.detail) + '</span></li>';
        }).join('') + '</ol>';
    }
    return recapRenderCard(title, body);
}

function recapRenderTotalsHtml(totals) {
    var minutes = Number(totals.minutes) || 0;
    var stats = [
        [recapFormatNumber(totals.plays), recapT('Plays')],
        [recapFormatNumber(minutes), recapFormat(recapT('Minutes (about %s hours)'), [recapFormatNumber(Math.round(minutes / 60))])],
        [recapFormatNumber(totals.tracks), recapT('Tracks')],
        [recapFormatNumber(totals.artists), recapT('Artists')],
        [recapFormatNumber(totals.albums), recapT('Albums')]
    ];
    var body = stats.map(function (s) {
        return '<div class="recapStat"><div class="recapStatValue">' + recapEscapeHtml(s[0]) + '</div>' +
            '<div class="recapStatLabel">' + recapEscapeHtml(s[1]) + '</div></div>';
    }).join('');
    return '<div class="recapCard recapTotals">' + body + '</div>';
}

// monthly: 12 numbers, index 0 = January. Bar heights are relative to the busiest month.
// The bars are hidden from assistive technology; a visually hidden list gives the same numbers as text.
function recapRenderMonthlyHtml(monthly) {
    var values = [];
    for (var i = 0; i < 12; i++)
        values.push(Number(monthly && monthly[i]) || 0);
    var max = Math.max.apply(null, values);
    var tips = values.map(function (value, index) {
        return recapMonthName(index + 1) + ': ' + recapPlaysText(value);
    });
    var bars = '<div class="recapMonths" aria-hidden="true">' + values.map(function (value, index) {
        var pct = (max > 0) ? Math.round(value / max * 100) : 0;
        var tip = recapEscapeHtml(tips[index]);
        // MediaMonkey's own tooltip only: a native title as well would show a second tooltip on top of it.
        return '<div class="recapMonth" data-tip="' + tip + '">' +
            '<div class="recapBarTrack"><div class="recapBar textHighlight" style="height: ' + pct + '%"></div></div>' +
            '<div class="recapMonthLabel">' + recapEscapeHtml(recapT(RECAP_MONTH_SHORT_NAMES[index])) + '</div></div>';
    }).join('') + '</div>';
    var list = '<ul class="recapSrOnly">' + tips.map(function (tip) {
        return '<li>' + recapEscapeHtml(tip) + '</li>';
    }).join('') + '</ul>';
    return recapRenderCard(recapT('Plays per month'), bars + list);
}

function recapStreakText(streak) {
    return recapPlural(streak.days, '1 day', '%s days in a row') + ' (' + recapFormatDayKey(streak.from) +
        (streak.from !== streak.to ? ' – ' + recapFormatDayKey(streak.to) : '') + ')';
}

function recapRenderHighlightsHtml(stats) {
    var none = recapT('None');
    var rows = [];

    var month = stats.busiestMonth;
    rows.push([recapT('Busiest month'), month ? recapMonthName(month.month) + ' · ' + recapPlaysText(month.plays) : none]);

    var weekday = stats.busiestWeekday;
    rows.push([recapT('Busiest weekday'), weekday ? recapWeekdayName(weekday.weekday) + ' · ' + recapPlaysText(weekday.plays) : none]);

    var streak = stats.longestStreak;
    rows.push([recapT('Longest streak'), streak ? recapStreakText(streak) : none]);

    // onRepeat is set whenever there is a play; one play of a song on a day is not "on repeat", so hide it then.
    // Shown only with the top lists (same reveal button): it is often the quiz answer.
    var repeat = stats.onRepeat;
    if (repeat && Number(repeat.plays) >= 2) {
        rows.push([recapT('On repeat'),
            recapOrUnknown(repeat.title) + ' — ' + recapOrUnknown(repeat.artist) + ' · ' +
            recapFormat(recapT('%s on %s'), [recapPlaysText(repeat.plays), recapFormatDayKey(repeat.date)]), 'recapOnRepeat']);
    }

    var fresh = stats.newThisYear || { tracks: 0, plays: 0 };
    rows.push([recapT('New this year'),
        recapPlural(fresh.tracks, '1 track added', '%s tracks added') + ' · ' + recapPlaysText(fresh.plays)]);

    if (stats.newcomers)
        rows.push([recapT('Newcomers'), recapNewcomerCountsText(stats.newcomers)]);

    var body = rows.map(function (r) {
        return '<div class="recapRow"' + (r[2] ? ' id="' + r[2] + '" hidden' : '') + '><div class="recapRowLabel">' + recapEscapeHtml(r[0]) + '</div>' +
            '<div class="recapRowValue">' + recapEscapeHtml(r[1]) + '</div></div>';
    }).join('');
    return recapRenderCard(recapT('Highlights'), body);
}

// "23 new artists · 41 new albums"
function recapNewcomerCountsText(newcomers) {
    return recapPlural(newcomers.artists, '1 new artist', '%s new artists') + ' · ' +
        recapPlural(newcomers.albums, '1 new album', '%s new albums');
}

// "added in 2026" when the songs played were added in the recap's year, "in your library since 2019" when earlier, '' when unknown.
// The year is named: "this year" would read as the current year in an older recap.
function recapAddedText(addedYear, year) {
    if (!addedYear)
        return '';
    return Number(addedYear) >= Number(year) ? recapFormat(recapT('added in %s'), [year])
        : recapFormat(recapT('in your library since %s'), [addedYear]);
}

// "8 plays · added in 2026"
function recapNewcomerDetailText(entry, year) {
    var added = recapAddedText(entry.addedYear, year);
    return recapPlaysText(entry.plays) + (added ? ' · ' + added : '');
}

function recapPageTitleText(stats) {
    return recapFormat(recapT('Your %s in music'), [stats.year]);
}

// The cards without the page title.
function recapRenderCardsHtml(stats) {
    var artists = (stats.topArtists || []).map(function (a) {
        return { name: recapOrUnknown(a.name), detail: recapPlaysText(a.plays) + ' · ' + recapFormat(recapT('%s min'), [recapFormatNumber(a.minutes)]) };
    });
    var tracks = (stats.topTracks || []).map(function (t) {
        return { name: recapOrUnknown(t.title), detail: recapOrUnknown(t.artist) + ' · ' + recapPlaysText(t.plays) };
    });
    var albums = (stats.topAlbums || []).map(function (a) {
        return { name: recapOrUnknown(a.album), detail: recapOrUnknown(a.artist) + ' · ' + recapPlaysText(a.plays) };
    });
    var genres = (stats.topGenres || []).map(function (g) {
        return { name: recapOrUnknown(g.name), detail: recapPlaysText(g.plays) };
    });
    var newcomers = stats.newcomers;
    var newcomerLists = !newcomers ? '' :
        recapRenderTopList(recapT('New artists'), (newcomers.topArtists || []).map(function (a) {
            return { name: recapOrUnknown(a.name), detail: recapNewcomerDetailText(a, stats.year) };
        })) +
        recapRenderTopList(recapT('New albums'), (newcomers.topAlbums || []).map(function (a) {
            return { name: recapOrUnknown(a.album), detail: recapOrUnknown(a.artist) + ' · ' + recapNewcomerDetailText(a, stats.year) };
        }));

    // The top lists stay hidden until asked for: they would spoil the artist race and the song quiz.
    return recapRenderTotalsHtml(stats.totals) +
        '<button type="button" class="recapRevealButton" data-recap-action="toplists" aria-expanded="false" aria-controls="recapTopLists' +
        (stats.onRepeat && Number(stats.onRepeat.plays) >= 2 ? ' recapOnRepeat' : '') + '">' +
        recapEscapeHtml(recapT('Show your top lists')) + '</button>' +
        '<div class="recapGrid" id="recapTopLists" hidden>' +
        recapRenderTopList(recapT('Top artists'), artists) +
        recapRenderTopList(recapT('Top tracks'), tracks) +
        recapRenderTopList(recapT('Top albums'), albums) +
        recapRenderTopList(recapT('Top genres'), genres) +
        newcomerLists +
        '</div>' +
        recapRenderMonthlyHtml(stats.monthly) +
        recapRenderHighlightsHtml(stats);
}

// The message shown instead of slides and cards when there is nothing to show, or '' when there is.
function recapRenderNoStatsHtml(stats) {
    if (!stats || !stats.totals)
        return recapRenderMessageHtml(recapT('No statistics available.'));
    if (!Number(stats.totals.plays))
        return recapRenderMessageHtml(recapFormat(recapT('No plays recorded in %s'), [stats.year]));
    return '';
}

// The cards for one stats object (see the stats shape in helpers/recapStats.js), with the page title.
// Every text from the library is escaped. Returns the empty-year message when there are no plays.
function recapRenderStatsHtml(stats) {
    return recapRenderNoStatsHtml(stats) ||
        ('<h2 class="recapTitle">' + recapEscapeHtml(recapPageTitleText(stats)) + '</h2>' + recapRenderCardsHtml(stats));
}

// ---------------------------------------------------------------------------------------------
// Story slides (pure)
// view (optional) carries the dialog's live state:
//   { raceMonth: 0..11, quiz: { options, answer }, images: { key: url }, playing: bool }
// ---------------------------------------------------------------------------------------------

function recapWrapIndex(index) {
    var n = Math.floor(Number(index)) || 0;
    return ((n % RECAP_SLIDE_COUNT) + RECAP_SLIDE_COUNT) % RECAP_SLIDE_COUNT;
}

// The slides on screen: the current one (wide) and the next two (narrow), wrapping around.
function recapVisibleSlides(currentIndex) {
    var c = recapWrapIndex(currentIndex);
    return [c, recapWrapIndex(c + 1), recapWrapIndex(c + 2)];
}

function recapSlideTitle(index) {
    return recapT(RECAP_SLIDE_TITLES[recapWrapIndex(index)]);
}

// "3 of 7: Minutes listened"
function recapSlideLabel(index) {
    var i = recapWrapIndex(index);
    return recapFormat(recapT('%s of %s: %s'), [i + 1, RECAP_SLIDE_COUNT, recapSlideTitle(i)]);
}

function recapSlideTheme(index) {
    return RECAP_SLIDE_THEMES[recapWrapIndex(index)];
}

// The first letter or digit of a name, upper-cased; a note sign when there is none.
function recapInitial(name) {
    var m = /[\p{L}\p{N}]/u.exec(String(name === undefined || name === null ? '' : name));
    return m ? m[0].toUpperCase() : '♪';
}

function recapPictureKey(kind, ref) {
    return kind + ':' + String(ref).toLowerCase();
}

// The picture block of a wide slide: the initial letter, covered by the image once it is known.
// kind 'artist' (ref = artist name) or 'track' (ref = idSong). Decorative: the name is in the text beside it.
function recapRenderPictureHtml(kind, ref, name, images) {
    var hasRef = (ref !== undefined && ref !== null && String(ref) !== '' && String(ref) !== '0');
    var attrs = '';
    var img = '';
    if (hasRef) {
        var key = recapPictureKey(kind, ref);
        attrs = ' data-pic-kind="' + recapEscapeHtml(kind) + '" data-pic-ref="' + recapEscapeHtml(ref) +
            '" data-pic-key="' + recapEscapeHtml(key) + '"';
        var url = images && images[key];
        if (url)
            img = '<img alt="" src="' + recapEscapeHtml(url) + '">';
    }
    return '<div class="recapPic" aria-hidden="true"' + attrs + '>' +
        '<span class="recapPicInitial">' + recapEscapeHtml(recapInitial(name)) + '</span>' + img + '</div>';
}

// A decorative symbol in the picture spot, for slides without a picture.
function recapRenderGlyphHtml(glyph) {
    return '<div class="recapPic recapPicGlyph" aria-hidden="true"><span class="recapPicInitial">' +
        recapEscapeHtml(glyph) + '</span></div>';
}

// The most-played artist first played this year, or undefined.
function recapTopNewcomer(stats) {
    return ((stats && stats.newcomers && stats.newcomers.topArtists) || [])[0];
}

// The pictures worth fetching for one stats object: every racing artist, the top artist, the #1 track, the top newcomer.
function recapPictureRequests(stats) {
    var list = [];
    var seen = {};
    function add(kind, ref) {
        if (ref === undefined || ref === null || String(ref) === '' || String(ref) === '0')
            return;
        var key = recapPictureKey(kind, ref);
        if (seen[key])
            return;
        seen[key] = true;
        list.push({ kind: kind, ref: ref, key: key });
    }
    if (!stats)
        return list;
    var race = (stats.race && Array.isArray(stats.race.artists)) ? stats.race.artists : [];
    race.forEach(function (a) { add('artist', a && a.name); });
    var top = (stats.topArtists || [])[0];
    if (top)
        add('artist', top.name);
    var track = (stats.topTracks || [])[0];
    if (track)
        add('track', track.idSong);
    var newcomer = recapTopNewcomer(stats);
    if (newcomer)
        add('artist', newcomer.name);
    return list;
}

// Race entries for one month, best first (ties by name): [{ index, name, plays }], index = position in stats.race.artists.
function recapRaceEntries(stats, monthIndex) {
    var artists = (stats && stats.race && Array.isArray(stats.race.artists)) ? stats.race.artists : [];
    var m = Math.min(11, Math.max(0, Math.floor(Number(monthIndex)) || 0));
    return artists.map(function (a, i) {
        var monthly = (a && a.monthly) || [];
        return { index: i, name: String((a && a.name) || ''), plays: Number(monthly[m]) || 0 };
    }).sort(function (a, b) {
        if (b.plays !== a.plays) return b.plays - a.plays;
        return recapCompareNames(a.name, b.name) || (a.index - b.index);
    });
}

// The artist race at the end of one month (0 = January): [{ name, plays }] sorted by plays desc, ties by name.
function recapRaceFrame(stats, monthIndex) {
    return recapRaceEntries(stats, monthIndex).map(function (e) {
        return { name: e.name, plays: e.plays };
    });
}

// Position and bar length of each racing artist, in stats.race.artists order: [{ index, name, plays, rank, pct }].
function recapRaceLayout(stats, monthIndex) {
    var entries = recapRaceEntries(stats, monthIndex);
    var max = entries.length ? entries[0].plays : 0;
    var layout = [];
    entries.forEach(function (e, rank) {
        layout[e.index] = { index: e.index, name: e.name, plays: e.plays, rank: rank, pct: (max > 0) ? Math.round(e.plays / max * 100) : 0 };
    });
    return layout;
}

// The artist leading the race in that month; the year's top artist while nobody has played yet.
function recapRaceLeader(stats, monthIndex) {
    var frame = recapRaceFrame(stats, monthIndex);
    if (frame.length && frame[0].plays > 0)
        return frame[0].name;
    var top = stats && (stats.topArtists || [])[0];
    return top ? top.name : (frame.length ? frame[0].name : '');
}

// The race standings as text (a visually hidden list for screen readers).
function recapRenderRaceListHtml(stats, monthIndex) {
    return recapRaceFrame(stats, monthIndex).map(function (e) {
        return '<li>' + recapEscapeHtml(recapOrUnknown(e.name) + ': ' + recapPlaysText(e.plays)) + '</li>';
    }).join('');
}

// Four quiz answers: the #1 track plus up to three others picked from ranks 2..10, in a shuffled order.
// random: a function returning 0..1 (Math.random by default), injectable for tests.
// Returns [] when there are fewer than two tracks. Each option: { idSong, title, artist, plays, correct }.
function recapQuizOptions(stats, random) {
    var rnd = (typeof random === 'function') ? random : Math.random;
    function pick(n) {
        var r = Number(rnd());
        if (!(r >= 0))
            r = 0;
        return Math.min(n - 1, Math.max(0, Math.floor(r * n)));
    }
    var source = (stats && Array.isArray(stats.quizTracks) && stats.quizTracks.length) ? stats.quizTracks
        : ((stats && stats.topTracks) || []);
    var pool = source.slice(0, RECAP_QUIZ_POOL);
    if (pool.length < 2)
        return [];
    var others = pool.slice(1);
    var chosen = [];
    while (chosen.length < 3 && others.length)
        chosen.push(others.splice(pick(others.length), 1)[0]);
    var options = [pool[0]].concat(chosen).map(function (t, i) {
        return { idSong: t.idSong, title: t.title, artist: t.artist, plays: Number(t.plays) || 0, correct: i === 0 };
    });
    for (var i = options.length - 1; i > 0; i--) {
        var j = pick(i + 1);
        var swap = options[i];
        options[i] = options[j];
        options[j] = swap;
    }
    return options;
}

function recapQuizOptionText(option) {
    return recapOrUnknown(option.title) + ' — ' + recapOrUnknown(option.artist);
}

// The sentence shown (and announced) once the quiz is answered.
function recapQuizResultText(options, answer) {
    var right = null;
    options.forEach(function (o) { if (o.correct) right = o; });
    if (!right || answer < 0 || answer >= options.length)
        return '';
    var fact = recapFormat(recapT('%s by %s, with %s.'), [recapOrUnknown(right.title), recapOrUnknown(right.artist), recapPlaysText(right.plays)]);
    return (options[answer].correct ? recapT('Right! Your #1 song was') : recapT('Not quite. Your #1 song was')) + ' ' + fact;
}

// "about 19 days of music" / "about 5 hours of music".
function recapMinutesInWordsText(minutes) {
    var m = Number(minutes) || 0;
    var days = Math.round(m / 1440);
    if (days >= 1)
        return recapPlural(days, 'about 1 day of music', 'about %s days of music');
    var hours = Math.round(m / 60);
    if (hours >= 1)
        return recapPlural(hours, 'about 1 hour of music', 'about %s hours of music');
    return recapT('less than an hour of music');
}

function recapSlideHeading(index) {
    return '<h3 class="recapSlideTitle">' + recapEscapeHtml(recapSlideTitle(index)) + '</h3>';
}

function recapRenderWideLayout(pictureHtml, bodyHtml) {
    return pictureHtml + '<div class="recapSlideBody">' + bodyHtml + '</div>';
}

function recapRenderRaceSlideHtml(stats, view) {
    var month = (view.raceMonth === undefined) ? 11 : Math.min(11, Math.max(0, Math.floor(Number(view.raceMonth)) || 0));
    var layout = recapRaceLayout(stats, month);
    var leader = recapRaceLeader(stats, month);
    var picture = '<div class="recapPicSlot" data-race-part="pic" data-race-leader="' + recapEscapeHtml(String(leader).toLowerCase()) + '">' +
        recapRenderPictureHtml('artist', leader, leader, view.images) + '</div>';
    var body = recapSlideHeading(RECAP_SLIDE_RACE);
    if (!layout.length) {
        body += '<p class="recapSlideMuted">' + recapEscapeHtml(recapT('No artist race this year.')) + '</p>';
        return recapRenderWideLayout(picture, body);
    }
    body += '<div class="recapRaceMonth" data-race-part="month">' + recapEscapeHtml(recapMonthName(month + 1)) + '</div>' +
        '<div class="recapRaceRows" aria-hidden="true" data-race-part="rows" style="height: ' + (layout.length * 1.6) + 'em">' +
        layout.map(function (e) {
            return '<div class="recapRaceRow" data-race-index="' + e.index + '" style="transform: translateY(' + (e.rank * 100) + '%)">' +
                '<span class="recapRaceName">' + recapEscapeHtml(recapOrUnknown(e.name)) + '</span>' +
                '<span class="recapRaceBarTrack"><span class="recapRaceBar" style="width: ' + e.pct + '%"></span></span>' +
                '<span class="recapRacePlays">' + recapEscapeHtml(recapFormatNumber(e.plays)) + '</span></div>';
        }).join('') + '</div>' +
        '<ol class="recapSrOnly" data-race-part="list">' + recapRenderRaceListHtml(stats, month) + '</ol>' +
        '<div class="recapRaceFoot">' +
        '<div class="recapRaceProgress" aria-hidden="true"><div class="recapRaceProgressFill" data-race-part="progress" style="width: ' +
        Math.round((month + 1) / 12 * 100) + '%"></div></div>' +
        '<button type="button" class="recapSlideButton" data-recap-action="replay" data-recap-focus="replay">' +
        recapEscapeHtml(recapT('Replay')) + '</button></div>';
    return recapRenderWideLayout(picture, body);
}

function recapRenderTopArtistSlideHtml(stats, view) {
    var top = (stats.topArtists || [])[0];
    if (!top)
        return recapRenderWideLayout(recapRenderGlyphHtml('♪'), recapSlideHeading(1) +
            '<p class="recapSlideMuted">' + recapEscapeHtml(recapT('Nothing to show')) + '</p>');
    var body = recapSlideHeading(1) +
        '<p class="recapSlideBig">' + recapEscapeHtml(recapOrUnknown(top.name)) + '</p>' +
        '<p class="recapSlideLine">' + recapEscapeHtml(recapPlaysText(top.plays) + ' · ' +
            recapPlural(top.minutes, '1 minute', '%s minutes')) + '</p>';
    if (Number(top.days) > 0)
        body += '<p class="recapSlideMuted">' + recapEscapeHtml(recapPlural(top.days, 'Played on 1 day', 'Played on %s different days')) + '</p>';
    return recapRenderWideLayout(recapRenderPictureHtml('artist', top.name, top.name, view.images), body);
}

function recapRenderMinutesSlideHtml(stats) {
    var minutes = Number(stats.totals && stats.totals.minutes) || 0;
    var body = recapSlideHeading(2) +
        '<p class="recapSlideHuge">' + recapEscapeHtml(recapFormatNumber(minutes)) + '</p>' +
        '<p class="recapSlideLine">' + recapEscapeHtml(recapT('minutes of music')) + '</p>' +
        '<p class="recapSlideMuted">' + recapEscapeHtml(recapMinutesInWordsText(minutes)) + '</p>';
    return recapRenderWideLayout(recapRenderGlyphHtml('♫'), body);
}

function recapRenderQuizSlideHtml(stats, view) {
    var quiz = view.quiz || { options: recapQuizOptions(stats, function () { return 0; }), answer: -1 };
    var options = quiz.options || [];
    var answer = (typeof quiz.answer === 'number') ? quiz.answer : -1;
    var body = recapSlideHeading(RECAP_SLIDE_QUIZ);
    if (options.length < 2) {
        body += '<p class="recapSlideMuted">' + recapEscapeHtml(recapT('Not enough plays for a quiz')) + '</p>';
        return recapRenderWideLayout(recapRenderGlyphHtml('?'), body);
    }
    var answered = answer >= 0 && answer < options.length;
    body += '<p class="recapSlideLine">' + recapEscapeHtml(recapT('Which song did you play most?')) + '</p>' +
        '<div class="recapQuizOptions">' + options.map(function (o, i) {
            var cls = 'recapQuizOption';
            var mark = '';
            if (answered && o.correct) {
                cls += ' recapQuizRight';
                mark = '✓ ';
            } else if (answered && i === answer) {
                cls += ' recapQuizWrong';
                mark = '✗ ';
            }
            return '<button type="button" class="' + cls + '" data-recap-action="quiz" data-quiz-index="' + i +
                '" data-recap-focus="quiz-' + i + '"' + (answered ? ' aria-disabled="true"' : '') + '>' +
                recapEscapeHtml(mark + recapQuizOptionText(o)) + '</button>';
        }).join('') + '</div>';
    if (answered)
        body += '<p class="recapQuizResult">' + recapEscapeHtml(recapQuizResultText(options, answer)) + '</p>';
    return recapRenderWideLayout(recapRenderGlyphHtml('?'), body);
}

function recapRenderTopSongsSlideHtml(stats, view) {
    var tracks = (stats.topTracks || []).slice(0, 5);
    var first = tracks[0];
    var picture = first ? recapRenderPictureHtml('track', first.idSong, first.title, view.images) : recapRenderGlyphHtml('♪');
    var body = recapSlideHeading(4);
    if (!tracks.length)
        return recapRenderWideLayout(picture, body + '<p class="recapSlideMuted">' + recapEscapeHtml(recapT('Nothing to show')) + '</p>');
    body += '<ol class="recapSlideList">' + tracks.map(function (t, i) {
        return '<li><span class="recapSlideRank">' + (i + 1) + '</span><span class="recapSlideItemText">' +
            '<span class="recapSlideItem">' + recapEscapeHtml(recapOrUnknown(t.title)) + '</span>' +
            '<span class="recapSlideMuted">' + recapEscapeHtml(recapOrUnknown(t.artist) + ' · ' + recapPlaysText(t.plays)) + '</span></span></li>';
    }).join('') + '</ol>';
    return recapRenderWideLayout(picture, body);
}

// The top new artist with a picture and the counts. Without a new artist: a message, the counts and the top new albums
// (a long artist name in the big font leaves no room for the album list; the albums are in the cards too).
function recapRenderNewcomersSlideHtml(stats, view) {
    var newcomers = stats.newcomers;
    var top = recapTopNewcomer(stats);
    var body = recapSlideHeading(RECAP_SLIDE_NEWCOMERS);
    if (!newcomers)
        return recapRenderWideLayout(recapRenderGlyphHtml('★'), body +
            '<p class="recapSlideMuted">' + recapEscapeHtml(recapT('No earlier plays to compare with: every artist is new.')) + '</p>');
    if (top) {
        body += '<p class="recapSlideBig">' + recapEscapeHtml(recapOrUnknown(top.name)) + '</p>' +
            '<p class="recapSlideLine">' + recapEscapeHtml(recapNewcomerDetailText(top, stats.year)) + '</p>';
    } else {
        body += '<p class="recapSlideLine">' + recapEscapeHtml(recapT('No new artists this year: you stayed loyal to your favourites.')) + '</p>';
    }
    body += '<p class="recapSlideMuted">' + recapEscapeHtml(recapNewcomerCountsText(newcomers)) + '</p>';
    var albums = top ? [] : (newcomers.topAlbums || []).slice(0, 3);
    if (albums.length) {
        body += '<ol class="recapSlideList">' + albums.map(function (a, i) {
            return '<li><span class="recapSlideRank">' + (i + 1) + '</span><span class="recapSlideItemText">' +
                '<span class="recapSlideItem">' + recapEscapeHtml(recapOrUnknown(a.album)) + '</span>' +
                '<span class="recapSlideMuted">' + recapEscapeHtml(recapOrUnknown(a.artist) + ' · ' + recapPlaysText(a.plays)) + '</span></span></li>';
        }).join('') + '</ol>';
    }
    var picture = top ? recapRenderPictureHtml('artist', top.name, top.name, view.images) : recapRenderGlyphHtml('★');
    return recapRenderWideLayout(picture, body);
}

function recapRenderPosterList(title, names) {
    var items = names.length ? names.map(function (n) {
        return '<li>' + recapEscapeHtml(recapOrUnknown(n)) + '</li>';
    }).join('') : '<li>' + recapEscapeHtml(recapT('None')) + '</li>';
    return '<div class="recapPosterColumn"><h4 class="recapPosterHeading">' + recapEscapeHtml(title) + '</h4>' +
        '<ol class="recapPosterList">' + items + '</ol></div>';
}

function recapRenderPosterSlideHtml(stats) {
    var artists = (stats.topArtists || []).slice(0, 5).map(function (a) { return a.name; });
    var songs = (stats.topTracks || []).slice(0, 5).map(function (t) { return t.title; });
    var genre = (stats.topGenres || [])[0];
    var streak = stats.longestStreak;
    var facts = [
        [recapT('Minutes'), recapFormatNumber(stats.totals && stats.totals.minutes)],
        [recapT('Top genre'), genre ? recapOrUnknown(genre.name) : recapT('None')],
        [recapT('Longest streak'), streak ? recapPlural(streak.days, '1 day', '%s days') : recapT('None')]
    ];
    var newcomer = recapTopNewcomer(stats);
    if (stats.newcomers)
        facts.push([recapT('Top newcomer'), newcomer ? recapOrUnknown(newcomer.name) : recapT('None')]);
    return '<div class="recapSlideBody recapPoster">' +
        '<h3 class="recapSlideTitle">' + recapEscapeHtml(recapFormat(recapT('Your %s Music Recap'), [stats.year])) + '</h3>' +
        '<div class="recapPosterColumns">' +
        recapRenderPosterList(recapT('Top artists'), artists) +
        recapRenderPosterList(recapT('Top songs'), songs) +
        '</div><dl class="recapPosterFacts">' + facts.map(function (f) {
            return '<div><dt>' + recapEscapeHtml(f[0]) + '</dt><dd>' + recapEscapeHtml(f[1]) + '</dd></div>';
        }).join('') + '</dl></div>';
}

// The key number (and its caption) of a narrow preview. Never reveals the quiz answer.
function recapSlidePreview(stats, index) {
    var dash = '–';
    var totals = stats.totals || {};
    switch (recapWrapIndex(index)) {
        case 0:
            return { key: recapFormatNumber(totals.artists), caption: recapT('artists in the running') };
        case 1: {
            var artist = (stats.topArtists || [])[0];
            return { key: artist ? recapFormatNumber(artist.plays) : dash, caption: recapT('plays for your #1 artist') };
        }
        case 2:
            return { key: recapFormatNumber(totals.minutes), caption: recapT('minutes of music') };
        case 3:
            return { key: '?', caption: recapT('Guess your top song') };
        case 4: {
            var track = (stats.topTracks || [])[0];
            return { key: track ? recapFormatNumber(track.plays) : dash, caption: recapT('plays for your #1 song') };
        }
        case 5:
            return { key: stats.newcomers ? recapFormatNumber(stats.newcomers.artists) : dash, caption: recapT('artists heard for the first time') };
        default:
            return { key: String(stats.year), caption: recapT('Your year on one poster') };
    }
}

// One slide. wide = the current slide (picture + full content), otherwise a narrow preview (label + key number).
function recapRenderSlideHtml(stats, index, wide, view) {
    if (!recapHasPlays(stats))
        return '';
    var i = recapWrapIndex(index);
    var v = view || {};
    var theme = recapSlideTheme(i);
    var open = '<div class="recapSlide ' + (wide ? 'recapSlideWide' : 'recapSlideNarrow') + '" role="group" aria-roledescription="' +
        recapEscapeHtml(recapT('slide')) + '" aria-label="' + recapEscapeHtml(recapSlideLabel(i)) + '" data-slide-index="' + i + '"' +
        (wide ? '' : ' data-recap-action="goto"') +
        ' style="--recap-bg: ' + theme.bg + '; --recap-fg: ' + theme.fg + '; --recap-muted: ' + theme.muted +
        '; --recap-accent: ' + theme.accent + '; background-color: ' + theme.bg + '; color: ' + theme.fg + '">';
    if (!wide) {
        var preview = recapSlidePreview(stats, i);
        return open + '<div class="recapSlideBody">' +
            '<div class="recapSlideLabel">' + recapEscapeHtml(recapSlideTitle(i)) + '</div>' +
            '<div class="recapSlideKey">' + recapEscapeHtml(preview.key) + '</div>' +
            '<div class="recapSlideMuted">' + recapEscapeHtml(preview.caption) + '</div></div></div>';
    }
    var content;
    switch (i) {
        case 0: content = recapRenderRaceSlideHtml(stats, v); break;
        case 1: content = recapRenderTopArtistSlideHtml(stats, v); break;
        case 2: content = recapRenderMinutesSlideHtml(stats); break;
        case 3: content = recapRenderQuizSlideHtml(stats, v); break;
        case 4: content = recapRenderTopSongsSlideHtml(stats, v); break;
        case 5: content = recapRenderNewcomersSlideHtml(stats, v); break;
        default: content = recapRenderPosterSlideHtml(stats); break;
    }
    return open + content + '</div>';
}

// The three slides on screen.
function recapRenderSlideTrackHtml(stats, currentIndex, view) {
    return recapVisibleSlides(currentIndex).map(function (index, position) {
        return recapRenderSlideHtml(stats, index, position === 0, view);
    }).join('');
}

// Previous / dots / next / Pause-Play.
function recapRenderSlideControlsHtml(currentIndex, playing) {
    var c = recapWrapIndex(currentIndex);
    var dots = '';
    for (var i = 0; i < RECAP_SLIDE_COUNT; i++) {
        dots += '<button type="button" class="recapDot" data-recap-action="goto" data-slide-index="' + i +
            '" data-recap-focus="dot-' + i + '" aria-label="' + recapEscapeHtml(recapFormat(recapT('Slide %s'), [recapSlideLabel(i)])) + '"' +
            (i === c ? ' aria-current="true"' : '') + '></button>';
    }
    return '<button type="button" class="recapControlButton" data-recap-action="prev" data-recap-focus="prev">' +
        recapEscapeHtml(recapT('Previous')) + '</button>' +
        '<div class="recapDots" role="group" aria-label="' + recapEscapeHtml(recapT('Slides')) + '">' + dots + '</div>' +
        '<button type="button" class="recapControlButton" data-recap-action="next" data-recap-focus="next">' +
        recapEscapeHtml(recapT('Next')) + '</button>' +
        '<button type="button" class="recapControlButton recapToggle" data-recap-action="toggle" data-recap-focus="toggle">' +
        recapEscapeHtml(playing ? recapT('Pause') : recapT('Play')) + '</button>';
}

// The carousel: slide row + controls. Returns '' when there is nothing to show.
function recapRenderSlidesHtml(stats, currentIndex, view) {
    if (!recapHasPlays(stats))
        return '';
    var v = view || {};
    return '<div class="recapCarousel" role="region" aria-roledescription="' + recapEscapeHtml(recapT('carousel')) + '" aria-label="' +
        recapEscapeHtml(recapFormat(recapT('Your %s story'), [stats.year])) + '" tabindex="0" data-recap-focus="row">' +
        '<div class="recapSlideTrack" data-recap-part="track">' + recapRenderSlideTrackHtml(stats, currentIndex, v) + '</div>' +
        '<div class="recapControls" data-recap-part="controls">' + recapRenderSlideControlsHtml(currentIndex, v.playing !== false) + '</div>' +
        '</div>';
}

// The whole page: title, story slides, cards. The empty-year message when there are no plays.
function recapRenderPageHtml(stats, currentIndex, view) {
    return recapRenderNoStatsHtml(stats) ||
        ('<h2 class="recapTitle">' + recapEscapeHtml(recapPageTitleText(stats)) + '</h2>' +
            recapRenderSlidesHtml(stats, currentIndex, view) + recapRenderCardsHtml(stats));
}

// Plain text (set with textContent): "Calculated <local time> · <n> plays read in <ms> ms" or "... · from cache".
function recapRenderFooterText(stats, fromCache) {
    if (!stats)
        return '';
    var meta = stats.meta || {};
    var text = recapFormat(recapT('Calculated %s'), [recapFormatTimestamp(stats.computedAt)]);
    if (fromCache)
        return text + ' · ' + recapT('from cache');
    var read = recapFormat(recapT('%s read'), [recapPlaysText(meta.rowCount)]);
    if (typeof meta.queryMs === 'number')
        read = recapFormat(recapT('%s read in %s ms'), [recapPlaysText(meta.rowCount), recapFormatNumber(meta.queryMs)]);
    return text + ' · ' + read;
}

// ---------------------------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------------------------

function init(params) {
    var wnd = this;
    wnd.resizeable = true;
    wnd.noAutoSize = true; // fixed default size from data-defaultSize, like the Statistics dialog
    wnd.title = (params && params.title) || recapT('Music Recap');

    var UI = getAllUIElements();
    var reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var state = {
        years: [], year: null, requestId: 0,
        stats: null, current: 0, playing: !reducedMotion,
        raceMonth: 11, raceRunning: false, quiz: null,
        images: {}, pending: {}, misses: {},
        autoTimer: null, raceTimer: null
    };

    // Polite live region for status changes and manual slide changes (created here so the HTML shell stays minimal).
    var live = document.createElement('div');
    live.className = 'recapSrOnly';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    UI.recapContent.parentNode.insertBefore(live, UI.recapContent);

    function announce(text) {
        live.textContent = text || '';
    }

    // The Year dropdown's text box gets the label's name.
    function nameYearInput() {
        var input = UI.cbYear && UI.cbYear.querySelector && UI.cbYear.querySelector('input, select');
        if (input)
            input.setAttribute('aria-label', recapT('Year'));
    }

    // --- timers (MediaMonkey's requestTimeout skips callbacks after the dialog closed) ---
    function later(callback, ms) {
        var guarded = function () {
            if (!window._cleanUpCalled)
                callback();
        };
        return (typeof requestTimeout === 'function') ? requestTimeout(guarded, ms) : setTimeout(guarded, ms);
    }

    function cancel(handle) {
        if (handle !== null && handle !== undefined)
            clearTimeout(handle);
    }

    function stopTimers() {
        cancel(state.autoTimer);
        cancel(state.raceTimer);
        state.autoTimer = null;
        state.raceTimer = null;
    }

    function quizPending() {
        return state.current === RECAP_SLIDE_QUIZ && state.quiz && state.quiz.options.length >= 2 && state.quiz.answer < 0;
    }

    // Moves on after `delay` ms while playing; never while the quiz waits for an answer or the race still runs.
    function scheduleAuto(delay) {
        cancel(state.autoTimer);
        state.autoTimer = null;
        if (!state.playing || !state.stats || quizPending() || state.raceRunning)
            return;
        // The story ends on its last slide: the slideshow stops there instead of starting over.
        if (state.current === RECAP_SLIDE_COUNT - 1) {
            state.playing = false;
            renderControls();
            return;
        }
        state.autoTimer = later(function () {
            state.autoTimer = null;
            goTo(state.current + 1, false);
        }, delay || RECAP_AUTO_ADVANCE_MS);
    }

    function scheduleRaceStep() {
        cancel(state.raceTimer);
        state.raceTimer = later(raceStep, RECAP_RACE_STEP_MS + (state.raceMonth === 0 ? RECAP_RACE_START_DELAY_MS : 0));
    }

    function raceStep() {
        state.raceTimer = null;
        if (!state.raceRunning || state.current !== RECAP_SLIDE_RACE)
            return;
        state.raceMonth = Math.min(11, state.raceMonth + 1);
        if (state.raceMonth >= 11)
            state.raceRunning = false;
        updateRaceFrame();
        if (state.raceRunning)
            scheduleRaceStep();
        else
            scheduleAuto(RECAP_RACE_HOLD_MS);
    }

    function startRace() {
        cancel(state.autoTimer);
        state.autoTimer = null;
        state.raceMonth = 0;
        state.raceRunning = true;
        updateRaceFrame();
        scheduleRaceStep();
    }

    // --- rendering ---
    function view() {
        return { raceMonth: state.raceMonth, quiz: state.quiz, images: state.images, playing: state.playing };
    }

    function part(name) {
        return UI.recapContent.querySelector('[data-recap-part="' + name + '"]');
    }

    // Replaces a part's HTML and puts the keyboard focus back on the same control.
    function renderPart(name, html) {
        var el = part(name);
        if (!el)
            return;
        var active = document.activeElement;
        var focusKey = (active && el.contains(active) && active.getAttribute) ? active.getAttribute('data-recap-focus') : null;
        el.innerHTML = html;
        if (focusKey) {
            var again = el.querySelector('[data-recap-focus="' + focusKey + '"]');
            var target = again || UI.recapContent.querySelector('[data-recap-focus="row"]');
            if (target)
                target.focus();
        }
    }

    function renderTrack() {
        renderPart('track', recapRenderSlideTrackHtml(state.stats, state.current, view()));
        fillPictures();
    }

    function renderControls() {
        renderPart('controls', recapRenderSlideControlsHtml(state.current, state.playing));
    }

    // Moves the race bars of the wide race slide to state.raceMonth (no re-render, so the bars glide).
    function updateRaceFrame() {
        var rows = part('track') && part('track').querySelector('[data-race-part="rows"]');
        if (!rows || !state.stats)
            return;
        var layout = recapRaceLayout(state.stats, state.raceMonth);
        Array.prototype.forEach.call(rows.querySelectorAll('[data-race-index]'), function (row) {
            var entry = layout[Number(row.getAttribute('data-race-index'))];
            if (!entry)
                return;
            row.style.transform = 'translateY(' + (entry.rank * 100) + '%)';
            var bar = row.querySelector('.recapRaceBar');
            if (bar)
                bar.style.width = entry.pct + '%';
            var plays = row.querySelector('.recapRacePlays');
            if (plays)
                plays.textContent = recapFormatNumber(entry.plays);
        });
        var track = part('track');
        var month = track.querySelector('[data-race-part="month"]');
        if (month)
            month.textContent = recapMonthName(state.raceMonth + 1);
        // The screen-reader list is rewritten once the race stops (end or Pause), not on every 700 ms step.
        var list = track.querySelector('[data-race-part="list"]');
        if (list && !state.raceRunning)
            list.innerHTML = recapRenderRaceListHtml(state.stats, state.raceMonth);
        var progress = track.querySelector('[data-race-part="progress"]');
        if (progress)
            progress.style.width = Math.round((state.raceMonth + 1) / 12 * 100) + '%';
        var slot = track.querySelector('[data-race-part="pic"]');
        var leader = recapRaceLeader(state.stats, state.raceMonth);
        if (slot && slot.getAttribute('data-race-leader') !== String(leader).toLowerCase()) {
            slot.setAttribute('data-race-leader', String(leader).toLowerCase());
            slot.innerHTML = recapRenderPictureHtml('artist', leader, leader, state.images);
            fillPictures();
        }
    }

    // --- pictures: the initial letter shows at once; images fill in when the helper answers ---
    function applyPicture(key) {
        var url = state.images[key];
        if (!url)
            return;
        Array.prototype.forEach.call(UI.recapContent.querySelectorAll('.recapPic[data-pic-key]'), function (pic) {
            if (pic.getAttribute('data-pic-key') !== key || pic.querySelector('img'))
                return;
            var img = document.createElement('img');
            img.alt = '';
            window.localListen(img, 'error', function () {
                if (img.parentNode)
                    img.parentNode.removeChild(img);
            });
            if (typeof recapDebug === 'function') {
                window.localListen(img, 'load', function () { recapDebug('img loaded ' + key); });
                window.localListen(img, 'error', function () { recapDebug('img FAILED ' + key + ' ' + url); });
            }
            img.src = url;
            pic.appendChild(img);
        });
    }

    function requestPicture(kind, ref, key) {
        if (Object.prototype.hasOwnProperty.call(state.images, key)) {
            applyPicture(key);
            return;
        }
        if (state.pending[key] || state.misses[key])
            return;
        var lookup = (kind === 'artist') ? (typeof recapArtistImage === 'function' ? recapArtistImage : null)
            : (typeof recapTrackImage === 'function' ? recapTrackImage : null);
        if (!lookup) {
            state.images[key] = '';
            return;
        }
        state.pending[key] = true;
        var work = Promise.resolve().then(function () {
            return lookup(kind === 'track' ? Number(ref) : String(ref), RECAP_PICTURE_SIZE);
        });
        // Pictures are kept for the whole session (keys do not depend on the year); applyPicture only
        // fills what is on screen now, so an answer that arrives after a year change is still safe.
        var done = function (url) {
            if (typeof recapDebug === 'function')
                recapDebug('answer ' + key + ' -> ' + JSON.stringify(url));
            delete state.pending[key];
            if (window._cleanUpCalled)
                return;
            // A found picture is kept for the session; a miss only for this year (MediaMonkey may have it by the next).
            if (typeof url === 'string' && url)
                state.images[key] = url;
            else
                state.misses[key] = true;
            applyPicture(key);
        };
        window.localPromise(work).then(done, function () { done(''); });
    }

    function fillPictures() {
        Array.prototype.forEach.call(UI.recapContent.querySelectorAll('.recapPic[data-pic-key]'), function (pic) {
            requestPicture(pic.getAttribute('data-pic-kind'), pic.getAttribute('data-pic-ref'), pic.getAttribute('data-pic-key'));
        });
    }

    // --- slides ---
    // Sets the slide state; the race animates only while playing and motion is welcome.
    function setSlide(index) {
        stopTimers();
        state.current = recapWrapIndex(index);
        var animate = state.current === RECAP_SLIDE_RACE && state.playing && !reducedMotion;
        state.raceMonth = animate ? 0 : 11;
        state.raceRunning = animate;
    }

    function startSlideTimers() {
        if (state.raceRunning)
            scheduleRaceStep();
        else
            scheduleAuto();
    }

    function goTo(index, manual) {
        if (!state.stats || !part('track'))
            return;
        setSlide(index);
        renderTrack();
        renderControls();
        startSlideTimers();
        if (manual)
            announce(recapFormat(recapT('Slide %s'), [recapSlideLabel(state.current)]));
    }

    function togglePlaying() {
        state.playing = !state.playing;
        if (!state.playing) {
            stopTimers();
            state.raceRunning = false;
            updateRaceFrame(); // brings the screen-reader list to the paused month
        } else if (state.current === RECAP_SLIDE_COUNT - 1) {
            goTo(0, false); // Play at the end starts the story again from the race
        } else if (state.current === RECAP_SLIDE_RACE && state.raceMonth < 11 && !reducedMotion) {
            state.raceRunning = true;
            scheduleRaceStep();
        } else {
            scheduleAuto();
        }
        renderControls();
        announce(state.playing ? recapT('Slideshow playing') : recapT('Slideshow paused'));
    }

    function answerQuiz(index) {
        if (!state.quiz || state.quiz.answer >= 0 || !(index >= 0 && index < state.quiz.options.length))
            return;
        state.quiz.answer = index;
        renderTrack();
        announce(recapQuizResultText(state.quiz.options, index));
        scheduleAuto();
    }

    function showStats(stats) {
        stopTimers();
        state.stats = stats;
        state.misses = {};
        state.quiz = { options: recapQuizOptions(stats, Math.random), answer: -1 };
        state.playing = !reducedMotion; // every year (re)opens its story from the start: the race runs again
        setSlide(0);
        UI.recapContent.innerHTML = recapRenderPageHtml(stats, 0, view());
        UI.recapContent.scrollTop = 0;
        if (!part('track')) {
            state.stats = null; // empty year: no slides, no timers
            return;
        }
        recapPictureRequests(stats).forEach(function (r) {
            requestPicture(r.kind, r.ref, r.key);
        });
        fillPictures();
        startSlideTimers();
    }

    function clearSlides() {
        stopTimers();
        state.stats = null;
        state.raceRunning = false;
    }

    // One click listener and one key listener on the (stable) content container drive every slide control.
    window.localListen(UI.recapContent, 'click', function (e) {
        var target = e.target && e.target.closest ? e.target.closest('[data-recap-action]') : null;
        if (!target || !UI.recapContent.contains(target) || !state.stats)
            return;
        var action = target.getAttribute('data-recap-action');
        if (action === 'prev')
            goTo(state.current - 1, true);
        else if (action === 'next')
            goTo(state.current + 1, true);
        else if (action === 'goto')
            goTo(Number(target.getAttribute('data-slide-index')), true);
        else if (action === 'toggle')
            togglePlaying();
        else if (action === 'quiz')
            answerQuiz(Number(target.getAttribute('data-quiz-index')));
        else if (action === 'replay' && state.current === RECAP_SLIDE_RACE)
            startRace();
        else if (action === 'toplists') {
            var show = target.getAttribute('aria-expanded') !== 'true';
            target.getAttribute('aria-controls').split(' ').forEach(function (id) {
                var el = UI.recapContent.querySelector('#' + id);
                if (el)
                    el.hidden = !show;
            });
            target.setAttribute('aria-expanded', String(show));
            target.textContent = show ? recapT('Hide your top lists') : recapT('Show your top lists');
        }
    });

    window.localListen(UI.recapContent, 'keydown', function (e) {
        if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || !state.stats)
            return;
        var carousel = e.target && e.target.closest ? e.target.closest('.recapCarousel') : null;
        if (!carousel)
            return;
        e.preventDefault();
        e.stopPropagation();
        goTo(state.current + (e.key === 'ArrowRight' ? 1 : -1), true);
    });

    function isStale(requestId) {
        return window._cleanUpCalled || requestId !== state.requestId;
    }

    function setRecalculateEnabled(enabled) {
        UI.btnRecalculate.controlClass.disabled = !enabled;
    }

    function showError(err) {
        clearSlides();
        UI.recapContent.innerHTML = recapRenderErrorHtml(err);
        UI.lblFooter.textContent = '';
        announce(recapT('Could not calculate the statistics.'));
    }

    // Shows the stats of one year; force = true recalculates from the database.
    // started: a promise for this year's stats that is already running (the first year, see below).
    function showYear(year, force, started) {
        var requestId = ++state.requestId;
        var requestNow = recapNow();
        state.year = year;
        clearSlides();
        setRecalculateEnabled(false);
        UI.lblFooter.textContent = '';

        // Not yet December: tease, without touching the database.
        if (!recapIsYearAvailable(year, requestNow)) {
            var daysToGo = recapDaysUntilAvailable(year, requestNow);
            UI.recapContent.innerHTML = recapRenderTeaserHtml(year, daysToGo);
            announce(recapCountdownText(daysToGo));
            return;
        }
        UI.recapContent.innerHTML = recapRenderLoadingHtml(year);
        announce(recapLoadingText(year));

        var work = started || Promise.resolve().then(function () {
            return recapGetYearStats(year, { force: !!force, now: requestNow });
        });
        window.localPromise(work).then(function (stats) {
            if (isStale(requestId))
                return;
            showStats(stats);
            UI.lblFooter.textContent = recapRenderFooterText(stats, recapIsFromCache(stats, requestNow));
            announce(recapHasPlays(stats) ? recapFormat(recapT('Your %s in music is ready.'), [year])
                : recapFormat(recapT('No plays recorded in %s'), [year]));
            setRecalculateEnabled(true);
        }, function (err) {
            if (isStale(requestId))
                return;
            console.error('Music Recap: loading ' + year + ' failed', err);
            showError(err);
            setRecalculateEnabled(true);
        });
    }

    // Picture log (RECAP_DEBUG in recapImages.js): a read-only box under the content, to copy into an issue.
    if (typeof RECAP_DEBUG !== 'undefined' && RECAP_DEBUG) {
        var debugBox = document.createElement('textarea');
        debugBox.readOnly = true;
        debugBox.setAttribute('aria-label', 'Music Recap picture log');
        debugBox.style.cssText = 'width: 100%; height: 12em; font: 11px monospace; box-sizing: border-box;';
        UI.recapContent.parentNode.insertBefore(debugBox, UI.recapContent.nextSibling);
        recapDebugListener = function () { debugBox.value = recapDebugLog.join('\n'); };
        recapDebug('Music Recap picture log, ' + navigator.userAgent);
    }

    nameYearInput();
    setRecalculateEnabled(false);
    UI.recapContent.innerHTML = recapRenderMessageHtml(recapT('Loading...'));

    window.localListen(UI.btnRecalculate, 'click', function () {
        if (state.year !== null && !UI.btnRecalculate.controlClass.disabled)
            showYear(state.year, true);
    });

    var rangeWork = Promise.resolve().then(function () {
        return recapGetYearRange();
    });
    // The current year opens first: load its stats together with the year range instead of after it.
    var openNow = recapNow();
    var openYear = openNow.getFullYear();
    var openWork = recapIsYearAvailable(openYear, openNow) ? Promise.resolve().then(function () {
        return recapGetYearStats(openYear, { now: openNow });
    }) : null;
    if (openWork)
        openWork.catch(function () { }); // showYear reports a failure; without any play history it is not used
    window.localPromise(rangeWork).then(function (range) {
        if (window._cleanUpCalled)
            return;
        var options = recapYearOptions(range, recapNow().getFullYear());
        if (!options.years.length) {
            var text = recapT('No plays recorded yet. Play some music and come back later.');
            UI.recapContent.innerHTML = recapRenderMessageHtml(text);
            announce(text);
            return;
        }
        state.years = options.years;

        var list = newStringList();
        options.years.forEach(function (y) {
            list.add(String(y));
        });
        UI.cbYear.controlClass.dataSource = list;
        UI.cbYear.controlClass.focusedIndex = options.years.indexOf(options.selected);
        nameYearInput();

        showYear(options.selected, false, options.selected === openYear ? openWork : null);

        // Attached after the initial selection, so setting focusedIndex above cannot trigger a second load.
        window.localListen(UI.cbYear, 'change', function () {
            // The helpers reject a non-number year: take it from state.years (numbers), parsed to be sure.
            var year = parseInt(state.years[UI.cbYear.controlClass.focusedIndex], 10);
            if (Number.isInteger(year) && year !== state.year)
                showYear(year, false);
        });
    }, function (err) {
        if (window._cleanUpCalled)
            return;
        console.error('Music Recap: reading the play history range failed', err);
        showError(err);
    });
}
