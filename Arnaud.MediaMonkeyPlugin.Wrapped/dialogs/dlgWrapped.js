// Wrapped: year-in-review dialog.
// Read-only: it only displays the stats object produced by the helpers (see helpers/wrappedCache.js).
//
// Everything above init() is a pure function (no DOM access, no `app` calls) so it can be unit-tested
// in Jest and rendered in a browser. Only init() touches the dialog: DOM wiring, timers and pictures.

// Load the helpers the way MediaMonkey loads addon scripts: requirejs() resolves paths against the
// virtual app root, where the addon's helpers/ folder is mirrored. The scripts are evaluated in the
// global scope, so their top-level functions become callable from here.
// Order matters: wrappedStats.js, wrappedData.js, wrappedCache.js, wrappedImages.js.
if (typeof requirejs === 'function') {
    requirejs('helpers/wrappedStats');
    requirejs('helpers/wrappedData');
    requirejs('helpers/wrappedCache');
    requirejs('helpers/wrappedImages');
}

var WRAPPED_MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
var WRAPPED_MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var WRAPPED_WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Story slides: order, timing and colours.
var WRAPPED_SLIDE_COUNT = 6;
var WRAPPED_SLIDE_TITLES = ['Artist race', 'Your top artist', 'Minutes listened', 'Top-song quiz', 'Your top songs', 'Your Wrapped poster'];
var WRAPPED_SLIDE_RACE = 0;
var WRAPPED_SLIDE_QUIZ = 3;
var WRAPPED_AUTO_ADVANCE_MS = 8000;  // time on one slide while playing
var WRAPPED_RACE_STEP_MS = 700;      // one month of the artist race
var WRAPPED_RACE_START_DELAY_MS = 1000; // January stays still this long before the race starts
var WRAPPED_RACE_HOLD_MS = 3000;     // time on the race's final month before moving on
var WRAPPED_QUIZ_POOL = 10;          // the quiz picks its wrong answers from the top 10
var WRAPPED_PICTURE_SIZE = 300;

// One theme per slide. fg and muted reach at least 4.5:1 against bg, accent at least 3:1 (see dlgWrapped.test.js).
var WRAPPED_SLIDE_THEMES = [
    { bg: '#121212', fg: '#FFFFFF', muted: '#B3B3B3', accent: '#1ED760' }, // artist race: black and green
    { bg: '#5B0E2D', fg: '#FFFFFF', muted: '#FBCFE8', accent: '#FF8FAB' }, // top artist: wine and pink
    { bg: '#0B3D3A', fg: '#FFFFFF', muted: '#A7F3D0', accent: '#2DD4BF' }, // minutes: deep teal
    { bg: '#7C2D12', fg: '#FFFFFF', muted: '#FED7AA', accent: '#FDBA74' }, // quiz: rust and apricot
    { bg: '#0C2D6B', fg: '#FFFFFF', muted: '#BFDBFE', accent: '#60A5FA' }, // top songs: royal blue
    { bg: '#2E1065', fg: '#FFFFFF', muted: '#DDD6FE', accent: '#F0ABFC' }  // poster: violet and orchid
];

// ---------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------

// The dialog's clock. Everything that needs "now" calls this, so the demo page can pin a date.
function wrappedNow() {
    return new Date();
}

// MediaMonkey's translation function `_` when available, the text itself otherwise.
function wrappedT(text) {
    return (typeof _ === 'function') ? _(text) : text;
}

// Replaces each '%s' in order with the next argument.
function wrappedFormat(template, args) {
    var i = 0;
    var list = args || [];
    return String(template).replace(/%s/g, function () {
        var value = list[i++];
        return (value === undefined || value === null) ? '' : String(value);
    });
}

function wrappedEscapeHtml(value) {
    if (value === undefined || value === null)
        return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function wrappedFormatNumber(value) {
    var n = Number(value);
    if (!Number.isFinite(n))
        n = 0;
    return n.toLocaleString();
}

function wrappedPlural(count, one, many) {
    return (Number(count) === 1) ? wrappedT(one) : wrappedFormat(wrappedT(many), [wrappedFormatNumber(count)]);
}

function wrappedPlaysText(count) {
    return wrappedPlural(count, '1 play', '%s plays');
}

// month: 1..12
function wrappedMonthName(month) {
    var name = WRAPPED_MONTH_NAMES[Number(month) - 1];
    return name ? wrappedT(name) : '';
}

// weekday: 0 = Sunday .. 6 = Saturday
function wrappedWeekdayName(weekday) {
    var name = WRAPPED_WEEKDAY_NAMES[Number(weekday)];
    return name ? wrappedT(name) : '';
}

// 'YYYY-MM-DD' (a wall-clock day) to a short local date text; anything else is returned as text.
function wrappedFormatDayKey(dayKey) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey || ''));
    if (!m)
        return String(dayKey || '');
    var date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return date.toLocaleDateString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
}

// ISO timestamp to local date + time text.
function wrappedFormatTimestamp(iso) {
    var date = new Date(iso);
    return isNaN(date.getTime()) ? String(iso || '') : date.toLocaleString();
}

function wrappedOrUnknown(text) {
    var s = (text === undefined || text === null) ? '' : String(text).trim();
    return s || wrappedT('Unknown');
}

// Deterministic, locale-independent name order (case-insensitive first, then exact).
function wrappedCompareNames(a, b) {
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
function wrappedYearOptions(range, currentYear) {
    var none = { years: [], selected: null };
    if (!range)
        return none;
    var first = Math.max(1900, Math.floor(Number(range.firstYear)));
    var last = Math.min(2999, Math.max(Math.floor(Number(range.lastYear)), currentYear));
    if (!Number.isFinite(first) || !Number.isFinite(last) || first > last)
        return none;
    var years = [];
    for (var y = last; y >= first; y--)
        years.push(y);
    return { years: years, selected: (years.indexOf(currentYear) >= 0) ? currentYear : years[0] };
}

// True when the stats came from the cache instead of a fresh calculation.
// wrappedGetYearStats sets meta.fromCache; that is what is used. Fallback for objects without it: a fresh calculation stamps computedAt
// with the `now` passed in the request, so any other computedAt means the object came from the cache.
function wrappedIsFromCache(stats, requestNow) {
    var meta = (stats && stats.meta) || {};
    if (typeof meta.fromCache === 'boolean')
        return meta.fromCache;
    if (!(requestNow instanceof Date) || !stats)
        return false;
    return stats.computedAt !== requestNow.toISOString();
}

// True when the stats object has plays to show (the slides and cards need that).
function wrappedHasPlays(stats) {
    return !!(stats && stats.totals && Number(stats.totals.plays));
}

function wrappedRenderMessageHtml(text) {
    return '<div class="wrappedMessage">' + wrappedEscapeHtml(text) + '</div>';
}

var WRAPPED_TEASERS = [
    'Your %s Wrapped is still in the making. The monkeys are busy counting every beat.',
    'Still mixing your %s Wrapped... Keep the music playing!',
    'Your %s Wrapped is warming up backstage. No peeking!',
    'Shh... your %s Wrapped is still being pressed on vinyl.'
];

// The countdown line of the teaser, as plain text.
function wrappedCountdownText(daysToGo) {
    return (Number(daysToGo) === 1) ? wrappedT('It opens tomorrow, December 1st.')
        : wrappedFormat(wrappedT('It opens on December 1st: %s days to go.'), [wrappedFormatNumber(daysToGo)]);
}

// Shown instead of the stats before December 1st of the current year. Picks a teaser by the day count.
function wrappedRenderTeaserHtml(year, daysToGo) {
    var teaser = WRAPPED_TEASERS[Math.abs(Number(daysToGo) || 0) % WRAPPED_TEASERS.length];
    return '<div class="wrappedMessage">' + wrappedEscapeHtml(wrappedFormat(wrappedT(teaser), [year])) +
        '<br><span class="wrappedDetail">' + wrappedEscapeHtml(wrappedCountdownText(daysToGo)) + '</span></div>';
}

function wrappedLoadingText(year) {
    return wrappedFormat(wrappedT('Calculating your %s in music...'), [year]);
}

function wrappedRenderLoadingHtml(year) {
    return wrappedRenderMessageHtml(wrappedLoadingText(year));
}

function wrappedRenderErrorHtml(err) {
    var detail = (err && err.message) ? err.message : String(err);
    return '<div class="wrappedError"><b>' + wrappedEscapeHtml(wrappedT('Could not calculate the statistics.')) + '</b><br>' +
        wrappedEscapeHtml(detail) + '</div>';
}

// ---------------------------------------------------------------------------------------------
// Cards (below the slides)
// ---------------------------------------------------------------------------------------------

function wrappedRenderCard(title, bodyHtml, extraClass) {
    return '<div class="wrappedCard' + (extraClass ? ' ' + extraClass : '') + '">' +
        '<h3 class="wrappedCardTitle">' + wrappedEscapeHtml(title) + '</h3>' + bodyHtml + '</div>';
}

// items: [{ name, detail }] as plain text.
function wrappedRenderTopList(title, items) {
    var body;
    if (!items || !items.length) {
        body = '<div class="wrappedNone">' + wrappedEscapeHtml(wrappedT('Nothing to show')) + '</div>';
    } else {
        body = '<ol class="wrappedList">' + items.map(function (item) {
            return '<li>' + wrappedEscapeHtml(item.name) +
                '<span class="wrappedDetail">' + wrappedEscapeHtml(item.detail) + '</span></li>';
        }).join('') + '</ol>';
    }
    return wrappedRenderCard(title, body);
}

function wrappedRenderTotalsHtml(totals) {
    var minutes = Number(totals.minutes) || 0;
    var stats = [
        [wrappedFormatNumber(totals.plays), wrappedT('Plays')],
        [wrappedFormatNumber(minutes), wrappedFormat(wrappedT('Minutes (about %s hours)'), [wrappedFormatNumber(Math.round(minutes / 60))])],
        [wrappedFormatNumber(totals.tracks), wrappedT('Tracks')],
        [wrappedFormatNumber(totals.artists), wrappedT('Artists')],
        [wrappedFormatNumber(totals.albums), wrappedT('Albums')]
    ];
    var body = stats.map(function (s) {
        return '<div class="wrappedStat"><div class="wrappedStatValue">' + wrappedEscapeHtml(s[0]) + '</div>' +
            '<div class="wrappedStatLabel">' + wrappedEscapeHtml(s[1]) + '</div></div>';
    }).join('');
    return '<div class="wrappedCard wrappedTotals">' + body + '</div>';
}

// monthly: 12 numbers, index 0 = January. Bar heights are relative to the busiest month.
// The bars are hidden from assistive technology; a visually hidden list gives the same numbers as text.
function wrappedRenderMonthlyHtml(monthly) {
    var values = [];
    for (var i = 0; i < 12; i++)
        values.push(Number(monthly && monthly[i]) || 0);
    var max = Math.max.apply(null, values);
    var tips = values.map(function (value, index) {
        return wrappedMonthName(index + 1) + ': ' + wrappedPlaysText(value);
    });
    var bars = '<div class="wrappedMonths" aria-hidden="true">' + values.map(function (value, index) {
        var pct = (max > 0) ? Math.round(value / max * 100) : 0;
        var tip = wrappedEscapeHtml(tips[index]);
        return '<div class="wrappedMonth" data-tip="' + tip + '" title="' + tip + '">' +
            '<div class="wrappedBarTrack"><div class="wrappedBar textHighlight" style="height: ' + pct + '%"></div></div>' +
            '<div class="wrappedMonthLabel">' + wrappedEscapeHtml(wrappedT(WRAPPED_MONTH_SHORT_NAMES[index])) + '</div></div>';
    }).join('') + '</div>';
    var list = '<ul class="wrappedSrOnly">' + tips.map(function (tip) {
        return '<li>' + wrappedEscapeHtml(tip) + '</li>';
    }).join('') + '</ul>';
    return wrappedRenderCard(wrappedT('Plays per month'), bars + list);
}

function wrappedStreakText(streak) {
    return wrappedPlural(streak.days, '1 day', '%s days in a row') + ' (' + wrappedFormatDayKey(streak.from) +
        (streak.from !== streak.to ? ' – ' + wrappedFormatDayKey(streak.to) : '') + ')';
}

function wrappedRenderHighlightsHtml(stats) {
    var none = wrappedT('None');
    var rows = [];

    var month = stats.busiestMonth;
    rows.push([wrappedT('Busiest month'), month ? wrappedMonthName(month.month) + ' · ' + wrappedPlaysText(month.plays) : none]);

    var weekday = stats.busiestWeekday;
    rows.push([wrappedT('Busiest weekday'), weekday ? wrappedWeekdayName(weekday.weekday) + ' · ' + wrappedPlaysText(weekday.plays) : none]);

    var streak = stats.longestStreak;
    rows.push([wrappedT('Longest streak'), streak ? wrappedStreakText(streak) : none]);

    // onRepeat is set whenever there is a play; one play of a song on a day is not "on repeat", so hide it then.
    // Shown only with the top lists (same reveal button): it is often the quiz answer.
    var repeat = stats.onRepeat;
    if (repeat && Number(repeat.plays) >= 2) {
        rows.push([wrappedT('On repeat'),
            wrappedOrUnknown(repeat.title) + ' — ' + wrappedOrUnknown(repeat.artist) + ' · ' +
            wrappedFormat(wrappedT('%s on %s'), [wrappedPlaysText(repeat.plays), wrappedFormatDayKey(repeat.date)]), 'wrappedOnRepeat']);
    }

    var fresh = stats.newThisYear || { tracks: 0, plays: 0 };
    rows.push([wrappedT('New this year'),
        wrappedPlural(fresh.tracks, '1 track added', '%s tracks added') + ' · ' + wrappedPlaysText(fresh.plays)]);

    var body = rows.map(function (r) {
        return '<div class="wrappedRow"' + (r[2] ? ' id="' + r[2] + '" hidden' : '') + '><div class="wrappedRowLabel">' + wrappedEscapeHtml(r[0]) + '</div>' +
            '<div class="wrappedRowValue">' + wrappedEscapeHtml(r[1]) + '</div></div>';
    }).join('');
    return wrappedRenderCard(wrappedT('Highlights'), body);
}

function wrappedPageTitleText(stats) {
    return wrappedFormat(wrappedT('Your %s in music'), [stats.year]);
}

// The cards without the page title.
function wrappedRenderCardsHtml(stats) {
    var artists = (stats.topArtists || []).map(function (a) {
        return { name: wrappedOrUnknown(a.name), detail: wrappedPlaysText(a.plays) + ' · ' + wrappedFormat(wrappedT('%s min'), [wrappedFormatNumber(a.minutes)]) };
    });
    var tracks = (stats.topTracks || []).map(function (t) {
        return { name: wrappedOrUnknown(t.title), detail: wrappedOrUnknown(t.artist) + ' · ' + wrappedPlaysText(t.plays) };
    });
    var albums = (stats.topAlbums || []).map(function (a) {
        return { name: wrappedOrUnknown(a.album), detail: wrappedOrUnknown(a.artist) + ' · ' + wrappedPlaysText(a.plays) };
    });
    var genres = (stats.topGenres || []).map(function (g) {
        return { name: wrappedOrUnknown(g.name), detail: wrappedPlaysText(g.plays) };
    });

    // The top lists stay hidden until asked for: they would spoil the artist race and the song quiz.
    return wrappedRenderTotalsHtml(stats.totals) +
        '<button type="button" class="wrappedRevealButton" data-wrapped-action="toplists" aria-expanded="false" aria-controls="wrappedTopLists' +
        (stats.onRepeat && Number(stats.onRepeat.plays) >= 2 ? ' wrappedOnRepeat' : '') + '">' +
        wrappedEscapeHtml(wrappedT('Show your top lists')) + '</button>' +
        '<div class="wrappedGrid" id="wrappedTopLists" hidden>' +
        wrappedRenderTopList(wrappedT('Top artists'), artists) +
        wrappedRenderTopList(wrappedT('Top tracks'), tracks) +
        wrappedRenderTopList(wrappedT('Top albums'), albums) +
        wrappedRenderTopList(wrappedT('Top genres'), genres) +
        '</div>' +
        wrappedRenderMonthlyHtml(stats.monthly) +
        wrappedRenderHighlightsHtml(stats);
}

// The message shown instead of slides and cards when there is nothing to show, or '' when there is.
function wrappedRenderNoStatsHtml(stats) {
    if (!stats || !stats.totals)
        return wrappedRenderMessageHtml(wrappedT('No statistics available.'));
    if (!Number(stats.totals.plays))
        return wrappedRenderMessageHtml(wrappedFormat(wrappedT('No plays recorded in %s'), [stats.year]));
    return '';
}

// The cards for one stats object (see the stats shape in helpers/wrappedStats.js), with the page title.
// Every text from the library is escaped. Returns the empty-year message when there are no plays.
function wrappedRenderStatsHtml(stats) {
    return wrappedRenderNoStatsHtml(stats) ||
        ('<h2 class="wrappedTitle">' + wrappedEscapeHtml(wrappedPageTitleText(stats)) + '</h2>' + wrappedRenderCardsHtml(stats));
}

// ---------------------------------------------------------------------------------------------
// Story slides (pure)
// view (optional) carries the dialog's live state:
//   { raceMonth: 0..11, quiz: { options, answer }, images: { key: url }, playing: bool }
// ---------------------------------------------------------------------------------------------

function wrappedWrapIndex(index) {
    var n = Math.floor(Number(index)) || 0;
    return ((n % WRAPPED_SLIDE_COUNT) + WRAPPED_SLIDE_COUNT) % WRAPPED_SLIDE_COUNT;
}

// The slides on screen: the current one (wide) and the next two (narrow), wrapping around.
function wrappedVisibleSlides(currentIndex) {
    var c = wrappedWrapIndex(currentIndex);
    return [c, wrappedWrapIndex(c + 1), wrappedWrapIndex(c + 2)];
}

function wrappedSlideTitle(index) {
    return wrappedT(WRAPPED_SLIDE_TITLES[wrappedWrapIndex(index)]);
}

// "3 of 6: Minutes listened"
function wrappedSlideLabel(index) {
    var i = wrappedWrapIndex(index);
    return wrappedFormat(wrappedT('%s of %s: %s'), [i + 1, WRAPPED_SLIDE_COUNT, wrappedSlideTitle(i)]);
}

function wrappedSlideTheme(index) {
    return WRAPPED_SLIDE_THEMES[wrappedWrapIndex(index)];
}

// The first letter or digit of a name, upper-cased; a note sign when there is none.
function wrappedInitial(name) {
    var m = /[\p{L}\p{N}]/u.exec(String(name === undefined || name === null ? '' : name));
    return m ? m[0].toUpperCase() : '♪';
}

function wrappedPictureKey(kind, ref) {
    return kind + ':' + String(ref).toLowerCase();
}

// The picture block of a wide slide: the initial letter, covered by the image once it is known.
// kind 'artist' (ref = artist name) or 'track' (ref = idSong). Decorative: the name is in the text beside it.
function wrappedRenderPictureHtml(kind, ref, name, images) {
    var hasRef = (ref !== undefined && ref !== null && String(ref) !== '' && String(ref) !== '0');
    var attrs = '';
    var img = '';
    if (hasRef) {
        var key = wrappedPictureKey(kind, ref);
        attrs = ' data-pic-kind="' + wrappedEscapeHtml(kind) + '" data-pic-ref="' + wrappedEscapeHtml(ref) +
            '" data-pic-key="' + wrappedEscapeHtml(key) + '"';
        var url = images && images[key];
        if (url)
            img = '<img alt="" src="' + wrappedEscapeHtml(url) + '">';
    }
    return '<div class="wrappedPic" aria-hidden="true"' + attrs + '>' +
        '<span class="wrappedPicInitial">' + wrappedEscapeHtml(wrappedInitial(name)) + '</span>' + img + '</div>';
}

// A decorative symbol in the picture spot, for slides without a picture.
function wrappedRenderGlyphHtml(glyph) {
    return '<div class="wrappedPic wrappedPicGlyph" aria-hidden="true"><span class="wrappedPicInitial">' +
        wrappedEscapeHtml(glyph) + '</span></div>';
}

// The pictures worth fetching for one stats object: every racing artist, the top artist, the #1 track.
function wrappedPictureRequests(stats) {
    var list = [];
    var seen = {};
    function add(kind, ref) {
        if (ref === undefined || ref === null || String(ref) === '' || String(ref) === '0')
            return;
        var key = wrappedPictureKey(kind, ref);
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
    return list;
}

// Race entries for one month, best first (ties by name): [{ index, name, plays }], index = position in stats.race.artists.
function wrappedRaceEntries(stats, monthIndex) {
    var artists = (stats && stats.race && Array.isArray(stats.race.artists)) ? stats.race.artists : [];
    var m = Math.min(11, Math.max(0, Math.floor(Number(monthIndex)) || 0));
    return artists.map(function (a, i) {
        var monthly = (a && a.monthly) || [];
        return { index: i, name: String((a && a.name) || ''), plays: Number(monthly[m]) || 0 };
    }).sort(function (a, b) {
        if (b.plays !== a.plays) return b.plays - a.plays;
        return wrappedCompareNames(a.name, b.name) || (a.index - b.index);
    });
}

// The artist race at the end of one month (0 = January): [{ name, plays }] sorted by plays desc, ties by name.
function wrappedRaceFrame(stats, monthIndex) {
    return wrappedRaceEntries(stats, monthIndex).map(function (e) {
        return { name: e.name, plays: e.plays };
    });
}

// Position and bar length of each racing artist, in stats.race.artists order: [{ index, name, plays, rank, pct }].
function wrappedRaceLayout(stats, monthIndex) {
    var entries = wrappedRaceEntries(stats, monthIndex);
    var max = entries.length ? entries[0].plays : 0;
    var layout = [];
    entries.forEach(function (e, rank) {
        layout[e.index] = { index: e.index, name: e.name, plays: e.plays, rank: rank, pct: (max > 0) ? Math.round(e.plays / max * 100) : 0 };
    });
    return layout;
}

// The artist leading the race in that month; the year's top artist while nobody has played yet.
function wrappedRaceLeader(stats, monthIndex) {
    var frame = wrappedRaceFrame(stats, monthIndex);
    if (frame.length && frame[0].plays > 0)
        return frame[0].name;
    var top = stats && (stats.topArtists || [])[0];
    return top ? top.name : (frame.length ? frame[0].name : '');
}

// The race standings as text (a visually hidden list for screen readers).
function wrappedRenderRaceListHtml(stats, monthIndex) {
    return wrappedRaceFrame(stats, monthIndex).map(function (e) {
        return '<li>' + wrappedEscapeHtml(wrappedOrUnknown(e.name) + ': ' + wrappedPlaysText(e.plays)) + '</li>';
    }).join('');
}

// Four quiz answers: the #1 track plus up to three others picked from ranks 2..10, in a shuffled order.
// random: a function returning 0..1 (Math.random by default), injectable for tests.
// Returns [] when there are fewer than two tracks. Each option: { idSong, title, artist, plays, correct }.
function wrappedQuizOptions(stats, random) {
    var rnd = (typeof random === 'function') ? random : Math.random;
    function pick(n) {
        var r = Number(rnd());
        if (!(r >= 0))
            r = 0;
        return Math.min(n - 1, Math.max(0, Math.floor(r * n)));
    }
    var source = (stats && Array.isArray(stats.quizTracks) && stats.quizTracks.length) ? stats.quizTracks
        : ((stats && stats.topTracks) || []);
    var pool = source.slice(0, WRAPPED_QUIZ_POOL);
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

function wrappedQuizOptionText(option) {
    return wrappedOrUnknown(option.title) + ' — ' + wrappedOrUnknown(option.artist);
}

// The sentence shown (and announced) once the quiz is answered.
function wrappedQuizResultText(options, answer) {
    var right = null;
    options.forEach(function (o) { if (o.correct) right = o; });
    if (!right || answer < 0 || answer >= options.length)
        return '';
    var fact = wrappedFormat(wrappedT('%s by %s, with %s.'), [wrappedOrUnknown(right.title), wrappedOrUnknown(right.artist), wrappedPlaysText(right.plays)]);
    return (options[answer].correct ? wrappedT('Right! Your #1 song was') : wrappedT('Not quite. Your #1 song was')) + ' ' + fact;
}

// "about 19 days of music" / "about 5 hours of music".
function wrappedMinutesInWordsText(minutes) {
    var m = Number(minutes) || 0;
    var days = Math.round(m / 1440);
    if (days >= 1)
        return wrappedPlural(days, 'about 1 day of music', 'about %s days of music');
    var hours = Math.round(m / 60);
    if (hours >= 1)
        return wrappedPlural(hours, 'about 1 hour of music', 'about %s hours of music');
    return wrappedT('less than an hour of music');
}

function wrappedSlideHeading(index) {
    return '<h3 class="wrappedSlideTitle">' + wrappedEscapeHtml(wrappedSlideTitle(index)) + '</h3>';
}

function wrappedRenderWideLayout(pictureHtml, bodyHtml) {
    return pictureHtml + '<div class="wrappedSlideBody">' + bodyHtml + '</div>';
}

function wrappedRenderRaceSlideHtml(stats, view) {
    var month = (view.raceMonth === undefined) ? 11 : Math.min(11, Math.max(0, Math.floor(Number(view.raceMonth)) || 0));
    var layout = wrappedRaceLayout(stats, month);
    var leader = wrappedRaceLeader(stats, month);
    var picture = '<div class="wrappedPicSlot" data-race-part="pic" data-race-leader="' + wrappedEscapeHtml(String(leader).toLowerCase()) + '">' +
        wrappedRenderPictureHtml('artist', leader, leader, view.images) + '</div>';
    var body = wrappedSlideHeading(WRAPPED_SLIDE_RACE);
    if (!layout.length) {
        body += '<p class="wrappedSlideMuted">' + wrappedEscapeHtml(wrappedT('No artist race this year.')) + '</p>';
        return wrappedRenderWideLayout(picture, body);
    }
    body += '<div class="wrappedRaceMonth" data-race-part="month">' + wrappedEscapeHtml(wrappedMonthName(month + 1)) + '</div>' +
        '<div class="wrappedRaceRows" aria-hidden="true" data-race-part="rows" style="height: ' + (layout.length * 1.6) + 'em">' +
        layout.map(function (e) {
            return '<div class="wrappedRaceRow" data-race-index="' + e.index + '" style="transform: translateY(' + (e.rank * 100) + '%)">' +
                '<span class="wrappedRaceName">' + wrappedEscapeHtml(wrappedOrUnknown(e.name)) + '</span>' +
                '<span class="wrappedRaceBarTrack"><span class="wrappedRaceBar" style="width: ' + e.pct + '%"></span></span>' +
                '<span class="wrappedRacePlays">' + wrappedEscapeHtml(wrappedFormatNumber(e.plays)) + '</span></div>';
        }).join('') + '</div>' +
        '<ol class="wrappedSrOnly" data-race-part="list">' + wrappedRenderRaceListHtml(stats, month) + '</ol>' +
        '<div class="wrappedRaceFoot">' +
        '<div class="wrappedRaceProgress" aria-hidden="true"><div class="wrappedRaceProgressFill" data-race-part="progress" style="width: ' +
        Math.round((month + 1) / 12 * 100) + '%"></div></div>' +
        '<button type="button" class="wrappedSlideButton" data-wrapped-action="replay" data-wrapped-focus="replay">' +
        wrappedEscapeHtml(wrappedT('Replay')) + '</button></div>';
    return wrappedRenderWideLayout(picture, body);
}

function wrappedRenderTopArtistSlideHtml(stats, view) {
    var top = (stats.topArtists || [])[0];
    if (!top)
        return wrappedRenderWideLayout(wrappedRenderGlyphHtml('♪'), wrappedSlideHeading(1) +
            '<p class="wrappedSlideMuted">' + wrappedEscapeHtml(wrappedT('Nothing to show')) + '</p>');
    var body = wrappedSlideHeading(1) +
        '<p class="wrappedSlideBig">' + wrappedEscapeHtml(wrappedOrUnknown(top.name)) + '</p>' +
        '<p class="wrappedSlideLine">' + wrappedEscapeHtml(wrappedPlaysText(top.plays) + ' · ' +
            wrappedPlural(top.minutes, '1 minute', '%s minutes')) + '</p>';
    if (Number(top.days) > 0)
        body += '<p class="wrappedSlideMuted">' + wrappedEscapeHtml(wrappedPlural(top.days, 'Played on 1 day', 'Played on %s different days')) + '</p>';
    return wrappedRenderWideLayout(wrappedRenderPictureHtml('artist', top.name, top.name, view.images), body);
}

function wrappedRenderMinutesSlideHtml(stats) {
    var minutes = Number(stats.totals && stats.totals.minutes) || 0;
    var body = wrappedSlideHeading(2) +
        '<p class="wrappedSlideHuge">' + wrappedEscapeHtml(wrappedFormatNumber(minutes)) + '</p>' +
        '<p class="wrappedSlideLine">' + wrappedEscapeHtml(wrappedT('minutes of music')) + '</p>' +
        '<p class="wrappedSlideMuted">' + wrappedEscapeHtml(wrappedMinutesInWordsText(minutes)) + '</p>';
    return wrappedRenderWideLayout(wrappedRenderGlyphHtml('♫'), body);
}

function wrappedRenderQuizSlideHtml(stats, view) {
    var quiz = view.quiz || { options: wrappedQuizOptions(stats, function () { return 0; }), answer: -1 };
    var options = quiz.options || [];
    var answer = (typeof quiz.answer === 'number') ? quiz.answer : -1;
    var body = wrappedSlideHeading(WRAPPED_SLIDE_QUIZ);
    if (options.length < 2) {
        body += '<p class="wrappedSlideMuted">' + wrappedEscapeHtml(wrappedT('Not enough plays for a quiz')) + '</p>';
        return wrappedRenderWideLayout(wrappedRenderGlyphHtml('?'), body);
    }
    var answered = answer >= 0 && answer < options.length;
    body += '<p class="wrappedSlideLine">' + wrappedEscapeHtml(wrappedT('Which song did you play most?')) + '</p>' +
        '<div class="wrappedQuizOptions">' + options.map(function (o, i) {
            var cls = 'wrappedQuizOption';
            var mark = '';
            if (answered && o.correct) {
                cls += ' wrappedQuizRight';
                mark = '✓ ';
            } else if (answered && i === answer) {
                cls += ' wrappedQuizWrong';
                mark = '✗ ';
            }
            return '<button type="button" class="' + cls + '" data-wrapped-action="quiz" data-quiz-index="' + i +
                '" data-wrapped-focus="quiz-' + i + '"' + (answered ? ' aria-disabled="true"' : '') + '>' +
                wrappedEscapeHtml(mark + wrappedQuizOptionText(o)) + '</button>';
        }).join('') + '</div>';
    if (answered)
        body += '<p class="wrappedQuizResult">' + wrappedEscapeHtml(wrappedQuizResultText(options, answer)) + '</p>';
    return wrappedRenderWideLayout(wrappedRenderGlyphHtml('?'), body);
}

function wrappedRenderTopSongsSlideHtml(stats, view) {
    var tracks = (stats.topTracks || []).slice(0, 5);
    var first = tracks[0];
    var picture = first ? wrappedRenderPictureHtml('track', first.idSong, first.title, view.images) : wrappedRenderGlyphHtml('♪');
    var body = wrappedSlideHeading(4);
    if (!tracks.length)
        return wrappedRenderWideLayout(picture, body + '<p class="wrappedSlideMuted">' + wrappedEscapeHtml(wrappedT('Nothing to show')) + '</p>');
    body += '<ol class="wrappedSlideList">' + tracks.map(function (t, i) {
        return '<li><span class="wrappedSlideRank">' + (i + 1) + '</span><span class="wrappedSlideItemText">' +
            '<span class="wrappedSlideItem">' + wrappedEscapeHtml(wrappedOrUnknown(t.title)) + '</span>' +
            '<span class="wrappedSlideMuted">' + wrappedEscapeHtml(wrappedOrUnknown(t.artist) + ' · ' + wrappedPlaysText(t.plays)) + '</span></span></li>';
    }).join('') + '</ol>';
    return wrappedRenderWideLayout(picture, body);
}

function wrappedRenderPosterList(title, names) {
    var items = names.length ? names.map(function (n) {
        return '<li>' + wrappedEscapeHtml(wrappedOrUnknown(n)) + '</li>';
    }).join('') : '<li>' + wrappedEscapeHtml(wrappedT('None')) + '</li>';
    return '<div class="wrappedPosterColumn"><h4 class="wrappedPosterHeading">' + wrappedEscapeHtml(title) + '</h4>' +
        '<ol class="wrappedPosterList">' + items + '</ol></div>';
}

function wrappedRenderPosterSlideHtml(stats) {
    var artists = (stats.topArtists || []).slice(0, 5).map(function (a) { return a.name; });
    var songs = (stats.topTracks || []).slice(0, 5).map(function (t) { return t.title; });
    var genre = (stats.topGenres || [])[0];
    var streak = stats.longestStreak;
    var facts = [
        [wrappedT('Minutes'), wrappedFormatNumber(stats.totals && stats.totals.minutes)],
        [wrappedT('Top genre'), genre ? wrappedOrUnknown(genre.name) : wrappedT('None')],
        [wrappedT('Longest streak'), streak ? wrappedPlural(streak.days, '1 day', '%s days') : wrappedT('None')]
    ];
    return '<div class="wrappedSlideBody wrappedPoster">' +
        '<h3 class="wrappedSlideTitle">' + wrappedEscapeHtml(wrappedFormat(wrappedT('Your %s Wrapped'), [stats.year])) + '</h3>' +
        '<div class="wrappedPosterColumns">' +
        wrappedRenderPosterList(wrappedT('Top artists'), artists) +
        wrappedRenderPosterList(wrappedT('Top songs'), songs) +
        '</div><dl class="wrappedPosterFacts">' + facts.map(function (f) {
            return '<div><dt>' + wrappedEscapeHtml(f[0]) + '</dt><dd>' + wrappedEscapeHtml(f[1]) + '</dd></div>';
        }).join('') + '</dl></div>';
}

// The key number (and its caption) of a narrow preview. Never reveals the quiz answer.
function wrappedSlidePreview(stats, index) {
    var dash = '–';
    var totals = stats.totals || {};
    switch (wrappedWrapIndex(index)) {
        case 0:
            return { key: wrappedFormatNumber(totals.artists), caption: wrappedT('artists in the running') };
        case 1: {
            var artist = (stats.topArtists || [])[0];
            return { key: artist ? wrappedFormatNumber(artist.plays) : dash, caption: wrappedT('plays for your #1 artist') };
        }
        case 2:
            return { key: wrappedFormatNumber(totals.minutes), caption: wrappedT('minutes of music') };
        case 3:
            return { key: '?', caption: wrappedT('Guess your top song') };
        case 4: {
            var track = (stats.topTracks || [])[0];
            return { key: track ? wrappedFormatNumber(track.plays) : dash, caption: wrappedT('plays for your #1 song') };
        }
        default:
            return { key: String(stats.year), caption: wrappedT('Your year on one poster') };
    }
}

// One slide. wide = the current slide (picture + full content), otherwise a narrow preview (label + key number).
function wrappedRenderSlideHtml(stats, index, wide, view) {
    if (!wrappedHasPlays(stats))
        return '';
    var i = wrappedWrapIndex(index);
    var v = view || {};
    var theme = wrappedSlideTheme(i);
    var open = '<div class="wrappedSlide ' + (wide ? 'wrappedSlideWide' : 'wrappedSlideNarrow') + '" role="group" aria-roledescription="' +
        wrappedEscapeHtml(wrappedT('slide')) + '" aria-label="' + wrappedEscapeHtml(wrappedSlideLabel(i)) + '" data-slide-index="' + i + '"' +
        (wide ? '' : ' data-wrapped-action="goto"') +
        ' style="--wrapped-bg: ' + theme.bg + '; --wrapped-fg: ' + theme.fg + '; --wrapped-muted: ' + theme.muted +
        '; --wrapped-accent: ' + theme.accent + '; background-color: ' + theme.bg + '; color: ' + theme.fg + '">';
    if (!wide) {
        var preview = wrappedSlidePreview(stats, i);
        return open + '<div class="wrappedSlideBody">' +
            '<div class="wrappedSlideLabel">' + wrappedEscapeHtml(wrappedSlideTitle(i)) + '</div>' +
            '<div class="wrappedSlideKey">' + wrappedEscapeHtml(preview.key) + '</div>' +
            '<div class="wrappedSlideMuted">' + wrappedEscapeHtml(preview.caption) + '</div></div></div>';
    }
    var content;
    switch (i) {
        case 0: content = wrappedRenderRaceSlideHtml(stats, v); break;
        case 1: content = wrappedRenderTopArtistSlideHtml(stats, v); break;
        case 2: content = wrappedRenderMinutesSlideHtml(stats); break;
        case 3: content = wrappedRenderQuizSlideHtml(stats, v); break;
        case 4: content = wrappedRenderTopSongsSlideHtml(stats, v); break;
        default: content = wrappedRenderPosterSlideHtml(stats); break;
    }
    return open + content + '</div>';
}

// The three slides on screen.
function wrappedRenderSlideTrackHtml(stats, currentIndex, view) {
    return wrappedVisibleSlides(currentIndex).map(function (index, position) {
        return wrappedRenderSlideHtml(stats, index, position === 0, view);
    }).join('');
}

// Previous / dots / next / Pause-Play.
function wrappedRenderSlideControlsHtml(currentIndex, playing) {
    var c = wrappedWrapIndex(currentIndex);
    var dots = '';
    for (var i = 0; i < WRAPPED_SLIDE_COUNT; i++) {
        dots += '<button type="button" class="wrappedDot" data-wrapped-action="goto" data-slide-index="' + i +
            '" data-wrapped-focus="dot-' + i + '" aria-label="' + wrappedEscapeHtml(wrappedFormat(wrappedT('Slide %s'), [wrappedSlideLabel(i)])) + '"' +
            (i === c ? ' aria-current="true"' : '') + '></button>';
    }
    return '<button type="button" class="wrappedControlButton" data-wrapped-action="prev" data-wrapped-focus="prev">' +
        wrappedEscapeHtml(wrappedT('Previous')) + '</button>' +
        '<div class="wrappedDots" role="group" aria-label="' + wrappedEscapeHtml(wrappedT('Slides')) + '">' + dots + '</div>' +
        '<button type="button" class="wrappedControlButton" data-wrapped-action="next" data-wrapped-focus="next">' +
        wrappedEscapeHtml(wrappedT('Next')) + '</button>' +
        '<button type="button" class="wrappedControlButton wrappedToggle" data-wrapped-action="toggle" data-wrapped-focus="toggle">' +
        wrappedEscapeHtml(playing ? wrappedT('Pause') : wrappedT('Play')) + '</button>';
}

// The carousel: slide row + controls. Returns '' when there is nothing to show.
function wrappedRenderSlidesHtml(stats, currentIndex, view) {
    if (!wrappedHasPlays(stats))
        return '';
    var v = view || {};
    return '<div class="wrappedCarousel" role="region" aria-roledescription="' + wrappedEscapeHtml(wrappedT('carousel')) + '" aria-label="' +
        wrappedEscapeHtml(wrappedFormat(wrappedT('Your %s story'), [stats.year])) + '" tabindex="0" data-wrapped-focus="row">' +
        '<div class="wrappedSlideTrack" data-wrapped-part="track">' + wrappedRenderSlideTrackHtml(stats, currentIndex, v) + '</div>' +
        '<div class="wrappedControls" data-wrapped-part="controls">' + wrappedRenderSlideControlsHtml(currentIndex, v.playing !== false) + '</div>' +
        '</div>';
}

// The whole page: title, story slides, cards. The empty-year message when there are no plays.
function wrappedRenderPageHtml(stats, currentIndex, view) {
    return wrappedRenderNoStatsHtml(stats) ||
        ('<h2 class="wrappedTitle">' + wrappedEscapeHtml(wrappedPageTitleText(stats)) + '</h2>' +
            wrappedRenderSlidesHtml(stats, currentIndex, view) + wrappedRenderCardsHtml(stats));
}

// Plain text (set with textContent): "Calculated <local time> · <n> plays read in <ms> ms" or "... · from cache".
function wrappedRenderFooterText(stats, fromCache) {
    if (!stats)
        return '';
    var meta = stats.meta || {};
    var text = wrappedFormat(wrappedT('Calculated %s'), [wrappedFormatTimestamp(stats.computedAt)]);
    if (fromCache)
        return text + ' · ' + wrappedT('from cache');
    var read = wrappedFormat(wrappedT('%s read'), [wrappedPlaysText(meta.rowCount)]);
    if (typeof meta.queryMs === 'number')
        read = wrappedFormat(wrappedT('%s read in %s ms'), [wrappedPlaysText(meta.rowCount), wrappedFormatNumber(meta.queryMs)]);
    return text + ' · ' + read;
}

// ---------------------------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------------------------

function init(params) {
    var wnd = this;
    wnd.resizeable = true;
    wnd.noAutoSize = true; // fixed default size from data-defaultSize, like the Statistics dialog
    wnd.title = (params && params.title) || wrappedT('Wrapped');

    var UI = getAllUIElements();
    var reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var state = {
        years: [], year: null, requestId: 0,
        stats: null, current: 0, playing: !reducedMotion,
        raceMonth: 11, raceRunning: false, quiz: null,
        images: {}, pending: {},
        autoTimer: null, raceTimer: null
    };

    // Polite live region for status changes and manual slide changes (created here so the HTML shell stays minimal).
    var live = document.createElement('div');
    live.className = 'wrappedSrOnly';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    UI.wrappedContent.parentNode.insertBefore(live, UI.wrappedContent);

    function announce(text) {
        live.textContent = text || '';
    }

    // The Year dropdown's text box gets the label's name.
    function nameYearInput() {
        var input = UI.cbYear && UI.cbYear.querySelector && UI.cbYear.querySelector('input, select');
        if (input)
            input.setAttribute('aria-label', wrappedT('Year'));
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
        return state.current === WRAPPED_SLIDE_QUIZ && state.quiz && state.quiz.options.length >= 2 && state.quiz.answer < 0;
    }

    // Moves on after `delay` ms while playing; never while the quiz waits for an answer or the race still runs.
    function scheduleAuto(delay) {
        cancel(state.autoTimer);
        state.autoTimer = null;
        if (!state.playing || !state.stats || quizPending() || state.raceRunning)
            return;
        // The story ends on its last slide: the slideshow stops there instead of starting over.
        if (state.current === WRAPPED_SLIDE_COUNT - 1) {
            state.playing = false;
            renderControls();
            return;
        }
        state.autoTimer = later(function () {
            state.autoTimer = null;
            goTo(state.current + 1, false);
        }, delay || WRAPPED_AUTO_ADVANCE_MS);
    }

    function scheduleRaceStep() {
        cancel(state.raceTimer);
        state.raceTimer = later(raceStep, WRAPPED_RACE_STEP_MS + (state.raceMonth === 0 ? WRAPPED_RACE_START_DELAY_MS : 0));
    }

    function raceStep() {
        state.raceTimer = null;
        if (!state.raceRunning || state.current !== WRAPPED_SLIDE_RACE)
            return;
        state.raceMonth = Math.min(11, state.raceMonth + 1);
        if (state.raceMonth >= 11)
            state.raceRunning = false;
        updateRaceFrame();
        if (state.raceRunning)
            scheduleRaceStep();
        else
            scheduleAuto(WRAPPED_RACE_HOLD_MS);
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
        return UI.wrappedContent.querySelector('[data-wrapped-part="' + name + '"]');
    }

    // Replaces a part's HTML and puts the keyboard focus back on the same control.
    function renderPart(name, html) {
        var el = part(name);
        if (!el)
            return;
        var active = document.activeElement;
        var focusKey = (active && el.contains(active) && active.getAttribute) ? active.getAttribute('data-wrapped-focus') : null;
        el.innerHTML = html;
        if (focusKey) {
            var again = el.querySelector('[data-wrapped-focus="' + focusKey + '"]');
            var target = again || UI.wrappedContent.querySelector('[data-wrapped-focus="row"]');
            if (target)
                target.focus();
        }
    }

    function renderTrack() {
        renderPart('track', wrappedRenderSlideTrackHtml(state.stats, state.current, view()));
        fillPictures();
    }

    function renderControls() {
        renderPart('controls', wrappedRenderSlideControlsHtml(state.current, state.playing));
    }

    // Moves the race bars of the wide race slide to state.raceMonth (no re-render, so the bars glide).
    function updateRaceFrame() {
        var rows = part('track') && part('track').querySelector('[data-race-part="rows"]');
        if (!rows || !state.stats)
            return;
        var layout = wrappedRaceLayout(state.stats, state.raceMonth);
        Array.prototype.forEach.call(rows.querySelectorAll('[data-race-index]'), function (row) {
            var entry = layout[Number(row.getAttribute('data-race-index'))];
            if (!entry)
                return;
            row.style.transform = 'translateY(' + (entry.rank * 100) + '%)';
            var bar = row.querySelector('.wrappedRaceBar');
            if (bar)
                bar.style.width = entry.pct + '%';
            var plays = row.querySelector('.wrappedRacePlays');
            if (plays)
                plays.textContent = wrappedFormatNumber(entry.plays);
        });
        var track = part('track');
        var month = track.querySelector('[data-race-part="month"]');
        if (month)
            month.textContent = wrappedMonthName(state.raceMonth + 1);
        var list = track.querySelector('[data-race-part="list"]');
        if (list)
            list.innerHTML = wrappedRenderRaceListHtml(state.stats, state.raceMonth);
        var progress = track.querySelector('[data-race-part="progress"]');
        if (progress)
            progress.style.width = Math.round((state.raceMonth + 1) / 12 * 100) + '%';
        var slot = track.querySelector('[data-race-part="pic"]');
        var leader = wrappedRaceLeader(state.stats, state.raceMonth);
        if (slot && slot.getAttribute('data-race-leader') !== String(leader).toLowerCase()) {
            slot.setAttribute('data-race-leader', String(leader).toLowerCase());
            slot.innerHTML = wrappedRenderPictureHtml('artist', leader, leader, state.images);
            fillPictures();
        }
    }

    // --- pictures: the initial letter shows at once; images fill in when the helper answers ---
    function applyPicture(key) {
        var url = state.images[key];
        if (!url)
            return;
        Array.prototype.forEach.call(UI.wrappedContent.querySelectorAll('.wrappedPic[data-pic-key]'), function (pic) {
            if (pic.getAttribute('data-pic-key') !== key || pic.querySelector('img'))
                return;
            var img = document.createElement('img');
            img.alt = '';
            window.localListen(img, 'error', function () {
                if (img.parentNode)
                    img.parentNode.removeChild(img);
            });
            img.src = url;
            pic.appendChild(img);
        });
    }

    function requestPicture(kind, ref, key) {
        if (Object.prototype.hasOwnProperty.call(state.images, key)) {
            applyPicture(key);
            return;
        }
        if (state.pending[key])
            return;
        var lookup = (kind === 'artist') ? (typeof wrappedArtistImage === 'function' ? wrappedArtistImage : null)
            : (typeof wrappedTrackImage === 'function' ? wrappedTrackImage : null);
        if (!lookup) {
            state.images[key] = '';
            return;
        }
        state.pending[key] = true;
        var requestId = state.requestId;
        var pending = state.pending;
        var images = state.images;
        var work = Promise.resolve().then(function () {
            return lookup(kind === 'track' ? Number(ref) : String(ref), WRAPPED_PICTURE_SIZE);
        });
        var done = function (url) {
            delete pending[key];
            // Ignore answers for another year (or a recalculation) and answers after the dialog closed.
            if (window._cleanUpCalled || requestId !== state.requestId || images !== state.images)
                return;
            images[key] = (typeof url === 'string') ? url : '';
            applyPicture(key);
        };
        window.localPromise(work).then(done, function () { done(''); });
    }

    function fillPictures() {
        Array.prototype.forEach.call(UI.wrappedContent.querySelectorAll('.wrappedPic[data-pic-key]'), function (pic) {
            requestPicture(pic.getAttribute('data-pic-kind'), pic.getAttribute('data-pic-ref'), pic.getAttribute('data-pic-key'));
        });
    }

    // --- slides ---
    // Sets the slide state; the race animates only while playing and motion is welcome.
    function setSlide(index) {
        stopTimers();
        state.current = wrappedWrapIndex(index);
        var animate = state.current === WRAPPED_SLIDE_RACE && state.playing && !reducedMotion;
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
            announce(wrappedFormat(wrappedT('Slide %s'), [wrappedSlideLabel(state.current)]));
    }

    function togglePlaying() {
        state.playing = !state.playing;
        if (!state.playing) {
            stopTimers();
            state.raceRunning = false;
        } else if (state.current === WRAPPED_SLIDE_COUNT - 1) {
            goTo(0, false); // Play at the end starts the story again from the race
        } else if (state.current === WRAPPED_SLIDE_RACE && state.raceMonth < 11 && !reducedMotion) {
            state.raceRunning = true;
            scheduleRaceStep();
        } else {
            scheduleAuto();
        }
        renderControls();
        announce(state.playing ? wrappedT('Slideshow playing') : wrappedT('Slideshow paused'));
    }

    function answerQuiz(index) {
        if (!state.quiz || state.quiz.answer >= 0 || !(index >= 0 && index < state.quiz.options.length))
            return;
        state.quiz.answer = index;
        renderTrack();
        announce(wrappedQuizResultText(state.quiz.options, index));
        scheduleAuto();
    }

    function showStats(stats) {
        stopTimers();
        state.stats = stats;
        state.images = {};
        state.pending = {};
        state.quiz = { options: wrappedQuizOptions(stats, Math.random), answer: -1 };
        setSlide(0);
        UI.wrappedContent.innerHTML = wrappedRenderPageHtml(stats, 0, view());
        UI.wrappedContent.scrollTop = 0;
        if (!part('track')) {
            state.stats = null; // empty year: no slides, no timers
            return;
        }
        wrappedPictureRequests(stats).forEach(function (r) {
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
    window.localListen(UI.wrappedContent, 'click', function (e) {
        var target = e.target && e.target.closest ? e.target.closest('[data-wrapped-action]') : null;
        if (!target || !UI.wrappedContent.contains(target) || !state.stats)
            return;
        var action = target.getAttribute('data-wrapped-action');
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
        else if (action === 'replay' && state.current === WRAPPED_SLIDE_RACE)
            startRace();
        else if (action === 'toplists') {
            var show = target.getAttribute('aria-expanded') !== 'true';
            target.getAttribute('aria-controls').split(' ').forEach(function (id) {
                var el = UI.wrappedContent.querySelector('#' + id);
                if (el)
                    el.hidden = !show;
            });
            target.setAttribute('aria-expanded', String(show));
            target.textContent = show ? wrappedT('Hide your top lists') : wrappedT('Show your top lists');
        }
    });

    window.localListen(UI.wrappedContent, 'keydown', function (e) {
        if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || !state.stats)
            return;
        var carousel = e.target && e.target.closest ? e.target.closest('.wrappedCarousel') : null;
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
        UI.wrappedContent.innerHTML = wrappedRenderErrorHtml(err);
        UI.lblFooter.textContent = '';
        announce(wrappedT('Could not calculate the statistics.'));
    }

    // Shows the stats of one year; force = true recalculates from the database.
    function showYear(year, force) {
        var requestId = ++state.requestId;
        var requestNow = wrappedNow();
        state.year = year;
        clearSlides();
        setRecalculateEnabled(false);
        UI.lblFooter.textContent = '';

        // Not yet December: tease, without touching the database.
        if (!wrappedIsYearAvailable(year, requestNow)) {
            var daysToGo = wrappedDaysUntilAvailable(year, requestNow);
            UI.wrappedContent.innerHTML = wrappedRenderTeaserHtml(year, daysToGo);
            announce(wrappedCountdownText(daysToGo));
            return;
        }
        UI.wrappedContent.innerHTML = wrappedRenderLoadingHtml(year);
        announce(wrappedLoadingText(year));

        var work = Promise.resolve().then(function () {
            return wrappedGetYearStats(year, { force: !!force, now: requestNow });
        });
        window.localPromise(work).then(function (stats) {
            if (isStale(requestId))
                return;
            showStats(stats);
            UI.lblFooter.textContent = wrappedRenderFooterText(stats, wrappedIsFromCache(stats, requestNow));
            announce(wrappedHasPlays(stats) ? wrappedFormat(wrappedT('Your %s in music is ready.'), [year])
                : wrappedFormat(wrappedT('No plays recorded in %s'), [year]));
            setRecalculateEnabled(true);
        }, function (err) {
            if (isStale(requestId))
                return;
            console.error('Wrapped: loading ' + year + ' failed', err);
            showError(err);
            setRecalculateEnabled(true);
        });
    }

    nameYearInput();
    setRecalculateEnabled(false);
    UI.wrappedContent.innerHTML = wrappedRenderMessageHtml(wrappedT('Loading...'));

    window.localListen(UI.btnRecalculate, 'click', function () {
        if (state.year !== null && !UI.btnRecalculate.controlClass.disabled)
            showYear(state.year, true);
    });

    var rangeWork = Promise.resolve().then(function () {
        return wrappedGetYearRange();
    });
    window.localPromise(rangeWork).then(function (range) {
        if (window._cleanUpCalled)
            return;
        var options = wrappedYearOptions(range, wrappedNow().getFullYear());
        if (!options.years.length) {
            var text = wrappedT('No plays recorded yet. Play some music and come back later.');
            UI.wrappedContent.innerHTML = wrappedRenderMessageHtml(text);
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

        showYear(options.selected, false);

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
        console.error('Wrapped: reading the play history range failed', err);
        showError(err);
    });
}
