'use strict';

const vm = require('vm');
const fs = require('fs');
const path = require('path');

const WRAPPED_DIR = path.resolve(__dirname, '../../Arnaud.MediaMonkeyPlugin.Wrapped');

/**
 * Runs Wrapped addon files (paths relative to the addon folder, e.g. 'helpers/wrappedStats.js')
 * in one fresh vm context, in the given order, with the given globals (stubs such as `app`, `window`).
 * Top-level `function` / `var` declarations become properties of the returned context.
 * Objects created inside the context come from another realm: assert with toEqual, not toStrictEqual.
 */
function loadWrapped(files, globals = {}) {
  const context = vm.createContext({ console, ...globals });
  for (const file of files) {
    const fullPath = path.join(WRAPPED_DIR, file);
    vm.runInContext(fs.readFileSync(fullPath, 'utf8'), context, { filename: fullPath });
  }
  return context;
}

module.exports = { loadWrapped, WRAPPED_DIR };
