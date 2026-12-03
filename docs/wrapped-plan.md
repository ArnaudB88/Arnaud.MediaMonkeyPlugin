# Plan: "MediaMonkey Wrapped" addon (year-in-review)

Status: **draft, awaiting approval**. No code has been written yet.

## Goal

A MediaMonkey 5 addon that shows a simple "your year in music" summary
(Spotify Wrapped-like) built from MediaMonkey's own play history.

## Decisions so far

| Topic | Decision |
|---|---|
| Target | MediaMonkey 5 only (`minAppVersion` 5.x) |
| UI | Simple first: one dialog, one page of cards. No slide animations in v1 |
| Placement | New project `Arnaud.MediaMonkeyPlugin.Wrapped` in this solution |
| Write behaviour | Read-only towards MediaMonkey and its database (see below) |
| Caching | JSON cache per year in the MediaMonkey data folder (see below) |
| Work method | New branch, implementation split over subagents with disjoint files |

## Reference material

The official addon spec bundle `MMaddonsSpecs.zip` (bundle version 2026.08.04,
from https://www.mediamonkey.com/develop/MMaddonsSpecs.zip, linked from
https://www.mediamonkey.com/dev/ai-addon-generator). It is **not** committed
(Ventis licence, 12 MB); download it locally when working on the addon. The
parts used for this plan:

- `samples/statistics/`: the official "Statistics" report addon. It is almost the
  same shape as ours (menu action under Reports, dialog, read-only SQL on `Played`).
  Use it as the template.
- `docs/pitfalls-and-lifecycle.md`: async bridge, `localPromise`, read-only
  install folder, settings namespace.
- `api/declarations/types/Native.d.ts`: `DB`, `QueryResults`, `Filesystem`.
- `src/js/controls/coolGraphView.js`: MediaMonkey's own queries on `Played`.

## Facts confirmed from the spec bundle

- **Play history:** table `Played` with `IDPlayed`, `IDSong`, `PlayDate`, `UTCOffset`.
  One row per play. `PlayDate` is an OLE/Delphi date (days since 1899-12-30,
  fraction = time of day); MediaMonkey itself converts it with
  `datetime(PlayDate + julianday('1899-12-30'))`.
  There is **no per-play duration**, so "minutes listened" = sum of
  `Songs.SongLength` (ms) over the plays: an estimate.
- **Songs:** `SongTitle`, `Artist`, `AlbumArtist`, `Album`, `Genre`,
  `SongLength`, `Year` (stored as `YYYYMMDD`, so decade = `Year/10000`),
  `DateAdded`, `PlayCounter`. Multi-value fields use `; ` as separator.
  Normalised alternatives exist: `ArtistsSongs` (`PersonType = 1` = artist), `GenresSongs`.
- **Querying:** `app.db.getQueryResultAsync(sql)` returns `QueryResults`. Read it with
  `while (!res.eof) { res.fieldByName('X'); res.next(); }` or `res.fields.getValue(i)`;
  `res.count` = row count. Wrap the promise in `window.localPromise(...)`
  so it dies with the dialog.
- **UI hook:** `actions_add.js` defines `actions.x = { title, icon, execute }` and pushes
  it into `window._menuItems.reports.action.submenu`; `execute` calls
  `uitools.openDialog('dlgWrapped', { show: true, modal: true, title })`.
- **Writable location:** `app.filesystem.getDataFolder()` (per-user). The addon
  install folder may be read-only. File IO: `app.filesystem.saveTextToFileAsync`,
  `loadTextFromFileAsync`, `fileExistsAsync`.

Still to verify in a running MediaMonkey (phase 0): whether `PlayDate` is local time
or UTC (and what `UTCOffset` means), and how long the year query takes on a real library.

## Answer: "does it only add a view, without modifying MediaMonkey or its database?"

The platform does not sandbox addons: addon JS runs with the same rights as MediaMonkey's
own UI and *could* write to the DB. The guarantee therefore comes from how the addon is
built, and it is enforced by a test:

1. **Database: SELECT only.** The addon only calls `app.db.getQueryResultAsync` with
   `SELECT` statements. It never calls `executeQueryAsync`, `insertQueryAsync`,
   `beginTransaction`/`commitTransaction`, nor track-object writes such as
   `commitAsync` / `modifyAsync`.
2. **Guard test (Jest):** scans every file of the addon and fails if it contains any of
   those APIs, or a write SQL keyword in a string (`INSERT`, `UPDATE`, `DELETE`,
   `REPLACE`, `CREATE`, `DROP`, `ALTER`, `PRAGMA`, `VACUUM`, `ATTACH`), or
   `app.setValue`. This protects the rule against future edits.
3. **Application: additive only.** The only `_add.js` file is `actions_add.js`, which
   *adds* one action and one menu entry (Reports → "Wrapped..."). No `init.js`, no
   overrides of core functions, no `mainwindow_add.js`, no hotkeys, no options panel.
   Nothing runs until you click the menu item.
4. **The one write:** the cache file (next section), in the addon's own sub-folder of the
   MediaMonkey data folder. Never in the database, never in MediaMonkey's own files.
   The uninstall script deletes that folder.
5. **SQLite side effect:** a SELECT takes a short shared read lock. MediaMonkey logging a
   play at that moment waits a few ms at most. Negligible, and one more reason for a single query.

So the addon is "a dialog plus a menu item that reads the DB", and uninstalling it
leaves MediaMonkey as it was.

## Answer: "is calculating once and saving it in a folder a good idea?"

Yes, with one nuance: a past year is effectively final, but the **current year changes
with every play**. Plan:

- **Cache file per year:** `<DataFolder>\ArnaudWrapped\wrapped-<year>.json`, holding the
  computed stats (a few KB), `computedAt`, the addon version and a `schemaVersion`.
- **Opening the dialog for a year:**
  - Cache exists for a **past year** and was computed **after that year ended** → show it, **zero DB calls**.
    (A year cached in December is recomputed once in January, to pick up its last plays.)
  - Cache exists for the **current year** and was computed **today** → show it, zero DB calls.
  - Otherwise → run **one** SELECT for that year, aggregate in JS, write the cache, show it.
- **"Recalculate" button** forces a refresh, e.g. after importing old history.
- The cache is ignored automatically when `schemaVersion` changes, so a new addon version
  with new stats rebuilds it.
- Result: at most one DB pass per year per day.

Why one query that fetches play rows, instead of many `GROUP BY` queries like the Statistics sample:

- One short DB visit per year. A year of plays is about 10k–30k rows, which is cheap to aggregate in JS.
- All the logic (top lists, streaks, heatmap) becomes pure functions, unit-testable
  in Jest without MediaMonkey or a database.

Phase 0 measures the real query time. If it turns out to be very fast (< 200 ms), the cache
stays anyway because you asked for it, but it is small and isolated (`wrappedCache.js`).

Query shape (column names confirmed above; date bounds computed in JS as OLE numbers):

```sql
SELECT Played.IDSong, Played.PlayDate,
       Songs.SongTitle, Songs.Artist, Songs.Album, Songs.AlbumArtist,
       Songs.Genre, Songs.SongLength, Songs.Year, Songs.DateAdded
FROM Played
JOIN Songs ON Songs.ID = Played.IDSong
WHERE Played.PlayDate >= :yearStartOle AND Played.PlayDate < :nextYearStartOle
```

## v1 content (one page of cards)

- Total plays, estimated minutes, distinct tracks, artists and albums
- Top 5 artists, tracks, albums and genres (multi-artist values split on `; `)
- Busiest month and busiest weekday
- Longest listening streak (consecutive days)
- "On repeat": the most plays of one song in a single day
- New in your library this year (plays of tracks with `DateAdded` in that year)
- Year picker (years that have plays) and a Recalculate button

Later, not in v1: slide/story layout, album art, image export, comparison with last year,
a tree node in the left panel instead of a dialog (see `samples/customNodes`).

## Project layout

```
Arnaud.MediaMonkeyPlugin.Wrapped/
├─ Arnaud.MediaMonkeyPlugin.Wrapped.esproj
├─ info.json                 # id "arnaud-wrapped", type "general", version 0.0.x until final (then 1.0.0), minAppVersion 5.0.4
├─ actions_add.js            # action + Reports menu entry (only extension point)
├─ uninstall.js              # removes <DataFolder>\ArnaudWrapped\
├─ helpers/
│  ├─ wrappedStats.js        # PURE: OLE date conversion, aggregation, streaks (top-level functions)
│  ├─ wrappedData.js         # the single SELECT + reading QueryResults into plain row objects
│  └─ wrappedCache.js        # load/save JSON cache, freshness rules
└─ dialogs/
   ├─ dlgWrapped.html
   └─ dlgWrapped.js          # renders the stats object; year picker; Recalculate
Arnaud.MediaMonkeyPlugin.Tests/__tests__/
├─ wrappedLoader.js          # vm loader for the Wrapped helpers (lyrics loader stays untouched)
├─ wrappedStats.test.js
├─ wrappedCache.test.js      # freshness rules with a stubbed app.filesystem
└─ wrapped.readonly.test.js  # the guard test
```

**Contract between the parts:** the stats object is defined first, in
`wrappedStats.js` JSDoc, so the parts can be built in parallel:

```js
{ schemaVersion, year, computedAt,
  totals: { plays, minutes, tracks, artists, albums },
  topArtists: [{ name, plays, minutes }], topTracks: [{ title, artist, plays }],
  topAlbums: [{ album, artist, plays }], topGenres: [{ name, plays }],
  busiestMonth: { month, plays }, busiestWeekday: { weekday, plays },
  longestStreak: { days, from, to }, onRepeat: { title, artist, date, plays },
  newThisYear: { tracks, plays } }
```

## Phases

| # | Phase | Who | Output |
|---|---|---|---|
| 0 | **Spike** in a running MediaMonkey 5: minimal `actions_add.js` + empty dialog; run the year query; time it; check `PlayDate` local/UTC | You run it, I prepare it | Confirmed facts, timing |
| 1 | Stats engine + tests | Subagent A | `wrappedStats.js`, `wrappedLoader.js`, `wrappedStats.test.js` |
| 2 | Data + cache layer + tests | Subagent B | `wrappedData.js`, `wrappedCache.js`, `uninstall.js`, `wrappedCache.test.js` |
| 3 | Addon shell + UI | Subagent C | `info.json`, `actions_add.js`, `dialogs/*` |
| 4 | Build, solution, docs | Subagent D | `build.ps1` takes a `-Plugin` parameter (default GeniusLyrics, so the current usage keeps working), `.esproj`, `.slnx`, README, AGENTS.md section |
| 5 | Integration | Main session | Guard test, full `npm test`, review of every diff, `.\build.ps1 -Plugin Wrapped` |
| 6 | Manual test in MediaMonkey 5 | You | Install the `.mmip`, check the numbers against the Statistics report |

Phases 1–4 run in parallel: each subagent owns a disjoint set of files and works from the
contract above. The main session writes the guard test itself and reviews every diff before
anything is committed.

## Branching

- New branch `feature/wrapped` from `main`.
- Precondition: the uncommitted work on `bugfixes-v105` (lyrics fix, tests, AGENTS.md) is
  committed or stashed first, so it does not leak into the new branch.
- Nothing is committed or pushed without your go-ahead.

## Risks / open points

- Plays from other players or devices only count if they were synced into `Played`.
- Minutes are an estimate (track length × plays; skipped tracks count as full plays).
- Time zone of `PlayDate` (phase 0) affects plays around midnight on New Year's Eve only.
- Large `Played` tables: the query filters on `PlayDate`. If there is no index on it, the
  first computation of a year may take a few seconds. That is exactly what the cache absorbs.
