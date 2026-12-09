'use strict';

// The stand-alone demo page (Arnaud.MediaMonkeyPlugin.MusicRecap/demo): its copy of the dialog's styles and shell,
// its script order, and the generated play history behind the fake database (demoData.js, DOM-free).
// The browser tests against the page are in e2e/demo.spec.js.

const fs = require('fs');
const path = require('path');
const { loadRecap, RECAP_DIR } = require('./recapLoader');

const readAddonFile = (file) => fs.readFileSync(path.join(RECAP_DIR, file), 'utf8');
const dialogHtml = readAddonFile('dialogs/dlgRecap.html');
const demoHtml = readAddonFile('demo/index.html');

// Line by line without indentation and blank lines, so only real differences count.
const normalizeCss = (css) => css.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

describe('demo/index.html', () => {
  test("its copy of the dialog's <style> block is identical to dialogs/dlgRecap.html", () => {
    const dialogCss = /<style[^>]*>([\s\S]*?)<\/style>/.exec(dialogHtml)[1];
    const demoCss = /<style id="recapDialogStyle">([\s\S]*?)<\/style>/.exec(demoHtml);
    expect(demoCss).not.toBeNull();
    // When this fails: copy the content of the <style> block of dialogs/dlgRecap.html into
    // <style id="recapDialogStyle"> of demo/index.html (the demo runs from file:// and cannot read the dialog file).
    expect(normalizeCss(demoCss[1])).toEqual(normalizeCss(dialogCss));
  });

  test('keeps the data-ids and controls of the dialog shell', () => {
    const controls = (html) => Array.from(html.matchAll(/data-id="(\w+)"(?: data-control-class="(\w+)")?/g)).map((m) => [m[1], m[2] || '']);
    expect(controls(demoHtml)).toEqual(controls(dialogHtml));
    expect(controls(demoHtml).map((c) => c[0])).toEqual(['cbYear', 'btnRecalculate', 'recapContent', 'lblFooter', 'btnClose']);
  });

  test('loads the stand-in, then the real helpers and dialog script in MediaMonkey order', () => {
    const scripts = Array.from(demoHtml.matchAll(/<script src="([^"]+)"/g)).map((m) => m[1]);
    expect(scripts).toEqual([
      'demoData.js',
      'mmStandIn.js',
      '../helpers/recapStats.js',
      '../helpers/recapData.js',
      '../helpers/recapCache.js',
      '../helpers/recapImages.js',
      '../dialogs/dlgRecap.js',
    ]);
  });
});

describe('demo/demoData.js', () => {
  const today = new Date(2026, 11, 3);
  const load = () => loadRecap(['demo/demoData.js', 'helpers/recapStats.js', 'helpers/recapData.js']);

  // One row per play of the year, from the helper's own songs and plays queries, answered by the fake database.
  function yearRows(ctx, db, year) {
    const songs = ctx.recapReadSongs(ctx.demoRunQuery(db, ctx.recapBuildSongsQuery(year)));
    const qr = ctx.demoRunQuery(db, ctx.recapBuildPlaysQuery(year));
    const rows = [];
    for (; !qr.eof; qr.next())
      rows.push({ ...songs.get(qr.fieldByName('IDSong')), playDate: qr.fieldByName('PlayDate') });
    return rows;
  }

  test('is deterministic: the same options give the same plays', () => {
    const ctx = load();
    const a = ctx.demoBuildDatabase({ size: 'full', today });
    const b = ctx.demoBuildDatabase({ size: 'full', today });
    expect(a.played.length).toBeGreaterThan(5000);
    expect(JSON.stringify(a.played)).toBe(JSON.stringify(b.played));
  });

  test('the year SELECT honours the PlayDate bounds and leaves out podcasts, audiobooks and videos', () => {
    const ctx = load();
    const db = ctx.demoBuildDatabase({ size: 'full', today });
    const bounds = ctx.recapYearBoundsOle(2025);
    const rows = yearRows(ctx, db, 2025);
    expect(rows.length).toBeGreaterThan(1000);
    expect(rows.every((r) => r.playDate >= bounds.start && r.playDate < bounds.end)).toBe(true);
    const types = new Set(rows.map((r) => db.songsById[r.idSong].TrackType));
    expect([...types].sort()).toEqual([0, 3, 4]);
    // The non-music plays are there, just filtered out.
    const nonMusic = db.played.filter((p) => p.PlayDate >= bounds.start && p.PlayDate < bounds.end && [1, 2, 5].includes(db.songsById[p.IDSong].TrackType));
    expect(nonMusic.length).toBeGreaterThan(100);
    expect(db.yearQueries).toBe(1);
  });

  test('answers the earlier query, so the full data has the debut artists as newcomers and the first year has none to compare with', () => {
    const ctx = load();
    const db = ctx.demoBuildDatabase({ size: 'full', today });
    const earlier = ctx.recapReadEarlier(ctx.demoRunQuery(db, ctx.recapBuildEarlierQuery(2026)));
    expect(earlier.artists.size).toBeGreaterThan(3);
    const acc = ctx.recapStatsAccumulator(2026, earlier);
    yearRows(ctx, db, 2026).forEach(acc.add);
    const newcomers = acc.finish(today).newcomers;
    expect(newcomers.topArtists.map((a) => a.name)).toEqual(['Marigold Avenue', 'Pico Sundance']); // the debut artists
    expect(ctx.recapReadEarlier(ctx.demoRunQuery(db, ctx.recapBuildEarlierQuery(2022)))).toBeNull();
    expect(db.yearQueries).toBe(1); // the earlier query is not counted as a year calculation
  });

  test('has no plays after "today", a gap year, multi-artist values and compilations', () => {
    const ctx = load();
    const db = ctx.demoBuildDatabase({ size: 'full', today });
    const range = ctx.demoRunQuery(db, ctx.RECAP_YEARS_QUERY);
    expect(ctx.recapOleToDate(range.fieldByName('FirstPlay')).getUTCFullYear()).toBe(2022);
    expect(ctx.recapOleToDayKey(range.fieldByName('LastPlay'))).toBe('2026-12-03');
    expect(yearRows(ctx, db, 2023)).toEqual([]);
    const rows = yearRows(ctx, db, 2026);
    expect(rows.some((r) => r.artist.includes(';'))).toBe(true);
    expect(rows.some((r) => r.albumArtist === 'Various Artists')).toBe(true);
    const stats = ctx.computeRecapStats(rows, 2026, today);
    expect(stats.race.artists).toHaveLength(6);
    expect(stats.quizTracks).toHaveLength(10);
    expect(stats.topArtists.map((a) => a.name)).not.toContain('The Long Commute Podcast');
  });

  test('small and empty data sizes', () => {
    const ctx = load();
    const small = ctx.demoBuildDatabase({ size: 'small', today });
    const stats = ctx.computeRecapStats(yearRows(ctx, small, 2026), 2026, today);
    expect(stats.totals.tracks).toBe(3);
    expect(stats.quizTracks).toHaveLength(3);
    const empty = ctx.demoBuildDatabase({ size: 'empty', today });
    const range = ctx.demoRunQuery(empty, ctx.RECAP_YEARS_QUERY);
    expect(range.eof).toBe(false);
    expect(range.fieldByName('FirstPlay')).toBeNull();
  });

  test('answers SELECT only', () => {
    const ctx = load();
    const db = ctx.demoBuildDatabase({ size: 'empty', today });
    expect(() => ctx.demoRunQuery(db, 'SELECT 1')).toThrow(/not supported/);
    expect(() => ctx.demoRunQuery(db, 'vacuum')).toThrow(/only SELECT/);
  });
});
