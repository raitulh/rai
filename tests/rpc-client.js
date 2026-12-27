'use strict';
// Optional interoperability test with Microsoft's JSON-RPC transport.
const rpc = require('vscode-jsonrpc/node'),
  assert = require('node:assert/strict'),
  { spawn } = require('node:child_process'),
  { once } = require('node:events');
const child = spawn(process.execPath, [process.argv[2] || 'rai.js', 'lsp', '--stdio'], {
  timeout: 12000,
  stdio: ['pipe', 'pipe', 'inherit'],
});
const done = once(child, 'close');
const client = rpc.createMessageConnection(
  new rpc.StreamMessageReader(child.stdout),
  new rpc.StreamMessageWriter(child.stdin),
);
async function test() {
  const events = [];
  client.onNotification('textDocument/publishDiagnostics', (args) => events.push(args));
  client.listen();
  const init = await client.sendRequest('initialize', {
    processId: null,
    rootUri: null,
    capabilities: {},
  });
  assert.equal(init.serverInfo.name, 'Rai');
  await client.sendNotification('initialized', {});
  const uri = 'untitled:বাংলা.rai',
    textDocument = { uri };
  await client.sendNotification('textDocument/didOpen', {
    textDocument: { uri, languageId: 'rai', version: 1, text: 'ইনপুট মান=২১\nদেখাও মান' },
  });
  const def = await client.sendRequest('textDocument/definition', {
    textDocument,
    position: { line: 1, character: 7 },
  });
  assert.equal(def.range.start.line, 0);
  assert.equal(def.range.start.character, 6);
  await client.sendNotification('textDocument/didChange', {
    textDocument: { uri, version: 2 },
    contentChanges: [{ text: 'output x:u8=300' }],
  });
  await client.sendRequest('shutdown');
  assert.equal(events[0].diagnostics.length, 0);
  assert.equal(events[1].diagnostics[0].severity, 1);
  await client.sendNotification('exit');
  assert.equal((await done)[0], 0);
  console.log('OK | vscode-jsonrpc real client round trip');
}
test()
  .catch((e) => {
    child.kill();
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => client.dispose());
