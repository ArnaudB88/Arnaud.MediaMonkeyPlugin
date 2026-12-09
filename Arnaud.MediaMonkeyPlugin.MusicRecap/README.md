# Music Recap

A "year in music" summary for MediaMonkey 5 (5.0.4 or later), built from MediaMonkey's own play history.
Open it with **Reports > Music Recap...** and pick a year.

## What it shows
- **Story slides** at the top: artist race (the top artists' plays month by month), your top artist,
  minutes listened, a top-song quiz, your top songs, your newcomers and a summary poster. The current slide is shown wide
  with a picture; the next two wait beside it. Previous/next, dots, arrow keys and Pause/Play; the slideshow
  advances every 8 seconds and stops on the poster.
- **Cards** underneath: totals (plays, minutes, tracks, artists, albums), plays per month and highlights
  (busiest month and weekday, longest streak, new this year, newcomers).
- **Top lists** (artists, tracks, albums, genres, new artists, new albums) and the "On repeat" highlight stay hidden behind the
  **Show your top lists** button, so they don't spoil the race and the quiz.
- **December rule:** the current year opens on December 1st; before that it shows an "in the making" message.
  Previous years are always available.
- **Newcomers:** the artists and albums first played in MediaMonkey in that year, ranked by plays, each with
  "added in <year>" or "in your library since <year>" (from the date its played songs were added). The year
  without earlier plays has nothing to compare with and says so.
- **Accessibility:** WCAG 2.2 AA (contrast checked by tests, keyboard use, screen-reader announcements).
  With reduced motion, nothing moves on its own and the race shows its final month.

## Read-only
- The addon only reads the MediaMonkey database (`SELECT` queries). It never changes your library,
  play counts, settings or artwork. The guard test `recap.readonly.test.js` enforces this.
- It only extends MediaMonkey with one menu action (`actions_add.js`); nothing runs until you open it.
- Pictures come from MediaMonkey's own thumbnails (`getThumbAsync` at 500 px, the call and size its artist and
  album pages use). MediaMonkey reads its thumbnail cache and, when that size is missing, makes one from the local
  picture in its own `Thumbs` folder. The addon never starts an online artwork search and never saves a picture.
  Artists or albums without a local picture show their initial letter.
- The only thing it writes is a small JSON cache in the `MusicRecap` folder inside the MediaMonkey data folder.
  Uninstalling the addon removes that folder.

## How it works
- **Three queries per year,** all on music track types only (`TrackType` 0 music, 3 classical, 4 music video:
  podcasts, audiobooks and videos are left out): the artists and albums played before the year (for the newcomers),
  then, filtered on the year's `PlayDate` range, the songs played (read once each), then the plays (`IDSong`, `PlayDate`). Every value read is a call into MediaMonkey's native side, so song
  fields are not repeated per play. The plays stream into the aggregation (`helpers/recapStats.js`) without being
  held in memory.
- **Cache** (`helpers/recapCache.js`): a year calculated after it ended is read from the cache with no database
  call; the current year is recalculated at most once a day, or when you click **Recalculate**. An empty current
  year is not cached, so its first play shows up right away. A cached file without the expected stats shape, or a
  new `RECAP_SCHEMA_VERSION`, is recalculated.
- **Data facts** (from the MediaMonkey 5 addon specs):
  - `Played` has one row per play; `PlayDate` is an OLE date (days since 1899-12-30, the fraction is the time of
    day) in local wall-clock time, the way MediaMonkey's own play-history graph reads it.
  - Some libraries hold broken play dates (zero, negative, a time without a date). The year picker ignores plays
    before 1990 and ends at the current year, so one broken row cannot hide the history or add empty years.
  - There is no per-play duration, so minutes = `Songs.SongLength` (milliseconds) × plays.
  - Multi-value fields (`Artist`, `Genre`) use `; ` as separator; albums are grouped by `Songs.IDAlbum`, and a
    compilation without album artist shows as "Various Artists".

## Limits
- Only plays recorded by MediaMonkey count (plays from other players or devices only if they were synced into MediaMonkey).
- Minutes are an estimate: a skipped track counts as a full play.
- Plays of tracks that were removed from the library are not counted.
- Newcomers mean "first played in MediaMonkey": plays on a phone (synced play counts add no play history), imported
  play counts, a track removed and added again, or a retagged album or artist name can make old favourites look new.
  Albums without an album id in MediaMonkey are never newcomers.
  A finished year keeps its cached newcomers: after importing older play history, click **Recalculate** to refresh it.

## Build and install
From the solution root:
```powershell
.\build.ps1 -Plugin MusicRecap
```
This reads the version from `info.json` and writes `Arnaud.MusicRecap.v<version>.mmip` to the solution root.
Double-click the `.mmip` file to install it in MediaMonkey.

## Try it without MediaMonkey
Open `demo\index.html` in Edge or Chrome (a double-click is enough, no server needed). It runs the real dialog and
helper scripts on a made-up play history of five years, with a stand-in for MediaMonkey. The toolbar switches
between a light and a dark skin, sets the date the dialog treats as "today" (pick a date before December to see the
teaser), picks the amount of data (empty, a few weeks or five years) and reloads. The settings are kept in the
address, for example `index.html?today=2026-12-03&data=full&skin=dark`. The demo folder is not part of the `.mmip`.

## Development
- Tests live in `Arnaud.MediaMonkeyPlugin.Tests` (Jest unit tests and Playwright browser tests in Edge);
  see the repository's `AGENTS.md` for setup, rules and test commands.
- Researched ideas for later live in `docs/ideas/` (not packaged), for example `listening-age.md`.
- Reference: the official MediaMonkey 5 addon spec bundle
  (https://www.mediamonkey.com/develop/MMaddonsSpecs.zip, linked from
  https://www.mediamonkey.com/dev/ai-addon-generator). It is not in the repository (Ventis licence);
  `samples/statistics/`, `docs/pitfalls-and-lifecycle.md` and `api/declarations/types/Native.d.ts` are the most useful parts.
