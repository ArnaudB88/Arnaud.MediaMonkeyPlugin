// Wrapped: year-in-review dialog.
// Read-only: it only displays the stats object produced by the helpers (see helpers/wrappedCache.js).
//
// Everything above init() is a pure function (no DOM access, no `app` calls) so it can be unit-tested.
// Only init() touches the dialog.

// Load the helpers the way MediaMonkey loads addon scripts: requirejs() resolves paths against the
// virtual app root, where the addon's helpers/ folder is mirrored. The scripts are evaluated in the
// global scope, so their top-level functions become callable from here.
// Order matters: wrappedStats.js, wrappedData.js, wrappedCache.js.
if (typeof requirejs === 'function') {
    requirejs('helpers/wrappedStats');
    requirejs('helpers/wrappedData');
    requirejs('helpers/wrappedCache');
}

var WRAPPED_MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
var WRAPPED_MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var WRAPPED_WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ---------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------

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

// Years offered in the picker, newest first, and the one to select:
// the current year when it has plays, otherwise the most recent year with plays.
// range: { firstYear, lastYear } or null. Years are clamped to 1900..2999 (the range the query accepts).
function wrappedYearOptions(range, currentYear) {
    var none = { years: [], selected: null };
    if (!range)
        return none;
    var first = Math.max(1900, Math.floor(Number(range.firstYear)));
    var last = Math.min(2999, Math.floor(Number(range.lastYear)));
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

function wrappedRenderMessageHtml(text) {
    return '<div class="wrappedMessage">' + wrappedEscapeHtml(text) + '</div>';
}

function wrappedRenderLoadingHtml(year) {
    return wrappedRenderMessageHtml(wrappedFormat(wrappedT('Calculating your %s in music...'), [year]));
}

function wrappedRenderErrorHtml(err) {
    var detail = (err && err.message) ? err.message : String(err);
    return '<div class="wrappedError"><b>' + wrappedEscapeHtml(wrappedT('Could not calculate the statistics.')) + '</b><br>' +
        wrappedEscapeHtml(detail) + '</div>';
}

function wrappedRenderCard(title, bodyHtml, extraClass) {
    return '<div class="wrappedCard' + (extraClass ? ' ' + extraClass : '') + '">' +
        '<div class="wrappedCardTitle">' + wrappedEscapeHtml(title) + '</div>' + bodyHtml + '</div>';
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
function wrappedRenderMonthlyHtml(monthly) {
    var values = [];
    for (var i = 0; i < 12; i++)
        values.push(Number(monthly && monthly[i]) || 0);
    var max = Math.max.apply(null, values);
    var body = '<div class="wrappedMonths">' + values.map(function (value, index) {
        var pct = (max > 0) ? Math.round(value / max * 100) : 0;
        var tip = wrappedMonthName(index + 1) + ': ' + wrappedPlaysText(value);
        return '<div class="wrappedMonth" data-tip="' + wrappedEscapeHtml(tip) + '" title="' + wrappedEscapeHtml(tip) + '">' +
            '<div class="wrappedBarTrack"><div class="wrappedBar textHighlight" style="height: ' + pct + '%"></div></div>' +
            '<div class="wrappedMonthLabel">' + wrappedEscapeHtml(wrappedT(WRAPPED_MONTH_SHORT_NAMES[index])) + '</div></div>';
    }).join('') + '</div>';
    return wrappedRenderCard(wrappedT('Plays per month'), body);
}

function wrappedRenderHighlightsHtml(stats) {
    var none = wrappedT('None');
    var rows = [];

    var month = stats.busiestMonth;
    rows.push([wrappedT('Busiest month'), month ? wrappedMonthName(month.month) + ' · ' + wrappedPlaysText(month.plays) : none]);

    var weekday = stats.busiestWeekday;
    rows.push([wrappedT('Busiest weekday'), weekday ? wrappedWeekdayName(weekday.weekday) + ' · ' + wrappedPlaysText(weekday.plays) : none]);

    var streak = stats.longestStreak;
    rows.push([wrappedT('Longest streak'), streak ?
        wrappedPlural(streak.days, '1 day', '%s days in a row') + ' (' + wrappedFormatDayKey(streak.from) +
        (streak.from !== streak.to ? ' – ' + wrappedFormatDayKey(streak.to) : '') + ')' : none]);

    // onRepeat is set whenever there is a play; one play of a song on a day is not "on repeat", so hide it then.
    var repeat = stats.onRepeat;
    if (repeat && Number(repeat.plays) >= 2) {
        rows.push([wrappedT('On repeat'),
            wrappedOrUnknown(repeat.title) + ' — ' + wrappedOrUnknown(repeat.artist) + ' · ' +
            wrappedFormat(wrappedT('%s on %s'), [wrappedPlaysText(repeat.plays), wrappedFormatDayKey(repeat.date)])]);
    }

    var fresh = stats.newThisYear || { tracks: 0, plays: 0 };
    rows.push([wrappedT('New this year'),
        wrappedPlural(fresh.tracks, '1 track added', '%s tracks added') + ' · ' + wrappedPlaysText(fresh.plays)]);

    var body = rows.map(function (r) {
        return '<div class="wrappedRow"><div class="wrappedRowLabel">' + wrappedEscapeHtml(r[0]) + '</div>' +
            '<div class="wrappedRowValue">' + wrappedEscapeHtml(r[1]) + '</div></div>';
    }).join('');
    return wrappedRenderCard(wrappedT('Highlights'), body);
}

// The whole page for one stats object (see the stats shape in helpers/wrappedStats.js).
// Every text from the library is escaped. Returns the empty-year message when there are no plays.
function wrappedRenderStatsHtml(stats) {
    if (!stats || !stats.totals)
        return wrappedRenderMessageHtml(wrappedT('No statistics available.'));
    if (!Number(stats.totals.plays))
        return wrappedRenderMessageHtml(wrappedFormat(wrappedT('No plays recorded in %s'), [stats.year]));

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

    return '<div class="wrappedTitle">' + wrappedEscapeHtml(wrappedFormat(wrappedT('Your %s in music'), [stats.year])) + '</div>' +
        wrappedRenderTotalsHtml(stats.totals) +
        '<div class="wrappedGrid">' +
        wrappedRenderTopList(wrappedT('Top artists'), artists) +
        wrappedRenderTopList(wrappedT('Top tracks'), tracks) +
        wrappedRenderTopList(wrappedT('Top albums'), albums) +
        wrappedRenderTopList(wrappedT('Top genres'), genres) +
        '</div>' +
        wrappedRenderMonthlyHtml(stats.monthly) +
        wrappedRenderHighlightsHtml(stats);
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
    var state = { years: [], year: null, requestId: 0 };

    function isStale(requestId) {
        return window._cleanUpCalled || requestId !== state.requestId;
    }

    function setRecalculateEnabled(enabled) {
        UI.btnRecalculate.controlClass.disabled = !enabled;
    }

    function showError(err) {
        UI.wrappedContent.innerHTML = wrappedRenderErrorHtml(err);
        UI.lblFooter.textContent = '';
    }

    // Shows the stats of one year; force = true recalculates from the database.
    function showYear(year, force) {
        var requestId = ++state.requestId;
        var requestNow = new Date();
        state.year = year;
        setRecalculateEnabled(false);
        UI.wrappedContent.innerHTML = wrappedRenderLoadingHtml(year);
        UI.lblFooter.textContent = '';

        var work = Promise.resolve().then(function () {
            return wrappedGetYearStats(year, { force: !!force, now: requestNow });
        });
        window.localPromise(work).then(function (stats) {
            if (isStale(requestId))
                return;
            UI.wrappedContent.innerHTML = wrappedRenderStatsHtml(stats);
            UI.wrappedContent.scrollTop = 0;
            UI.lblFooter.textContent = wrappedRenderFooterText(stats, wrappedIsFromCache(stats, requestNow));
            setRecalculateEnabled(true);
        }, function (err) {
            if (isStale(requestId))
                return;
            console.error('Wrapped: loading ' + year + ' failed', err);
            showError(err);
            setRecalculateEnabled(true);
        });
    }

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
        var options = wrappedYearOptions(range, new Date().getFullYear());
        if (!options.years.length) {
            UI.wrappedContent.innerHTML = wrappedRenderMessageHtml(wrappedT('No plays recorded yet. Play some music and come back later.'));
            return;
        }
        state.years = options.years;

        var list = newStringList();
        options.years.forEach(function (y) {
            list.add(String(y));
        });
        UI.cbYear.controlClass.dataSource = list;
        UI.cbYear.controlClass.focusedIndex = options.years.indexOf(options.selected);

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
