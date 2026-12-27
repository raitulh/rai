const fs = require('fs'),
  path = require('path'),
  assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rai local '));
const npm = (...args) =>
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args, '--offline', '--ignore-scripts', '--no-audit', '--no-fund'],
    { encoding: 'utf8' },
  );
try {
  const name = JSON.parse(npm('pack', '--json', '--pack-destination', tmp))[0].filename;
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"private":true}');
  npm('install', '--prefix', tmp, path.join(tmp, name));
  const dir = path.join(tmp, 'node_modules', 'rai-embedded'),
    api = require(dir);
  assert.equal(api.run('print 6*7').traces[0].value, 42);
  assert.match(
    execFileSync(process.execPath, [path.join(dir, 'rai.js'), 'demo', '--bn'], {
      encoding: 'utf8',
      cwd: tmp,
    }),
    /মসৃণ/,
  );
  assert.equal(
    fs.readFileSync(path.join(dir, 'Rai-Playground.html'), 'utf8'),
    fs.readFileSync('Rai-Playground.html', 'utf8'),
  );
  const run = (...args) =>
    execFileSync(process.execPath, [path.join(dir, 'rai.js'), ...args], {
      cwd: tmp,
      encoding: 'utf8',
    });
  run('init', 'motor-test');
  run('install', '@rai/drive');
  assert.ok(JSON.parse(run('verify', '--json')).packages.every((x) => x.status === 'ok'));
  assert.ok(fs.existsSync(path.join(dir, 'editors/vscode/service.js')));
  for (const item of [
    'runtime/rai-wasm.mjs',
    'runtime/track.wasm',
    'docs/learn/index.html',
    'python/rai/engine.js',
    'python/rai/bridge.js',
    'python/rai/__init__.py',
  ])
    assert.ok(fs.existsSync(path.join(dir, item)), item);
  console.log('OK | installed local tarball, module, CLI, offline HTML');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
