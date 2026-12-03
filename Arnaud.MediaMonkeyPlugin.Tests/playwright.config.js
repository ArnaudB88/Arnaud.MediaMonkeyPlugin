// @ts-check
const { defineConfig } = require('@playwright/test');

// Browser tests for the Music Recap addon's UI. They run in the Microsoft Edge that ships with Windows
// (Chromium, like MediaMonkey 5's CEF), so no Playwright browser download is needed.
// Jest ignores these files: it only picks up *.test.js; Playwright only picks up e2e/*.spec.js.
module.exports = defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.js',
  fullyParallel: true,
  reporter: [['list']],
  use: {
    channel: 'msedge',
    headless: true,
    viewport: { width: 760, height: 680 }, // the dialog's default size (data-defaultSize)
  },
});
