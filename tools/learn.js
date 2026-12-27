'use strict';
const fs = require('node:fs');
const read = (file) => fs.readFileSync(file, 'utf8');
const html = read('ui/learn.html')
  .replace('/*RUNTIME*/', () => read('runtime/rai-wasm.mjs'))
  .replace('__WASM__', () => fs.readFileSync('runtime/track.wasm').toString('base64'))
  .replace('__WHEEL_MODULE__', () => fs.readFileSync('runtime/wheels.wasm').toString('base64'))
  .replace('__WHEEL_CODE__', () => read('examples/wheels.rai').trimEnd())
  .replace('__EDGES__', () => read('examples/edges.rai').trimEnd())
  .replace('__PROGRAM__', () => read('examples/track.rai').trimEnd());
fs.mkdirSync('docs/learn', { recursive: true });
fs.writeFileSync('docs/learn/index.html', html);
