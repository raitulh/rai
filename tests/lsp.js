'use strict';
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { pathToFileURL } = require('node:url'),
  { spawnSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const encode = (raw) => Buffer.from('Content-Length: ' + Buffer.byteLength(raw) + '\r\n\r\n' + raw);
function packet(method, params, id) {
  return encode(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
}
function parse(output) {
  const messages = [];
  while (output.length) {
    const i = output.indexOf('\r\n\r\n');
    assert.ok(i > 0);
    const h = output.subarray(0, i).toString();
    assert.match(h, /^Content-Length: \d+$/);
    const n = Number(h.split(':')[1]),
      end = i + 4 + n;
    assert.ok(end <= output.length);
    messages.push(JSON.parse(output.subarray(i + 4, end)));
    output = output.subarray(end);
  }
  return messages;
}
async function test() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'Rai editor '));
  try {
    const entry = path.join(tmp, 'গাড়ি.rai'),
      uri = pathToFileURL(entry).href;
    fs.mkdirSync(path.join(tmp, 'modules'));
    fs.writeFileSync(path.join(tmp, 'modules/gain.rai'), 'fn twice(x) => x * 2');
    const mod = pathToFileURL(path.join(tmp, 'modules/gain.rai')).href;
    const source = 'use gain\r\nইনপুট মান=২১\r\nআউটপুট ফল=gain.twice(মান)';
    const d = { uri },
      at = (line, character) => ({ textDocument: d, position: { line, character } });
    const lookup = (method, line, character, id) =>
      packet('textDocument/' + method, at(line, character), id);
    const call = (method, id) => packet('textDocument/' + method, { textDocument: d }, id);
    const change = (text, version) =>
      packet('textDocument/didChange', {
        textDocument: { uri, version },
        contentChanges: [{ text }],
      });
    const packets = [
      packet('textDocument/hover', at(0, 0), 0),
      packet('initialize', {}, 1),
      packet('initialized', {}),
      packet('textDocument/didOpen', {
        textDocument: { uri, text: source, version: 1, languageId: 'rai' },
      }),
      lookup('completion', 2, source.split('\n')[2].indexOf('twice'), 2),
      lookup('hover', 2, source.split('\n')[2].indexOf('twice') + 1, 3),
      lookup('definition', 2, source.split('\n')[2].indexOf('twice') + 1, 4),
      lookup('definition', 2, source.split('\n')[2].lastIndexOf('মান') + 1, 5),
      call('formatting', 6),
      call('documentSymbol', 7),
      packet('textDocument/didOpen', {
        textDocument: { uri: mod, text: 'fn twice(x) => x +', version: 1 },
      }),
      packet('textDocument/didClose', { textDocument: { uri: mod } }),
      change('let speed:u8 = 300', 2),
      change('print 0', 1),
      change('print 5', 3),
      change('x'.repeat(192001), 4),
      change('print 8', 5),
      call('documentSymbol', 8),
      packet('unsupported', {}, 9),
      encode('{invalid'),
      packet('textDocument/didClose', { textDocument: d }),
      packet('shutdown', {}, 10),
      packet('initialize', {}, 11),
      packet('exit'),
    ];
    const child = spawn(process.execPath, ['rai.js', 'lsp', '--stdio'], { timeout: 15000 });
    const chunks = [],
      errors = [];
    child.stdout.on('data', (b) => chunks.push(b));
    child.stderr.on('data', (b) => errors.push(b));
    const done = once(child, 'close');
    const batch = Buffer.concat(packets),
      split = batch.indexOf(Buffer.from('ইনপুট')) + 1;
    child.stdin.write(batch.subarray(0, 9));
    child.stdin.write(batch.subarray(9, split));
    await new Promise((resolve) => setImmediate(resolve));
    child.stdin.end(batch.subarray(split));
    assert.equal((await done)[0], 0, Buffer.concat(errors).toString());
    const messages = parse(Buffer.concat(chunks)),
      resp = (id) => messages.find((m) => m.id === id);
    assert.equal(resp(0).error.code, -32002);
    assert.equal(resp(1).result.capabilities.positionEncoding, 'utf-16');
    assert.deepEqual(
      resp(2).result.map((x) => x.label),
      ['twice'],
    );
    assert.equal(resp(3).result.contents.value, 'fn twice(x)');
    assert.equal(resp(4).result.uri, mod);
    assert.equal(resp(5).result.location, undefined);
    assert.deepEqual(resp(5).result.range.start, { line: 1, character: 6 });
    assert.ok(resp(6).result[0].newText.includes('মান = ২১\r\n'));
    assert.deepEqual(
      resp(7).result.map((x) => x.name),
      ['gain', 'মান', 'ফল'],
    );
    assert.deepEqual(resp(8).result, []);
    assert.equal(resp(9).error.code, -32601);
    assert.equal(resp(null).error.code, -32700);
    assert.equal(resp(10).result, null);
    assert.equal(resp(11).error.code, -32600);
    const events = messages.filter((x) => x.method && x.params.uri === uri).map((x) => x.params);
    assert.deepEqual(
      events.map((e) => e.version),
      [1, 1, 1, 2, 3, 4, 5, undefined],
    );
    assert.deepEqual(
      events.map((e) => e.diagnostics.length),
      [0, 1, 0, 1, 0, 1, 0, 0],
    );
    assert.match(events[1].diagnostics[0].message, /gain.rai/);
    for (const input of [
      packet('exit'),
      Buffer.from('Content-Length: 3000000\r\n\r\n'),
      Buffer.from('Content-Length: 5\r\nContent-Length: 6\r\n\r\n'),
    ]) {
      const r = spawnSync(process.execPath, ['rai.js', 'lsp'], { input, timeout: 8000 });
      assert.equal(r.status, 1);
    }
    console.log(
      'OK | stdio LSP lifecycle, UTF-16, Bangla, edits, stale versions, unsaved modules, navigation, recovery and frame bounds',
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
