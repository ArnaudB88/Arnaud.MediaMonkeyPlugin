'use strict';

// The pure (DOM-free) functions of the Music Recap dialog. Outside MediaMonkey `requirejs` and `_` are absent,
// so the script only declares its functions.
const { loadRecap } = require('./recapLoader');

const ctx = loadRecap(['dialogs/dlgRecap.js']);

// A v4 stats object (see the contract in helpers/recapStats.js).
function sampleStats(overrides = {}) {
  const tracks = Array.from({ length: 10 }, (_, i) => ({
    idSong: 100 + i, idAlbum: 200 + i, title: `Song ${i + 1}`, artist: `Artist ${(i % 3) + 1}`, plays: 50 - i * 3,
  }));
  return {
    schemaVersion: 4, year: 2026, computedAt: '2026-12-03T10:00:00.000Z',
    totals: { plays: 840, minutes: 2930, tracks: 120, artists: 31, albums: 18 },
    topArtists: [
      { name: 'Adele', plays: 41, minutes: 160, days: 12 },
      { name: 'Muse', plays: 39, minutes: 150, days: 9 },
      { name: 'Björk', plays: 20, minutes: 70, days: 4 },
    ],
    topTracks: tracks.slice(0, 5),
    topAlbums: [{ idAlbum: 200, album: '25', artist: 'Adele', plays: 22 }],
    topGenres: [{ name: 'Pop', plays: 300 }],
    quizTracks: tracks.map(({ idSong, title, artist, plays }) => ({ idSong, title, artist, plays })),
    race: {
      artists: [
        { name: 'Adele', monthly: [1, 2, 3, 10, 15, 20, 25, 30, 33, 36, 39, 41] },
        { name: 'Muse', monthly: [5, 8, 9, 10, 12, 18, 22, 28, 30, 35, 37, 39] },
        { name: 'Björk', monthly: [0, 0, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20] },
      ],
    },
    monthly: [50, 60, 70, 65, 72, 80, 76, 69, 71, 74, 77, 76],
    busiestMonth: { month: 6, plays: 80 }, busiestWeekday: { weekday: 5, plays: 150 },
    longestStreak: { days: 9, from: '2026-03-01', to: '2026-03-09' },
    onRepeat: { title: 'Song 1', artist: 'Artist 1', date: '2026-02-14', plays: 5 },
    newThisYear: { tracks: 14, plays: 90 },
    newcomers: {
      artists: 7, albums: 3,
      topArtists: [{ name: 'Fontaines', plays: 12, addedYear: 2026 }, { name: 'Wet Leg', plays: 8, addedYear: 2021 }],
      topAlbums: [{ idAlbum: 300, album: 'Romance', artist: 'Fontaines', plays: 10, addedYear: 2026 }],
    },
    meta: { rowCount: 840, queryMs: 12, fromCache: false },
    ...overrides,
  };
}

// A seeded generator returning 0..1, so shuffles are reproducible.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('recapYearOptions', () => {
  test('lists years newest first and selects the current year', () => {
    expect(ctx.recapYearOptions({ firstYear: 2023, lastYear: 2026 }, 2026)).toEqual({ years: [2026, 2025, 2024, 2023], selected: 2026 });
  });

  test('always offers the current year, even before its first play (it shows the teaser)', () => {
    expect(ctx.recapYearOptions({ firstYear: 2024, lastYear: 2025 }, 2026)).toEqual({ years: [2026, 2025, 2024], selected: 2026 });
  });

  test('ignores play dates in the future (a wrong PC clock): the list ends at the current year', () => {
    expect(ctx.recapYearOptions({ firstYear: 2024, lastYear: 2099 }, 2026)).toEqual({ years: [2026, 2025, 2024], selected: 2026 });
    expect(ctx.recapYearOptions({ firstYear: 2030, lastYear: 2031 }, 2026)).toEqual({ years: [], selected: null });
  });

  test('no play history at all gives no years', () => {
    expect(ctx.recapYearOptions(null, 2026)).toEqual({ years: [], selected: null });
  });
});

describe('recapNow', () => {
  test('returns the current date (the demo page overrides it)', () => {
    const before = Date.now();
    const now = ctx.recapNow().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});

describe('recapRenderTeaserHtml', () => {
  test('names the year and counts down to December 1st', () => {
    const html = ctx.recapRenderTeaserHtml(2026, 30);
    expect(html).toContain('2026 Music Recap');
    expect(html).toContain('30 days to go');
  });

  test('says "tomorrow" on November 30th', () => {
    expect(ctx.recapRenderTeaserHtml(2026, 1)).toContain('opens tomorrow');
  });
});

describe('recapRenderStatsHtml', () => {
  const base = {
    year: 2026, computedAt: '2026-12-03T10:00:00.000Z',
    totals: { plays: 3, minutes: 9, tracks: 2, artists: 1, albums: 1 },
    topArtists: [{ name: '<script>alert(1)</script>', plays: 3, minutes: 9 }],
    topTracks: [], topAlbums: [], topGenres: [], monthly: [3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    busiestMonth: { month: 1, plays: 3 }, busiestWeekday: { weekday: 4, plays: 3 },
    longestStreak: { days: 1, from: '2026-01-01', to: '2026-01-01' },
    onRepeat: { title: 'Loop', artist: 'A', date: '2026-01-01', plays: 1 },
    newThisYear: { tracks: 0, plays: 0 }, meta: { rowCount: 3, queryMs: 5, fromCache: false }
  };

  test('escapes library text', () => {
    const html = ctx.recapRenderStatsHtml(base);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  test('hides "On repeat" for a single play and shows it from two plays', () => {
    expect(ctx.recapRenderStatsHtml(base)).not.toContain('On repeat');
    expect(ctx.recapRenderStatsHtml({ ...base, onRepeat: { ...base.onRepeat, plays: 2 } })).toContain('On repeat');
    // Without the row, the reveal button only controls the top lists (no reference to a missing element).
    expect(ctx.recapRenderStatsHtml(base)).toContain('aria-controls="recapTopLists"');
  });

  test('a year without plays shows a message', () => {
    expect(ctx.recapRenderStatsHtml({ ...base, totals: { ...base.totals, plays: 0 } })).toContain('No plays recorded in 2026');
  });

  test('the top lists are hidden behind a collapsed "Show your top lists" button', () => {
    const html = ctx.recapRenderStatsHtml(sampleStats());
    expect(html).toMatch(/<button type="button" class="recapRevealButton" data-recap-action="toplists" aria-expanded="false" aria-controls="recapTopLists recapOnRepeat">Show your top lists<\/button>/);
    expect(html).toMatch(/<div class="recapRow" id="recapOnRepeat" hidden><div class="recapRowLabel">On repeat</);
    expect(html).toMatch(/<div class="recapGrid" id="recapTopLists" hidden>/);
    expect(html.indexOf('Top artists')).toBeGreaterThan(html.indexOf('id="recapTopLists"'));
  });

  test('card titles are real headings and no text uses opacity', () => {
    const html = ctx.recapRenderStatsHtml(sampleStats());
    expect(html).toMatch(/<h2 class="recapTitle">Your 2026 in music<\/h2>/);
    expect(html).toMatch(/<h3 class="recapCardTitle">Top artists<\/h3>/);
    expect(html).not.toMatch(/opacity/);
  });

  test('keeps the card detail lines (artists: plays · minutes, tracks: artist · plays, albums: artist · plays, genres: plays)', () => {
    const html = ctx.recapRenderStatsHtml(sampleStats());
    expect(html).toContain('41 plays · 160 min');
    expect(html).toContain('Artist 1 · 50 plays');
    expect(html).toContain('Adele · 22 plays');
    expect(html).toContain('300 plays');
  });

  test('newcomers: two lists behind the reveal button and a highlights row; none of it without earlier plays', () => {
    const html = ctx.recapRenderStatsHtml(sampleStats());
    const hidden = html.slice(html.indexOf('id="recapTopLists"'), html.indexOf('Plays per month'));
    expect(hidden).toContain('<h3 class="recapCardTitle">New artists</h3>');
    expect(hidden).toContain('Wet Leg<span class="recapDetail">8 plays · in your library since 2021</span>');
    expect(hidden).toContain('Romance<span class="recapDetail">Fontaines · 10 plays · added this year</span>');
    expect(html).toContain('<div class="recapRowLabel">Newcomers</div><div class="recapRowValue">7 new artists · 3 new albums</div>');
    const first = ctx.recapRenderStatsHtml(sampleStats({ newcomers: null }));
    expect(first).not.toContain('New artists');
    expect(first).not.toContain('Newcomers');
  });

  test('the monthly bars are hidden from screen readers and have a text alternative', () => {
    const html = ctx.recapRenderMonthlyHtml([500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(html).toContain('<div class="recapMonths" aria-hidden="true">');
    expect(html).toContain('<ul class="recapSrOnly"><li>January: 500 plays</li><li>February: 0 plays</li>');
    expect(html).toContain('<li>December: 1 play</li>');
  });

  test('each monthly bar has one tooltip: MediaMonkey\'s data-tip, no native title', () => {
    const html = ctx.recapRenderMonthlyHtml([500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(html).toContain('<div class="recapMonth" data-tip="January: 500 plays">');
    expect(html).not.toMatch(/\btitle=/);
  });
});

describe('RECAP_SLIDE_THEMES contrast (WCAG 2.2 AA)', () => {
  // Relative luminance and contrast ratio as defined by WCAG.
  function luminance(hex) {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  test('the formula matches known values', () => {
    expect(contrast('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });

  test('there is one theme per slide, as #RRGGBB colours', () => {
    expect(ctx.RECAP_SLIDE_THEMES).toHaveLength(7);
    for (const theme of ctx.RECAP_SLIDE_THEMES) {
      for (const key of ['bg', 'fg', 'muted', 'accent']) expect(theme[key]).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
    expect(new Set(ctx.RECAP_SLIDE_THEMES.map((t) => t.bg.toUpperCase())).size).toBe(7);
  });

  test.each([0, 1, 2, 3, 4, 5, 6])('slide %i: text reaches 4.5:1 and the accent 3:1 against the background', (i) => {
    const t = ctx.RECAP_SLIDE_THEMES[i];
    expect(contrast(t.fg, t.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.muted, t.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.accent, t.bg)).toBeGreaterThanOrEqual(3);
  });

  test('the "Show your top lists" button stands out on light and dark skins, with readable text', () => {
    const html = require('fs').readFileSync(require('path').join(__dirname, '../../Arnaud.MediaMonkeyPlugin.MusicRecap/dialogs/dlgRecap.html'), 'utf8');
    const rule = (selector) => new RegExp(selector.replace(/[.:]/g, '\\$&') + ' \\{([^}]*)\\}').exec(html)[1];
    const prop = (css, name) => new RegExp('(?:^|;)\\s*' + name + ':\\s*(#[0-9A-Fa-f]{6})').exec(css)[1];
    const text = prop(rule('.recapRevealButton'), 'color');
    for (const bg of [prop(rule('.recapRevealButton'), 'background-color'), prop(rule('.recapRevealButton:hover'), 'background-color')]) {
      expect(contrast(text, bg)).toBeGreaterThanOrEqual(4.5);      // its label
      expect(contrast(bg, '#FFFFFF')).toBeGreaterThanOrEqual(3);   // the button on a light skin
      expect(contrast(bg, '#202020')).toBeGreaterThanOrEqual(3);   // the button on a dark skin
    }
    const outline = /outline: 2px solid (#[0-9A-Fa-f]{6})/.exec(rule('.recapRevealButton:focus-visible'))[1];
    expect(contrast(outline, '#FFFFFF')).toBeGreaterThanOrEqual(3);
    expect(contrast(outline, '#202020')).toBeGreaterThanOrEqual(3);
  });
});

describe('recapQuizOptions', () => {
  test('always contains the #1 track, marked correct, once', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const options = ctx.recapQuizOptions(sampleStats(), seeded(seed));
      expect(options.filter((o) => o.correct)).toEqual([{ idSong: 100, title: 'Song 1', artist: 'Artist 1', plays: 50, correct: true }]);
    }
  });

  test('gives 4 distinct options taken from the top 10', () => {
    const stats = sampleStats({
      quizTracks: [...sampleStats().quizTracks, { idSong: 999, title: 'Rank 11', artist: 'X', plays: 1 }],
    });
    for (let seed = 1; seed <= 25; seed++) {
      const ids = ctx.recapQuizOptions(stats, seeded(seed)).map((o) => o.idSong);
      expect(ids).toHaveLength(4);
      expect(new Set(ids).size).toBe(4);
      for (const id of ids) {
        expect(id).toBeGreaterThanOrEqual(100);
        expect(id).toBeLessThanOrEqual(109);
      }
    }
  });

  test('is deterministic for an injected random function, and the order varies with it', () => {
    const a = ctx.recapQuizOptions(sampleStats(), seeded(7));
    const b = ctx.recapQuizOptions(sampleStats(), seeded(7));
    expect(a).toEqual(b);
    const orders = new Set();
    for (let seed = 1; seed <= 40; seed++) {
      const options = ctx.recapQuizOptions(sampleStats(), seeded(seed));
      orders.add(options.findIndex((o) => o.correct));
    }
    expect(orders.size).toBeGreaterThan(1); // the right answer is not always in the same place
  });

  test('random() = 0 picks ranks 2, 3, 4 and keeps a stable order', () => {
    const options = ctx.recapQuizOptions(sampleStats(), () => 0);
    expect(options.map((o) => o.idSong).sort()).toEqual([100, 101, 102, 103]);
  });

  test('a random function returning 1 (out of range) does not break it', () => {
    expect(ctx.recapQuizOptions(sampleStats(), () => 1)).toHaveLength(4);
  });

  test('with fewer tracks it offers what there is; below two tracks there is no quiz', () => {
    const quizTracks = sampleStats().quizTracks;
    expect(ctx.recapQuizOptions(sampleStats({ quizTracks: quizTracks.slice(0, 3) }), seeded(3))).toHaveLength(3);
    expect(ctx.recapQuizOptions(sampleStats({ quizTracks: quizTracks.slice(0, 2) }), seeded(3))).toHaveLength(2);
    expect(ctx.recapQuizOptions(sampleStats({ quizTracks: quizTracks.slice(0, 1), topTracks: [] }), seeded(3))).toEqual([]);
    expect(ctx.recapQuizOptions(sampleStats({ quizTracks: [], topTracks: [] }), seeded(3))).toEqual([]);
    expect(ctx.recapQuizOptions(null)).toEqual([]);
  });

  test('the result text names the #1 song with its plays', () => {
    const options = ctx.recapQuizOptions(sampleStats(), () => 0);
    const right = options.findIndex((o) => o.correct);
    const wrong = options.findIndex((o) => !o.correct);
    expect(ctx.recapQuizResultText(options, right)).toBe('Right! Your #1 song was Song 1 by Artist 1, with 50 plays.');
    expect(ctx.recapQuizResultText(options, wrong)).toBe('Not quite. Your #1 song was Song 1 by Artist 1, with 50 plays.');
    expect(ctx.recapQuizResultText(options, -1)).toBe('');
  });
});

describe('recapRaceFrame', () => {
  test('uses the cumulative plays of the given month (0 = January) and sorts best first', () => {
    expect(ctx.recapRaceFrame(sampleStats(), 0)).toEqual([
      { name: 'Muse', plays: 5 }, { name: 'Adele', plays: 1 }, { name: 'Björk', plays: 0 },
    ]);
    expect(ctx.recapRaceFrame(sampleStats(), 11)).toEqual([
      { name: 'Adele', plays: 41 }, { name: 'Muse', plays: 39 }, { name: 'Björk', plays: 20 },
    ]);
  });

  test('ties are ordered by name, case-insensitively', () => {
    // April: Adele 10, Muse 10; Björk 4.
    expect(ctx.recapRaceFrame(sampleStats(), 3).map((e) => e.name)).toEqual(['Adele', 'Muse', 'Björk']);
    const stats = sampleStats({ race: { artists: [{ name: 'zed', monthly: Array(12).fill(3) }, { name: 'Abba', monthly: Array(12).fill(3) }] } });
    expect(ctx.recapRaceFrame(stats, 5).map((e) => e.name)).toEqual(['Abba', 'zed']);
  });

  test('clamps the month and copes with missing data', () => {
    expect(ctx.recapRaceFrame(sampleStats(), 40)).toEqual(ctx.recapRaceFrame(sampleStats(), 11));
    expect(ctx.recapRaceFrame(sampleStats(), -3)).toEqual(ctx.recapRaceFrame(sampleStats(), 0));
    expect(ctx.recapRaceFrame(sampleStats({ race: undefined }), 5)).toEqual([]);
    expect(ctx.recapRaceFrame(sampleStats({ race: { artists: [{ name: 'A' }] } }), 5)).toEqual([{ name: 'A', plays: 0 }]);
    expect(ctx.recapRaceFrame(null, 5)).toEqual([]);
  });

  test('the layout keeps stats order and gives each artist its rank and bar length', () => {
    const layout = ctx.recapRaceLayout(sampleStats(), 0);
    expect(layout.map((e) => [e.name, e.rank, e.pct])).toEqual([['Adele', 1, 20], ['Muse', 0, 100], ['Björk', 2, 0]]);
  });

  test('the leader is the top of the frame, or the top artist before anybody played', () => {
    expect(ctx.recapRaceLeader(sampleStats(), 0)).toBe('Muse');
    expect(ctx.recapRaceLeader(sampleStats(), 11)).toBe('Adele');
    const silent = sampleStats({ race: { artists: [{ name: 'Muse', monthly: Array(12).fill(0) }] } });
    expect(ctx.recapRaceLeader(silent, 0)).toBe('Adele');
  });
});

describe('story slides', () => {
  const count = (html, re) => (html.match(re) || []).length;

  test('the carousel shows three slides (one wide, two narrow) and seven dots', () => {
    const html = ctx.recapRenderSlidesHtml(sampleStats(), 0, {});
    expect(html).toContain('role="region" aria-roledescription="carousel" aria-label="Your 2026 story"');
    expect(count(html, /role="group" aria-roledescription="slide"/g)).toBe(3);
    expect(count(html, /recapSlideWide/g)).toBe(1);
    expect(count(html, /recapSlideNarrow/g)).toBe(2);
    expect(count(html, /class="recapDot"/g)).toBe(7);
    expect(html).toContain('aria-label="1 of 7: Artist race"');
    expect(html).toContain('aria-label="2 of 7: Your top artist"');
    expect(html).toContain('aria-label="3 of 7: Minutes listened"');
    expect(html).toContain('>Pause</button>');
    expect(ctx.recapRenderSlidesHtml(sampleStats(), 0, { playing: false })).toContain('>Play</button>');
  });

  test('wraps around after the last slide', () => {
    expect(ctx.recapVisibleSlides(5)).toEqual([5, 6, 0]);
    expect(ctx.recapVisibleSlides(6)).toEqual([6, 0, 1]);
    expect(ctx.recapVisibleSlides(-1)).toEqual([6, 0, 1]);
    const html = ctx.recapRenderSlidesHtml(sampleStats(), 6, {});
    expect(html.indexOf('7 of 7: Your Music Recap poster')).toBeLessThan(html.indexOf('1 of 7: Artist race'));
    expect(html).toMatch(/data-slide-index="6" data-recap-focus="dot-6" aria-label="[^"]*" aria-current="true"/);
  });

  test('every slide renders wide and narrow with its title and theme', () => {
    const stats = sampleStats();
    for (let i = 0; i < ctx.RECAP_SLIDE_COUNT; i++) {
      const theme = ctx.RECAP_SLIDE_THEMES[i];
      const wide = ctx.recapRenderSlideHtml(stats, i, true, {});
      const narrow = ctx.recapRenderSlideHtml(stats, i, false, {});
      expect(wide).toContain('recapSlideWide');
      expect(wide).toContain(`background-color: ${theme.bg}; color: ${theme.fg}`);
      expect(narrow).toContain('recapSlideNarrow');
      expect(narrow).toContain('data-recap-action="goto"');
      expect(narrow).toContain('class="recapSlideKey"');
      expect(narrow).not.toContain('<img');
      expect(narrow).not.toContain('recapPic');
    }
  });

  test('the race shows the requested month, a text list and a Replay button', () => {
    const html = ctx.recapRenderSlideHtml(sampleStats(), 0, true, { raceMonth: 0 });
    expect(html).toContain('>January</div>');
    expect(html).toContain('<ol class="recapSrOnly" data-race-part="list"><li>Muse: 5 plays</li><li>Adele: 1 play</li><li>Björk: 0 plays</li></ol>');
    expect(html).toContain('data-recap-action="replay"');
    expect(html).toContain('data-pic-key="artist:muse"');
    expect(ctx.recapRenderSlideHtml(sampleStats(), 0, true, {})).toContain('>December</div>');
  });

  test('the top artist slide shows plays, minutes and days', () => {
    const html = ctx.recapRenderSlideHtml(sampleStats(), 1, true, {});
    expect(html).toContain('>Adele</p>');
    expect(html).toContain('41 plays · 160 minutes');
    expect(html).toContain('Played on 12 different days');
    expect(html).toContain('<div class="recapPic" aria-hidden="true" data-pic-kind="artist" data-pic-ref="Adele" data-pic-key="artist:adele"><span class="recapPicInitial">A</span></div>');
  });

  test('pictures render a fallback initial first and the image once known (decorative)', () => {
    const html = ctx.recapRenderSlideHtml(sampleStats(), 1, true, { images: { 'artist:adele': 'file:///a"b.jpg' } });
    expect(html).toContain('<img alt="" src="file:///a&quot;b.jpg">');
    expect(ctx.recapRenderSlideHtml(sampleStats(), 4, true, {})).toContain('data-pic-kind="track" data-pic-ref="100" data-pic-key="track:100"');
    expect(ctx.recapInitial('  (hed) p.e.')).toBe('H');
    expect(ctx.recapInitial('élan')).toBe('É');
    expect(ctx.recapInitial('')).toBe('♪');
  });

  test('the minutes slide converts to days', () => {
    const html = ctx.recapRenderSlideHtml(sampleStats(), 2, true, {});
    expect(html).toContain('about 2 days of music');
    expect(ctx.recapMinutesInWordsText(300)).toBe('about 5 hours of music');
    expect(ctx.recapMinutesInWordsText(20)).toBe('less than an hour of music');
  });

  test('the quiz asks, then reveals the right answer', () => {
    const options = ctx.recapQuizOptions(sampleStats(), seeded(5));
    const open = ctx.recapRenderSlideHtml(sampleStats(), 3, true, { quiz: { options, answer: -1 } });
    expect(open).toContain('Which song did you play most?');
    expect(count(open, /<button type="button" class="recapQuizOption" data-recap-action="quiz"/g)).toBe(4);
    expect(open).not.toContain('aria-disabled');
    const right = options.findIndex((o) => o.correct);
    const answered = ctx.recapRenderSlideHtml(sampleStats(), 3, true, { quiz: { options, answer: right } });
    expect(answered).toContain('recapQuizRight');
    expect(answered).toContain('✓ Song 1 — Artist 1');
    expect(answered).toContain('Right! Your #1 song was Song 1 by Artist 1, with 50 plays.');
    expect(count(answered, /aria-disabled="true"/g)).toBe(4);
  });

  test('the quiz preview never gives the answer away', () => {
    const narrow = ctx.recapRenderSlideHtml(sampleStats(), 3, false, {});
    expect(narrow).not.toContain('Song 1');
  });

  test('not enough tracks: the quiz says so', () => {
    const stats = sampleStats({ quizTracks: [], topTracks: [sampleStats().topTracks[0]] });
    expect(ctx.recapRenderSlideHtml(stats, 3, true, {})).toContain('Not enough plays for a quiz');
  });

  test('the top songs slide lists five tracks with the #1 album art', () => {
    const html = ctx.recapRenderSlideHtml(sampleStats(), 4, true, {});
    expect(count(html, /<li>/g)).toBe(5);
    expect(html).toContain('Artist 1 · 50 plays');
  });

  test('the newcomers slide shows the top new artist and the counts (no album list: no room next to a long name)', () => {
    const html = ctx.recapRenderSlideHtml(sampleStats(), 5, true, {});
    expect(html).toContain('6 of 7: Your newcomers');
    expect(html).toContain('<p class="recapSlideBig">Fontaines</p>');
    expect(html).toContain('12 plays · added this year');
    expect(html).toContain('7 new artists · 3 new albums');
    expect(html).not.toContain('<ol');
    expect(html).toContain('data-pic-key="artist:fontaines"');
    const preview = ctx.recapRenderSlideHtml(sampleStats(), 5, false, {});
    expect(preview).toContain('<div class="recapSlideKey">7</div>');
    expect(preview).toContain('artists heard for the first time');
  });

  test('the newcomers slide without new artists, and without earlier plays', () => {
    const none = sampleStats({ newcomers: { artists: 0, albums: 0, topArtists: [], topAlbums: [] } });
    const html = ctx.recapRenderSlideHtml(none, 5, true, {});
    expect(html).toContain('No new artists this year: you stayed loyal to your favourites.');
    expect(html).toContain('0 new artists · 0 new albums');
    expect(html).not.toContain('<ol');
    const albums = sampleStats({ newcomers: { ...sampleStats().newcomers, artists: 0, topArtists: [] } });
    expect(ctx.recapRenderSlideHtml(albums, 5, true, {})).toContain('<span class="recapSlideItem">Romance</span>');
    const first = sampleStats({ newcomers: null });
    expect(ctx.recapRenderSlideHtml(first, 5, true, {})).toContain('No earlier plays to compare with: every artist is new.');
    expect(ctx.recapRenderSlideHtml(first, 5, false, {})).toContain('<div class="recapSlideKey">–</div>');
    expect(ctx.recapRenderSlideHtml(first, 6, true, {})).not.toContain('Top newcomer');
  });

  test('added text: this year, since an earlier year, or nothing when unknown', () => {
    expect(ctx.recapNewcomerDetailText({ plays: 1, addedYear: 2026 }, 2026)).toBe('1 play · added this year');
    expect(ctx.recapNewcomerDetailText({ plays: 8, addedYear: 2021 }, 2026)).toBe('8 plays · in your library since 2021');
    expect(ctx.recapNewcomerDetailText({ plays: 8, addedYear: null }, 2026)).toBe('8 plays');
  });

  test('the poster sums up the year', () => {
    const html = ctx.recapRenderSlideHtml(sampleStats(), 6, true, {});
    expect(html).toContain('<dd>Fontaines</dd>');
    expect(html).toContain('Your 2026 Music Recap');
    expect(html).toContain('<li>Björk</li>');
    expect(html).toContain('<li>Song 5</li>');
    expect(html).not.toContain('<li>Song 6</li>');
    expect(html).toContain('<dd>Pop</dd>');
    expect(html).toContain('<dd>9 days</dd>');
    expect(html).toContain(`<dd>${(2930).toLocaleString()}</dd>`);
  });

  test('library text is escaped on every slide', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const stats = sampleStats({
      topArtists: [{ name: evil, plays: 3, minutes: 9, days: 1 }],
      topTracks: [{ idSong: 1, idAlbum: 0, title: evil, artist: evil, plays: 3 }],
      quizTracks: [{ idSong: 1, title: evil, artist: evil, plays: 3 }, { idSong: 2, title: evil, artist: '"q"', plays: 2 }],
      topGenres: [{ name: evil, plays: 3 }],
      race: { artists: [{ name: evil, monthly: Array(12).fill(3) }] },
    });
    for (let i = 0; i < ctx.RECAP_SLIDE_COUNT; i++) {
      for (const html of [ctx.recapRenderSlideHtml(stats, i, true, {}), ctx.recapRenderSlideHtml(stats, i, false, {})]) {
        expect(html).not.toContain('<img src=x');
      }
    }
    expect(ctx.recapRenderSlideHtml(stats, 0, true, {})).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  // Song tags are attacker-controlled (anyone can write HTML into an MP3 tag). Every string of the stats,
  // and every picture URL, goes through every renderer: a renderer that forgets recapEscapeHtml fails here.
  test('every string field is escaped in every renderer', () => {
    const evil = '"\'><img src=x onerror=alert(1)>';
    const deep = (v) => (typeof v === 'string' ? evil : Array.isArray(v) ? v.map(deep)
      : (v && typeof v === 'object') ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v);
    const stats = { ...deep(sampleStats()), year: 2026 };
    const images = {};
    ctx.recapPictureRequests(stats).forEach((r) => { images[r.key] = evil; });
    const view = { raceMonth: 11, playing: true, images, quiz: { options: ctx.recapQuizOptions(stats, seeded(1)), answer: 0 } };
    const html = [ctx.recapRenderPageHtml(stats, 0, view), ctx.recapRenderStatsHtml(stats)];
    for (let i = 0; i < ctx.RECAP_SLIDE_COUNT; i++)
      html.push(ctx.recapRenderSlideHtml(stats, i, true, view), ctx.recapRenderSlideHtml(stats, i, false, view));
    html.forEach((h) => {
      expect(h).not.toContain('<img src=x');
      expect(h).not.toMatch(/"'>/);
    });
    expect(html.join('')).toContain('&quot;&#39;&gt;&lt;img src=x onerror=alert(1)&gt;');
  });

  test('missing data does not break any slide', () => {
    const bare = { year: 2026, totals: { plays: 1 } };
    for (let i = 0; i < ctx.RECAP_SLIDE_COUNT; i++) {
      expect(() => ctx.recapRenderSlideHtml(bare, i, true, {})).not.toThrow();
      expect(() => ctx.recapRenderSlideHtml(bare, i, false, {})).not.toThrow();
    }
    expect(ctx.recapRenderSlideHtml(bare, 0, true, {})).toContain('No artist race this year.');
    expect(ctx.recapRenderSlideHtml(bare, 1, true, {})).toContain('Nothing to show');
    expect(ctx.recapRenderSlideHtml(bare, 3, true, {})).toContain('Not enough plays for a quiz');
    expect(() => ctx.recapRenderPageHtml(bare, 0, {})).not.toThrow();
  });

  test('no slides for an empty year; the page shows the message instead', () => {
    const empty = sampleStats({ totals: { plays: 0, minutes: 0, tracks: 0, artists: 0, albums: 0 } });
    expect(ctx.recapRenderSlidesHtml(empty, 0, {})).toBe('');
    expect(ctx.recapRenderPageHtml(empty, 0, {})).toContain('No plays recorded in 2026');
    expect(ctx.recapRenderPageHtml(null, 0, {})).toContain('No statistics available.');
  });

  test('the page puts the title first, then the slides, then the cards', () => {
    const html = ctx.recapRenderPageHtml(sampleStats(), 0, {});
    const title = html.indexOf('recapTitle');
    const carousel = html.indexOf('recapCarousel');
    const cards = html.indexOf('recapTotals');
    expect(title).toBeGreaterThanOrEqual(0);
    expect(title).toBeLessThan(carousel);
    expect(carousel).toBeLessThan(cards);
  });

  test('pictures requested: racing artists, the top artist and the #1 track, once each', () => {
    expect(ctx.recapPictureRequests(sampleStats()).map((r) => r.key)).toEqual(['artist:adele', 'artist:muse', 'artist:björk', 'track:100', 'artist:fontaines']);
    expect(ctx.recapPictureRequests(null)).toEqual([]);
  });
});
