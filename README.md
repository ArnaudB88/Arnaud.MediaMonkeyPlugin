# Arnaud.MediaMonkeyPlugin
Plugins for MediaMonkey

## Arnaud.MediaMonkeyPlugin.GeniusLyrics
A lyrics plugin for MediaMonkey that fetches lyrics from Genius[dot].com.

### Build
Run `build.ps1` from solution root:
```powershell
.\build.ps1
```
Reads version from `info.json`, packages `helpers` folder + `info.json`, outputs `Arnaud.GeniusLyrics.vx.y.z.mmip` at solution root.
`.\build.ps1` is short for `.\build.ps1 -Plugin GeniusLyrics`.

### Install
- Double click the `Arnaud.GeniusLyrics.mmip` file and follow the installation instructions.

## Arnaud.MediaMonkeyPlugin.MusicRecap
**Music Recap**: a "year in music" summary for MediaMonkey 5, built from MediaMonkey's own play history.
Open it with **Reports > Music Recap...**, pick a year and see your total plays, estimated minutes,
top artists, tracks, albums and genres, busiest month and weekday, longest listening streak,
the song you had "on repeat" and what was new in your library that year.

### Read-only
- The addon only reads the MediaMonkey database (`SELECT` queries). It never changes your
  library, play counts or settings. A unit test guards this rule.
- The only thing it writes is a small JSON cache per year in the `MusicRecap` folder inside
  the MediaMonkey data folder. A year calculated after it ended is read from that cache; the
  current year is recalculated at most once a day, or when you click **Recalculate**.
- Uninstalling the addon removes the `MusicRecap` folder.

### Build
Run from solution root:
```powershell
.\build.ps1 -Plugin MusicRecap
```
Reads version from `Arnaud.MediaMonkeyPlugin.MusicRecap\info.json` and outputs `Arnaud.MusicRecap.vx.y.z.mmip` at solution root.

### Install
- Double click the `Arnaud.MusicRecap.vx.y.z.mmip` file and follow the installation instructions.

### Try it without MediaMonkey
Open `Arnaud.MediaMonkeyPlugin.MusicRecap\demo\index.html` in Edge or Chrome (a double-click is enough, no server needed).
The page runs the real dialog and helper scripts on a made-up play history of five years, with a stand-in for
MediaMonkey. The toolbar on top switches between a light and a dark skin, sets the date the dialog treats as
"today" (pick a date before December to see the teaser), picks the amount of data (empty, a few weeks or five years)
and reloads. The settings are kept in the address, for example `index.html?today=2026-12-03&data=full&skin=dark`.
The demo folder is not part of the `.mmip` package.

### Limits
- Only plays recorded by MediaMonkey count (plays from other players or devices only if they were synced into MediaMonkey).
- Minutes are an estimate: track length × number of plays (a skipped track counts as a full play).

## Arnaud.MediaMonkeyPlugin.Tests
Unit tests for the JavaScript helper files, built with [Jest](https://jestjs.io/), and browser tests for the
Music Recap dialog, built with [Playwright](https://playwright.dev/) running in Microsoft Edge.

### Prerequisites
- [Node.js](https://nodejs.org/) (v18 or later)
- Microsoft Edge (included in Windows 10/11), for the browser tests

### Setup
Install dependencies once before running tests. Playwright uses the installed Edge, so skip its browser download:
```powershell
cd Arnaud.MediaMonkeyPlugin.Tests
$env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'
npm install
```

### Running tests
**From the command line:**
```powershell
cd Arnaud.MediaMonkeyPlugin.Tests
npm test            # Jest unit tests
npm run test:e2e    # Playwright browser tests (headless Edge)
```

The browser tests open the Music Recap dialog's render functions and the demo page (`demo/index.html`) in headless Edge,
in a light and a dark skin. They click through the story slides, the quiz, Pause/Play, the year picker and
Recalculate, check reduced motion, scan the dialog with [axe-core](https://github.com/dequelabs/axe-core) for
WCAG 2.2 AA violations (tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`), and compare screenshots of
the slide row and the cards with the baselines in `e2e/demo.spec.js-snapshots/`. After an intended visual change,
update the baselines and review the new images:
```powershell
npx playwright test e2e/demo.spec.js --update-snapshots
```

**From Visual Studio Test Explorer (Jest tests):**
1. Open the solution in Visual Studio.
2. Run `npm install` in the `Arnaud.MediaMonkeyPlugin.Tests` folder (see Setup above).
3. Open **Test** > **Test Explorer**.
4. Click **Run All** or select individual tests to run.