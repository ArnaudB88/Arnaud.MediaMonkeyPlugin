'use strict';

const vm = require('vm');
const fs = require('fs');
const path = require('path');

const RECAP_DIR = path.resolve(__dirname, '../../Arnaud.MediaMonkeyPlugin.MusicRecap');

/**
 * Runs Music Recap addon files (paths relative to the addon folder, e.g. 'helpers/recapStats.js')
 * in one fresh vm context, in the given order, with the given globals (stubs such as `app`, `window`).
 * Top-level `function` / `var` declarations become properties of the returned context.
 * Objects created inside the context come from another realm: assert with toEqual, not toStrictEqual.
 */
function loadRecap(files, globals = {}) {
  const context = vm.createContext({ console, ...globals });
  for (const file of files) {
    const fullPath = path.join(RECAP_DIR, file);
    vm.runInContext(fs.readFileSync(fullPath, 'utf8'), context, { filename: fullPath });
  }
  return context;
}

module.exports = { loadRecap, RECAP_DIR };
