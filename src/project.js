'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { lex, fail } = require('./parser');
const { library } = require('./modules');
const { compile } = require('./compiler');
function project(entry, read) {
  const dir = path.resolve(entry === '-' ? '.' : path.dirname(entry), 'modules');
  const sources = Object.create(null);
  const exists = (p) => {
    try {
      return fs.lstatSync(p);
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  };
  function checkDir() {
    const info = exists(dir);
    if (info && !info.isDirectory())
      throw Error('Use a regular modules directory, without symlinks.');
  }
  function loadModule(id) {
    if (Object.hasOwn(sources, id)) return sources[id];
    checkDir();
    const file = path.join(dir, id + '.rai');
    const info = exists(file);
    if (!info) return undefined;
    if (!info.isFile()) throw Error('Module ' + id + ' must be a regular file, without symlinks.');
    return (sources[id] = read(file));
  }
  function add(file) {
    if (!file.endsWith('.rai')) throw Error('Choose a local .rai file.');
    const id = path.basename(file, '.rai'),
      [first, last] = lex(id);
    if (
      id.length > 64 ||
      first.t !== 'name' ||
      first.k !== id ||
      last?.t !== 'end' ||
      Object.hasOwn(library, id)
    )
      fail(
        { line: 1, column: 1 },
        'Use an identifier as the module filename. Built-in names are reserved.',
      );
    checkDir();
    const dest = path.join(dir, id + '.rai');
    if (exists(dest)) throw Error('Module ' + id + ' already exists. No file changed.');
    const source = read(file);
    sources[id] = source;
    compile('use ' + id, { loadModule });
    if (!exists(dir)) fs.mkdirSync(dir);
    checkDir();
    fs.writeFileSync(dest, source, { flag: 'wx' });
    return dest;
  }
  return { loadModule, add, sources };
}
module.exports = { project };
