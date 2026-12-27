'use strict';
// Run through npm so Windows and POSIX use the same npm CLI and argument array.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const args = process.argv.slice(2);
if (
  !process.env.npm_execpath ||
  (args.length && !(args.length === 2 && args[0] === '--prefix' && args[1]))
)
  throw Error('Use npm run setup or npm run setup -- --prefix DIRECTORY.');
if (Number(process.versions.node.split('.')[0]) < 20) throw Error('Use Node.js 20 or newer.');
const npm = (...argv) =>
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...argv, '--offline', '--ignore-scripts', '--no-audit', '--no-fund'],
    { encoding: 'utf8' },
  );
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-setup-'));
try {
  const name = JSON.parse(npm('pack', '--json', '--pack-destination', tmp))[0].filename;
  const prefix = args.length ? ['--prefix', path.resolve(args[1])] : [];
  npm('install', '--global', ...prefix, path.join(tmp, name));
  const dir = npm('root', '--global', ...prefix).trim();
  const bin = path.join(dir, 'rai-embedded', 'rai.js');
  const run = (...argv) => execFileSync(process.execPath, [bin, ...argv], { encoding: 'utf8' });
  if (
    run('--version').trim() !== require('../package.json').version ||
    !run('demo').includes('level')
  )
    throw Error('Installed CLI check failed.');
  console.log('Rai ' + run('--version').trim() + ' installed. Try rai demo or rai init my-robot.');
  console.log(
    'Executable directory: ' +
      path.join(
        npm('prefix', '--global', ...prefix).trim(),
        process.platform === 'win32' ? '' : 'bin',
      ),
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
