'use strict';

// Guard test: the Wrapped addon must stay read-only towards MediaMonkey and its database,
// and may only extend MediaMonkey through actions_add.js (one menu action).
// It scans every text file of the addon, so a later edit cannot slip in a write.

const fs = require('fs');
const path = require('path');
const { WRAPPED_DIR } = require('./wrappedLoader');

const SCANNED_EXTENSIONS = new Set(['.js', '.html', '.htm', '.json', '.css', '.less']);

// MediaMonkey APIs that write to the database, the library or the shared settings store.
const FORBIDDEN_APIS = [
  'executeQueryAsync',
  'insertQueryAsync',
  'beginTransaction',
  'commitTransaction',
  'rollbackTransaction',
  'commitAsync',
  'modifyAsync',
  'app.setValue',
];

const SQL_WRITE_WORDS = ['INSERT', 'UPDATE', 'DELETE', 'REPLACE', 'CREATE', 'DROP', 'ALTER', 'PRAGMA', 'VACUUM', 'ATTACH'];
const UPPERCASE_SQL_WRITE = new RegExp(`\\b(${SQL_WRITE_WORDS.join('|')})\\b`);
const STRING_STARTING_WITH_SQL_WRITE = new RegExp(`(['"\`])\\s*(${SQL_WRITE_WORDS.join('|')})\\b`, 'i');

/** Returns the list of violations found in one file's text. */
function findViolations(text) {
  const violations = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const where = `line ${i + 1}`;
    for (const api of FORBIDDEN_APIS) {
      if (line.includes(api)) violations.push(`${where}: forbidden API ${api}`);
    }
    const upper = UPPERCASE_SQL_WRITE.exec(line);
    if (upper) violations.push(`${where}: SQL write keyword ${upper[1]}`);
    const literal = STRING_STARTING_WITH_SQL_WRITE.exec(line);
    if (literal) violations.push(`${where}: string literal starting with ${literal[2]}`);
  });
  return violations;
}

function listAddonFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return ['obj', 'bin', 'node_modules'].includes(entry.name) ? [] : listAddonFiles(full);
    return SCANNED_EXTENSIONS.has(path.extname(entry.name).toLowerCase()) ? [full] : [];
  });
}

const addonFiles = listAddonFiles(WRAPPED_DIR);
const relative = (f) => path.relative(WRAPPED_DIR, f).replace(/\\/g, '/');

describe('read-only guard: the scanner itself', () => {
  test.each([
    ['app.db.executeQueryAsync("x")'],
    ['await app.db.insertQueryAsync(sql)'],
    ['track.commitAsync()'],
    ['app.setValue("k", 1)'],
    ['// we never UPDATE anything'],
    ["const sql = 'delete from Songs';"],
    ['let q = `  insert into Played values (1)`;'],
  ])('flags %s', (line) => {
    expect(findViolations(line)).not.toHaveLength(0);
  });

  test.each([
    ["app.db.getQueryResultAsync('SELECT IDSong FROM Played')"],
    ["s.replace(/&/g, '&amp;')"],
    ['button.textContent = _("Recalculate");'],
    ['element.addEventListener("click", update);'],
  ])('allows %s', (line) => {
    expect(findViolations(line)).toEqual([]);
  });
});

describe('read-only guard: Wrapped addon files', () => {
  test('the addon folder contains the expected files (guard is not vacuous)', () => {
    const names = addonFiles.map(relative);
    expect(names).toEqual(expect.arrayContaining([
      'info.json',
      'actions_add.js',
      'helpers/wrappedStats.js',
      'helpers/wrappedData.js',
      'helpers/wrappedCache.js',
      'dialogs/dlgWrapped.js',
    ]));
  });

  test.each(addonFiles.map((f) => [relative(f), f]))('%s has no write APIs or SQL write statements', (_name, file) => {
    expect(findViolations(fs.readFileSync(file, 'utf8'))).toEqual([]);
  });

  test('actions_add.js is the only extension of MediaMonkey core files, and there is no startup script', () => {
    const names = addonFiles.map(relative);
    expect(names.filter((n) => /_add\.js$/.test(n))).toEqual(['actions_add.js']);
    expect(names).not.toContain('init.js');
  });
});

module.exports = { findViolations };
