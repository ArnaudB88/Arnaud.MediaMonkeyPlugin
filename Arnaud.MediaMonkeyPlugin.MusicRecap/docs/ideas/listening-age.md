# Idea: "Your music era" (a listening-age stat)

Status: researched, not planned. Suggested on the forum (https://www.mediamonkey.com/forum/viewtopic.php?t=110032)
as a feature "similar to Spotify's Listening Age". Use our own name (for example "Your music era"), not Spotify's.

## What Spotify does, and why we can't copy it
- It looks at the release dates of the songs you played in the year.
- It finds the five-year band of releases you played **more than other listeners of your own age** (birth date from
  the account), with at least 5 plays in that band.
- It assumes you were 16 to 21 when that music came out. Your "age" is the age you would be now if that were true
  (a band centred on the late 1960s gives about 73). Spotify itself calls it a playful hypothesis.

We have no other listeners and no birth date, so the "more than your peers" step needs a local stand-in (below).

## MediaMonkey data facts
- `Songs.Year` and `Songs.OrigYear` are integers, either `YYYY` or `YYYYMMDD`. MediaMonkey's own code reads the year
  as `Year / 10000` when the value is above 9999. Unknown is `-1` (sometimes `0`): only count values above 0.
- Release year = `OrigYear` when set, else `Year`. `OrigYear` is often empty, but it fixes remasters and reissues.
- Reading them costs two more fields per song in the existing songs query (every field read is a native call).
- The library baseline is one cheap query (about a hundred grouped rows), the same kind MediaMonkey's bundled
  Statistics script runs:
  `SELECT CASE WHEN Year > 9999 THEN Year / 10000 ELSE Year END AS Y, COUNT(*) AS N FROM Songs WHERE TrackType IN (0, 3, 4) AND Year > 0 GROUP BY Y`
  (use the `OrigYear`-first rule there too).

## Proposed method
1. Per release year: your share of the year's plays, and that year's share of your music library.
2. Over every window of five consecutive release years, pick the one where your share of plays most exceeds its share
   of the library ("music you play more than you own"). Require a minimum, for example 5% of plays, so a band with
   three songs can't win.
3. Age = selected year − middle of the band + 18.5, rounded. Example: band 1994–1998 in 2026 gives 48.
4. Show it only when at least half of the plays have a known release year; otherwise say the tags lack release years.

Simpler fallback: the five-year band with the most plays, no library baseline. It leans towards recent releases for
most people.

## Accuracy limits
- Compilations and reissues without `OrigYear` count as new music.
- Classical music carries the recording year, not the year it was written.
- Wrong tags: cap release years to 1900..selected year.
- A long-running band's new album counts as new music. That is correct: the stat is about release dates.

## Costs when building it
- Stats shape change: bump `RECAP_SCHEMA_VERSION` (unless it ships in the same release as another bump).
- Demo: its release years only span five years, so seed older years for a few artists without changing the generated
  plays. The demo database needs its own branch for the `GROUP BY` query; today the songs-query check would catch it.
- Tests: SQL text and call order, stats, dialog rendering, demo, screenshot baselines.

## Open questions
1. Where it shows: an eighth slide (a big number, "your era: 1994–1998", plays per decade as bars), or only a poster
   line plus a highlights row.
2. Wording: "You listened like a 48-year-old" or "You listened like someone who grew up in the late '90s".
3. Name: "Your music era" or another name of our own.
4. Baseline: your own library (proposed) or simply the most-played band.

## Sources
- Spotify newsroom on how the 2025 feature works: https://newsroom.spotify.com/?p=37765
- NPR, how old is your music taste (December 2025): https://www.npr.org/transcripts/nx-s1-5632595
- MediaMonkey Songs table: https://www.mediamonkey.com/wiki/Songs_table
- MediaMonkey 5's own scripts (local install): the year and decade filters in `controls\yearAlbums.js` and
  `yearArtists.js`, and the Statistics script `Scripts\statistics\dialogs\dlgStatistics.js`.
