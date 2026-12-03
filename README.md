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

## Arnaud.MediaMonkeyPlugin.Wrapped
A "year in music" summary for MediaMonkey 5, built from MediaMonkey's own play history.
Open it with **Reports > Wrapped...**, pick a year and see your total plays, estimated minutes,
top artists, tracks, albums and genres, busiest month and weekday, longest listening streak,
the song you had "on repeat" and what was new in your library that year.

### Read-only
- The addon only reads the MediaMonkey database (`SELECT` queries). It never changes your
  library, play counts or settings. A unit test guards this rule.
- The only thing it writes is a small JSON cache per year in the `ArnaudWrapped` folder inside
  the MediaMonkey data folder. A year calculated after it ended is read from that cache; the
  current year is recalculated at most once a day, or when you click **Recalculate**.
- Uninstalling the addon removes the `ArnaudWrapped` folder.

### Build
Run from solution root:
```powershell
.\build.ps1 -Plugin Wrapped
```
Reads version from `Arnaud.MediaMonkeyPlugin.Wrapped\info.json` and outputs `Arnaud.Wrapped.vx.y.z.mmip` at solution root.

### Install
- Double click the `Arnaud.Wrapped.vx.y.z.mmip` file and follow the installation instructions.

### Limits
- Only plays recorded by MediaMonkey count (plays from other players or devices only if they were synced into MediaMonkey).
- Minutes are an estimate: track length × number of plays (a skipped track counts as a full play).

## Arnaud.MediaMonkeyPlugin.Tests
Unit tests for the JavaScript helper files, built with [Jest](https://jestjs.io/).

### Prerequisites
- [Node.js](https://nodejs.org/) (v18 or later)

### Setup
Install dependencies once before running tests:
```powershell
cd Arnaud.MediaMonkeyPlugin.Tests
npm install
```

### Running tests
**From the command line:**
```powershell
cd Arnaud.MediaMonkeyPlugin.Tests
npm test
```

**From Visual Studio Test Explorer:**
1. Open the solution in Visual Studio.
2. Run `npm install` in the `Arnaud.MediaMonkeyPlugin.Tests` folder (see Setup above).
3. Open **Test** > **Test Explorer**.
4. Click **Run All** or select individual tests to run.