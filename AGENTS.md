# AGENT Instructions

- start answer with 'Sure MediaMonkey Master'
- Use the `ponytail` skill on coding tasks to prefer the simplest working solution.

## Solution Overview
MediaMonkey plugin suite (JavaScript + Jest tests, Visual Studio solution).

### Projects
- **Arnaud.MediaMonkeyPlugin.GeniusLyrics** – Plugin folder (not a .csproj). Deploy: zip `helpers/` + `info.json`, rename to `.mmip`.
  - `helpers/lyricsSearch_add.js` – sole source file. Defines `rGenius` (`LyricsSource`), registered via `window.lyricsSources.unshift(rGenius)`.
- **Arnaud.MediaMonkeyPlugin.Tests** – Jest unit tests + Playwright browser tests (see "Testing" below).
  - `__tests__/moduleLoader.js` – loads source in a `vm` sandbox; exposes `rGenius`, `extractDivContent`, `formatGeniusSegment`, `window`, `stubs`.
  - `__tests__/lyricsSearch_add.test.js` – test suites: `extractDivContent`, `formatGeniusSegment`, `rGenius.formatArtist/formatTitle`, `rGenius metadata`, `rGenius.onSuccess`, `rGenius.onFailure`.
  - `__tests__/recapLoader.js` – `loadRecap(files, globals)` loads Music Recap helpers in a `vm` sandbox. `recapStats/recapData/recapCache/recapImages.test.js` + `recap.readonly.test.js` (guard).
  - `__tests__/dlgRecap.test.js` – the dialog's pure render/format functions (`dialogs/dlgRecap.js` loads in `vm` because `requirejs` is absent there).
  - `__tests__/recapDemo.test.js` – the demo page's copy of the dialog `<style>` block and shell, its script order, and `demo/demoData.js` (deterministic plays, the fake SELECT's filters).
  - `e2e/*.spec.js` – Playwright browser tests; `playwright.config.js` – Edge channel, dialog-sized viewport.
    - `e2e/dlgRecap.render.spec.js` – render functions + `init()` against an inline stand-in.
    - `e2e/demo.spec.js` – the demo page (`MusicRecap/demo/index.html` via `file://`), light and dark skin: slides, teaser, controls, quiz, reduced motion, years, Recalculate, pictures, axe-core WCAG 2.2 AA scan, screenshots (`e2e/demo.spec.js-snapshots/`).
  - Expected test count: all suites passing (see npm test).
- **Arnaud.MediaMonkeyPlugin.MusicRecap** – "year in music" addon (MediaMonkey 5). Build: `.\build.ps1 -Plugin MusicRecap` → `Arnaud.MusicRecap.v<version>.mmip` (`.\build.ps1` alone still builds GeniusLyrics). Features, data facts, cache rules and limits: `Arnaud.MediaMonkeyPlugin.MusicRecap/README.md`.
  - `actions_add.js` – only extension point: one action under Reports. `uninstall.js` – removes the cache folder.
  - `helpers/recapStats.js` (pure aggregation) → `recapData.js` (per year three SELECTs: artists/albums played before the year, songs once, then plays streamed into `recapStatsAccumulator`) → `recapCache.js` (JSON cache) → `recapImages.js` (artist image / album art via `getThumbAsync`, the call MediaMonkey's headers use: local thumbnails only, never the online search or `saveThumbAsync`; `RECAP_DEBUG` shows a picture log, keep it `false`). Load in this order, in MediaMonkey, in tests and in the demo.
  - Stats shape `RECAP_SCHEMA_VERSION = 4`: v1 fields plus `topArtists[].days`, `topTracks[].idSong/idAlbum`, `topAlbums[].idAlbum`, `quizTracks` (top 10), `race.artists` (top 6, cumulative plays per month) and `newcomers` (null without plays before the year, else counts + top 5 new artists/albums with `addedYear`).
  - `dialogs/dlgRecap.html` + `dlgRecap.js` – year picker, seven story slides (artist race, top artist, minutes, top-song quiz, top songs, newcomers, poster; auto-advance with Pause/Play, arrows, dots, reduced-motion aware), stats cards, Recalculate. All "now" goes through `recapNow()`.
  - `demo/` – stand-alone demo page (see "Demo page" under Testing). Not packaged: `build.ps1` lists the shipped items.

### Testing
All commands run from `Arnaud.MediaMonkeyPlugin.Tests` (Windows PowerShell 5.1). Red `NativeCommandError` text around Node output is noise: judge by the summary lines.

**Setup (once per checkout)**
```powershell
$env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'   # Playwright uses the installed Edge; never download browsers
npm install
```
- Do **not** run `npx playwright install`: it downloads ~150 MB of Playwright browsers that these tests don't use.
- Requires Microsoft Edge (ships with Windows 10/11). Edge is Chromium, like MediaMonkey 5's embedded CEF.

**Unit tests – Jest** (run for every code change)
```powershell
npm test
```
- Picks up `**/*.test.js` only. Pure logic: stats, SQL text, cache rules, read-only guard, dialog render functions.

**Browser tests – Playwright in Edge** (run for every change to `dialogs/` or styling)
```powershell
npm run test:e2e
```
- Picks up `e2e/**/*.spec.js` only (Jest ignores them, Playwright ignores `*.test.js`).
- Headless Edge (`channel: 'msedge'`), viewport 760×680 = the dialog's `data-defaultSize`.
- Method: load the real addon scripts into a page (`page.addScriptTag({ path })` or the demo page), render with fixed sample stats, then assert on visible text/structure, escaping (no injected HTML runs) and states (loading, empty year, teaser before December). Never fetch real data and never touch a MediaMonkey install.
- Output folders `test-results/` and `playwright-report/` are git-ignored. Debug a failing test with `npx playwright test --headed` or `--debug`.
- Not covered: MediaMonkey's own controls, skins (LESS compiled per skin) and the native `app.*` bridge. Those still need a manual check inside MediaMonkey.

**Demo page – the dialog without MediaMonkey** (`Arnaud.MediaMonkeyPlugin.MusicRecap/demo/`, never packaged)
- Open `demo/index.html` in Edge/Chrome (double-click, `file://`). It loads `demoData.js` (seeded fictional play history), `mmStandIn.js` (stand-ins for exactly the MediaMonkey globals the dialog uses: `requirejs`, `_`, `getAllUIElements`, `newStringList`, `localPromise`, `localListen`, `_cleanUpCalled`, `requestTimeout`, Dropdown/Button/Buttons controls, `app.db` SELECT-only, in-memory `app.filesystem`, `app.getObject` with generated pictures), then the REAL helpers and `dlgRecap.js`, and calls `init()`.
- Toolbar: Skin (Light/Dark, applies at once), Today (overrides `recapNow`), Data (empty / small / full) and Reload. The settings live in the URL: `?today=YYYY-MM-DD&data=full&skin=dark`.
- `window.demoDb` exposes the fake database (`rangeQueries`, `yearQueries`, `log`) for tests.
- The demo holds a copy of the dialog's `<style>` block (`<style id="recapDialogStyle">`; a `file://` page cannot read the dialog file). After changing the dialog's styles, copy the block over: `recapDemo.test.js` fails until they match. The shell copy must keep the dialog's data-ids (also tested).
- The read-only guard scans `demo/` too: no write APIs or uppercase SQL write words there either.

**Screenshot baselines** (`e2e/demo.spec.js-snapshots/*-win32.png`, rendered by headless Edge on Windows)
- After an intended visual change: `npx playwright test e2e/demo.spec.js --update-snapshots`, review the changed PNGs, then run `npm run test:e2e` twice without the flag to confirm they are stable.
- The screenshots freeze Playwright's clock, disable animations and pin `locale` en-US and `timezoneId` Europe/Brussels; other fonts or OS versions can need new baselines.

### Music Recap Rules
- **Read-only towards MediaMonkey:** only `app.db.getQueryResultAsync` with `SELECT`. No `executeQueryAsync`, `insertQueryAsync`, transactions, `commitAsync`, `modifyAsync`, `app.setValue`, and no uppercase write SQL keywords anywhere (comments included). `recap.readonly.test.js` scans every addon file and fails on them.
- **Only write:** JSON cache `<app.filesystem.getDataFolder()>MusicRecap\recap-<year>.json` (+ `recap-years.json`). Fresh = same `schemaVersion` and (computed after that year ended, or computed today). Recalculate forces a refresh. Bump `RECAP_SCHEMA_VERSION` when the stats shape changes.
- Helpers use top-level `function` / `var` declarations (no modules/IIFE), all names prefixed `recap` / `RECAP_` (shared global scope).
- **Display name is "Music Recap"**: never use Spotify's trademarked name for its yearly review anywhere in the repo (texts, code, file names, docs). Code names use the `recap` / `RECAP_` prefix; project `Arnaud.MediaMonkeyPlugin.MusicRecap`, build `-Plugin MusicRecap`, package `Arnaud.MusicRecap.v<version>.mmip`, action `actions.arnaudMusicRecap`, info.json `id` `arnaud-music-recap`, cache folder `MusicRecap`.

### Key Design Rules
- `formatURL` receives the already-substituted URL → do NOT strip chars there. Use `formatArtist` / `formatTitle` instead.
- Shared formatting logic → named `var formatGeniusSegment = function(s){...}` assigned to both `rGenius.formatArtist` and `rGenius.formatTitle`.
- `formatGeniusSegment`: collapse whitespace→`-`, remove `'`, remove `{()}$?.`, lowercase.
- `moduleLoader.js` must expose every named var (e.g. `formatGeniusSegment`) from the VM context for tests.
- Test style: detailed cases on the shared function; one smoke test each for `formatArtist` / `formatTitle`.

### Globals stubbed in tests
`window` (with `lyricsSources`), `LyricsSource`, `cleanupLyrics`, `whatNext`, `requestNext`.