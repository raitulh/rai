'use strict';
const fs = require('fs'),
  path = require('path'),
  rai = require('..');
process.chdir(path.join(__dirname, '..'));
const read = (p) => fs.readFileSync(p, 'utf8');
const examples = {};
const pinned = [
  'track',
  'track-bn',
  'wheels',
  'wheels-bn',
  'ramp-drive',
  'feedback',
  'shared',
  'edges',
  'edges-bn',
  'ai',
  'ai-bn',
  'imported',
  'bench16',
  'sparse16',
  'low-precision',
  'dense-int8',
  'rover',
  'rover-bn',
  'robot',
  'classifier',
  'neuron',
  'hello',
  'motor',
  'bangla',
  'fixed',
  'pulse',
  'filter',
  'voltage',
];
const entries = fs
  .readdirSync('examples')
  .filter((s) => s.endsWith('.rai'))
  .map((f) => f.slice(0, -4))
  .sort();
for (const k of new Set([...pinned, ...entries])) {
  const source = read('examples/' + k + '.rai');
  rai.run(source);
  examples[k] = source;
}
const lib = [
  'src/parser',
  'src/layout',
  'src/modules',
  'src/math',
  'src/compiler',
  'src/c99',
  'src/sdk',
  'src/sim',
  'src/inference',
  'index',
]
  .map((k) => {
    const code = read(k + '.js')
      .replaceAll("require('../package.json')", "require('./package.json')")
      .replaceAll("require('./src/", "require('./")
      .replaceAll('require("./src/', 'require("./');
    return (
      'mods[' +
      JSON.stringify('./' + k.split('/').at(-1)) +
      '] = (module,require)=>{\n' +
      code +
      '\n};'
    );
  })
  .join('\n');
const wrap =
  'const Rai=(()=>{const mods=Object.create(null), cache=Object.create(null);cache["./package.json"]=' +
  JSON.stringify({ version: rai.version }) +
  ';\n' +
  lib +
  '\nfunction get(k){if(cache[k])return cache[k];const m={exports:{}};mods[k](m,get);return cache[k]=m.exports}return get("./index")})();';
const script =
  wrap +
  '\nconst examples=' +
  JSON.stringify(examples).replace(/</g, '\\u003c') +
  ';\n' +
  read('ui/app.js');
const html = read('ui/index.html')
  .replace('/*STYLE*/', () => read('ui/style.css'))
  .replace('/*SCRIPT*/', () => script);
if (!html.includes('const Rai=') || !html.includes('const examples='))
  throw Error('Incomplete bundle');
fs.writeFileSync('Rai-Playground.html', html);
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', html);
fs.writeFileSync('boards/src/robot.h', rai.emitSDK(examples.robot));
console.log(entries.length + ' examples, standalone HTML and robot.h built');
fs.writeFileSync('editors/vscode/engine.js', wrap + '\nmodule.exports=Rai;\n');
fs.writeFileSync('docs/index.html', html);
fs.copyFileSync('editors/vscode/engine.js', 'python/rai/engine.js');
fs.writeFileSync('boards/src/bench16.h', rai.emitC(examples.bench16));
require('./learn');
const direct = rai.compile(examples.wheels);
const kernel = require('../src/rv32').generate(direct, 'S').bytes;
fs.writeFileSync('boards/src/wheels.S', '#ifdef RAI_DIRECT_RV32\n' + kernel + '#endif\n');
fs.writeFileSync(
  'boards/src/wheels.h',
  [
    '/* Generated from examples/wheels.rai. All buffers hold 32-bit words. */',
    '#define WHEEL_SCRATCH_WORDS ' + direct.layout.words,
    'extern "C" int32_t rai_rv32_tick(const int32_t*, int32_t*, int32_t*, int32_t*, uint32_t);',
    '',
  ].join('\n'),
);
