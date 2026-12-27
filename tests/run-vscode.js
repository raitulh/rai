'use strict';
const path = require('node:path');
const { runTests } = require('@vscode/test-electron');
runTests({
  extensionDevelopmentPath: path.resolve(__dirname, '../editors/vscode'),
  extensionTestsPath: path.resolve(__dirname, 'vscode-host.js'),
  launchArgs: ['--disable-extensions', '--disable-gpu', '--skip-welcome', '--skip-release-notes'],
  extensionTestsEnv: { VSCODE_TELEMETRY_LEVEL: 'off' },
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
