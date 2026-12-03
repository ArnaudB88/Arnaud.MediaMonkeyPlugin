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
**Music Recap**: a read-only "year in music" summary for MediaMonkey 5 (story slides, top lists, highlights),
built from MediaMonkey's own play history. Open it with **Reports > Music Recap...**.
Build it with `.\build.ps1 -Plugin MusicRecap`. Features, how it works, limits and the demo page:
see [Arnaud.MediaMonkeyPlugin.MusicRecap/README.md](Arnaud.MediaMonkeyPlugin.MusicRecap/README.md).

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