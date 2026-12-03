# AGENT Instructions

## Solution Overview
MediaMonkey plugin suite (JavaScript + Jest tests, Visual Studio solution).

### Projects
- **Arnaud.MediaMonkeyPlugin.GeniusLyrics** – Plugin folder (not a .csproj). Deploy: zip `helpers/` + `info.json`, rename to `.mmip`.
  - `helpers/lyricsSearch_add.js` – sole source file. Defines `rGenius` (`LyricsSource`), registered via `window.lyricsSources.unshift(rGenius)`.
- **Arnaud.MediaMonkeyPlugin.Tests** – Jest test project (`npm install` + `npm test` in that folder).
  - `__tests__/moduleLoader.js` – loads source in a `vm` sandbox; exposes `rGenius`, `extractDivContent`, `formatGeniusSegment`, `window`, `stubs`.
  - `__tests__/lyricsSearch_add.test.js` – test suites: `extractDivContent`, `formatGeniusSegment`, `rGenius.formatArtist/formatTitle`, `rGenius metadata`, `rGenius.onSuccess`, `rGenius.onFailure`.
  - `__tests__/wrappedLoader.js` – `loadWrapped(files, globals)` loads Wrapped helpers in a `vm` sandbox. `wrappedStats/wrappedData/wrappedCache.test.js` + `wrapped.readonly.test.js` (guard).
  - Expected test count: all suites passing (see npm test).
- **Arnaud.MediaMonkeyPlugin.Wrapped** – "year in music" addon (MediaMonkey 5). Build: `.\build.ps1 -Plugin Wrapped` → `Arnaud.Wrapped.v<version>.mmip` (`.\build.ps1` alone still builds GeniusLyrics).
  - `actions_add.js` – only extension point: one action under Reports. `uninstall.js` – removes the cache folder.
  - `helpers/wrappedStats.js` (pure aggregation) → `wrappedData.js` (the single SELECT) → `wrappedCache.js` (JSON cache). Load in this order, in MediaMonkey and in tests.
  - `dialogs/dlgWrapped.html` + `dlgWrapped.js` – year picker, stats cards, Recalculate.

### Wrapped Rules
- **Read-only towards MediaMonkey:** only `app.db.getQueryResultAsync` with `SELECT`. No `executeQueryAsync`, `insertQueryAsync`, transactions, `commitAsync`, `modifyAsync`, `app.setValue`, and no uppercase write SQL keywords anywhere (comments included). `wrapped.readonly.test.js` scans every addon file and fails on them.
- **Only write:** JSON cache `<app.filesystem.getDataFolder()>ArnaudWrapped\wrapped-<year>.json` (+ `wrapped-years.json`). Fresh = same `schemaVersion` and (computed after that year ended, or computed today). Recalculate forces a refresh. Bump `WRAPPED_SCHEMA_VERSION` when the stats shape changes.
- Helpers use top-level `function` / `var` declarations (no modules/IIFE), all names prefixed `wrapped` / `WRAPPED_` (shared global scope).

### Key Design Rules
- `formatURL` receives the already-substituted URL → do NOT strip chars there. Use `formatArtist` / `formatTitle` instead.
- Shared formatting logic → named `var formatGeniusSegment = function(s){...}` assigned to both `rGenius.formatArtist` and `rGenius.formatTitle`.
- `formatGeniusSegment`: collapse whitespace→`-`, remove `'`, remove `{()}$?.`, lowercase.
- `moduleLoader.js` must expose every named var (e.g. `formatGeniusSegment`) from the VM context for tests.
- Test style: detailed cases on the shared function; one smoke test each for `formatArtist` / `formatTitle`.

### Globals stubbed in tests
`window` (with `lyricsSources`), `LyricsSource`, `cleanupLyrics`, `whatNext`, `requestNext`.