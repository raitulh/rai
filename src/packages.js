'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { lex } = require('./parser');
const { library } = require('./modules');
const { compile } = require('./compiler');
const catalog = new Map([
  ['limits', []],
  ['drive', ['limits']],
]);
const hash = (source) => crypto.createHash('sha256').update(source).digest('hex');
const out = (x) => JSON.stringify(x, null, 2) + '\n';
const record = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const sorted = (m) =>
  Object.fromEntries(
    Object.keys(m)
      .sort()
      .map((k) => [k, m[k]]),
  );
function idFor(id) {
  if (
    typeof id !== 'string' ||
    id.length > 64 ||
    !/^[\p{L}_][\p{L}\p{M}\p{N}_]*$/u.test(id) ||
    id.normalize('NFC') !== id ||
    lex(id)[0].t !== 'name' ||
    Object.hasOwn(library, id) ||
    /^(?:con|prn|aux|nul|com\d|lpt\d|__proto__)$/i.test(id)
  )
    throw Error('Invalid or reserved module name. Use a Rai identifier.');
  return id;
}
function stat(file) {
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (info?.isSymbolicLink()) throw Error('Refusing symbolic link ' + file);
  return info;
}
function read(file, limit = 768000) {
  const s = stat(file);
  if (!s?.isFile() || s.size > limit)
    throw Error('Expected a regular file within the size limit: ' + file);
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
}
const fileFor = (id) => path.join('modules', idFor(id) + '.rai');
function validate(name, sources, pins) {
  if (typeof name !== 'string' || !/^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.-]{0,63}$/u.test(name))
    throw Error('Use a short project name such as my-robot.');
  if (!record(sources) || !record(pins) || Object.keys(sources).length !== Object.keys(pins).length)
    throw Error('Manifest and lock disagree.');
  const keys = Object.keys(sources);
  if (keys.length > 32 || new Set(keys.map((s) => s.toLowerCase())).size !== keys.length)
    throw Error('Use up to 32 distinct module names.');
  let length = 0;
  for (const id of keys) {
    idFor(id);
    const source = sources[id];
    if (typeof source !== 'string' || !source.isWellFormed() || hash(source) !== pins[id])
      throw Error('Locked content mismatch for ' + id + '.');
    length += source.length;
  }
  if (length > 192000) throw Error('Limit locked source to 192,000 characters.');
  // Validate imports as a closed graph without consulting unrelated project files.
  compile(keys.map((id) => 'use ' + id).join('\n'), { modules: sources });
}
function load() {
  if (!stat('rai.json') || !stat('rai.lock'))
    throw Error(
      'Run rai init in the project directory first. Keep rai.json and rai.lock together.',
    );
  const manifest = JSON.parse(read('rai.json', 65536)),
    lock = JSON.parse(read('rai.lock', 2000000));
  if (manifest?.format !== 1 || lock?.format !== 1) throw Error('Unsupported package format.');
  const { name, dependencies } = manifest;
  validate(name, lock.sources, dependencies);
  return { name, sources: Object.assign(Object.create(null), lock.sources), manifest, lock };
}
function inspect(sources) {
  const dir = stat('modules');
  if (dir && !dir.isDirectory()) throw Error('Expected a modules directory.');
  return Object.keys(sources)
    .sort()
    .map((id) => {
      const file = fileFor(id);
      const status = !stat(file) ? 'missing' : read(file) === sources[id] ? 'ok' : 'modified';
      return { id, sha256: hash(sources[id]), status };
    });
}
// Stage all writes first. On an ordinary I/O error restore the old files in reverse order.
function commit(changes) {
  if (!changes.length) return;
  const tmp = fs.mkdtempSync('.rai-stage-');
  const applied = [];
  let created = false,
    keep = false;
  try {
    for (const [i, [, body]] of changes.entries())
      if (body !== null) fs.writeFileSync(path.join(tmp, 'new' + i), body, { flag: 'wx' });
    if (
      changes.some(([f, s]) => s !== null && f.startsWith('modules' + path.sep)) &&
      !stat('modules')
    ) {
      fs.mkdirSync('modules');
      created = true;
    }
    for (const [i, [file, body, previous]] of changes.entries()) {
      const before = stat(file) ? read(file, 2000000) : null;
      if (before !== previous) throw Error(file + ' changed. No overwrite allowed.');
      const backup = path.join(tmp, 'old' + i);
      if (before !== null) fs.renameSync(file, backup);
      const op = { file, backup, exists: before !== null, written: false };
      applied.push(op);
      if (body !== null) {
        fs.renameSync(path.join(tmp, 'new' + i), file);
        op.written = true;
      }
    }
  } catch (e) {
    try {
      for (const op of applied.reverse()) {
        if (op.written) fs.unlinkSync(op.file);
        if (op.exists) fs.renameSync(op.backup, op.file);
      }
      if (created) fs.rmdirSync('modules');
    } catch {
      keep = true;
      throw Error('Recovery needed. Backups are in ' + tmp);
    }
    throw e;
  } finally {
    if (!keep) fs.rmSync(tmp, { recursive: true, force: true });
  }
}
function manage(cmd, args) {
  const init = cmd === 'init';
  if (init && (stat('rai.json') || stat('rai.lock')))
    throw Error('Project already exists. No files changed.');
  if (
    (init && args.length > 1) ||
    (['verify', 'list'].includes(cmd) && args.length) ||
    (['update', 'remove'].includes(cmd) && !args.length)
  )
    throw Error('Check command arguments with rai --help.');
  const previous = init ? { name: args[0] ?? 'my-robot', sources: Object.create(null) } : load();
  const { name, sources: old } = previous;
  const rows = inspect(old);
  if (cmd === 'list') return { name, packages: rows };
  const invalid = rows.find(
    (x) => x.status === 'modified' || (cmd === 'verify' && x.status !== 'ok'),
  );
  if (invalid)
    throw Error(
      invalid.id +
        ' is ' +
        invalid.status +
        '. Preserve edits elsewhere and run rai install to restore missing modules.',
    );
  if (cmd === 'verify') return { name, packages: rows };
  const sources = Object.assign(Object.create(null), old),
    pending = new Set();
  function add(id, body, indirect = false) {
    idFor(id);
    if (pending.has(id) && sources[id] !== body) throw Error('Conflicting inputs for ' + id + '.');
    if (Object.hasOwn(old, id) && old[id] !== body && (cmd !== 'update' || indirect))
      throw Error('Version conflict for ' + id + '. Use rai update with explicit sources.');
    if (cmd === 'update' && !indirect && !Object.hasOwn(old, id))
      throw Error('Install ' + id + ' first.');
    sources[id] = body;
    pending.add(id);
  }
  function builtin(id, indirect = false) {
    if (!catalog.has(id)) throw Error('Bundled choices are @rai/drive and @rai/limits.');
    for (const other of catalog.get(id)) builtin(other, true);
    add(id, read(path.join(__dirname, '..', 'packages', id + '.rai')), indirect);
  }
  if (cmd === 'remove') {
    for (const id of args) {
      idFor(id);
      if (!Object.hasOwn(sources, id)) throw Error('Unknown package ' + id + '.');
      delete sources[id];
    }
  } else if (!init) {
    if (args.length > 32) throw Error('Choose up to 32 packages.');
    for (const arg of args) {
      if (arg.startsWith('@rai/')) builtin(arg.slice(5));
      else {
        if (!arg.endsWith('.rai')) throw Error('Choose local .rai files or @rai/drive.');
        add(path.basename(arg, '.rai'), read(arg));
      }
    }
  }
  const dependencies = Object.fromEntries(
    Object.keys(sources)
      .sort()
      .map((k) => [k, hash(sources[k])]),
  );
  validate(name, sources, dependencies);
  const changes = [];
  for (const id of new Set([...Object.keys(old), ...Object.keys(sources)])) {
    const file = fileFor(id);
    const existing = stat(file) ? read(file) : null;
    if (existing !== null && existing !== old[id])
      throw Error('Unmanaged or modified module ' + id + '.');
    if (existing !== (sources[id] ?? null)) changes.push([file, sources[id] ?? null, existing]);
  }
  if (init || pending.size || cmd === 'remove') {
    for (const [file, data, oldData] of [
      ['rai.json', { ...previous.manifest, format: 1, name, dependencies }, previous.manifest],
      ['rai.lock', { ...previous.lock, format: 1, sources: sorted(sources) }, previous.lock],
    ]) {
      const before = init ? null : read(file, 2000000);
      if (!init && JSON.stringify(JSON.parse(before)) !== JSON.stringify(oldData))
        throw Error(file + ' changed while resolving packages.');
      if (before !== out(data)) changes.push([file, out(data), before]);
    }
  }
  commit(changes);
  return { name, packages: inspect(sources), files: changes.map((x) => x[0]) };
}
function packages(cmd, args, json) {
  const write = !['list', 'verify'].includes(cmd);
  if (write) fs.mkdirSync('.rai-busy');
  try {
    const result = manage(cmd, args);
    if (json) console.log(JSON.stringify({ ok: true, ...result }));
    else {
      console.log(result.name + ' · ' + result.packages.length + ' locked · ' + cmd + ' OK');
      for (const row of result.packages)
        console.log(row.id + '  ' + row.status + '  ' + row.sha256.slice(0, 12));
    }
  } finally {
    if (write) fs.rmdirSync('.rai-busy');
  }
}
module.exports = { packages };
