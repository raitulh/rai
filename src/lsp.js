'use strict';
// LSP over stdio. Frame lengths count UTF-8 bytes. Source positions count UTF-16 code units.
const { service, folder } = require('../editors/vscode/service');
const { version } = require('../package.json');
const MAX = 2 * 1024 * 1024;
function start() {
  const docs = new Map();
  let initialized = false,
    stopping = false,
    closed = false,
    buffer = Buffer.alloc(0),
    needed = null;
  function send(data) {
    const json = JSON.stringify({ jsonrpc: '2.0', ...data });
    process.stdout.write('Content-Length: ' + Buffer.byteLength(json) + '\r\n\r\n' + json);
  }
  function stop(code) {
    closed = true;
    process.exitCode = code;
    process.stdin.pause();
    process.stdin.unref?.();
  }
  function open(uri) {
    const doc = docs.get(uri);
    if (!doc) throw Error('Document is not open.');
    return service(uri, doc.text, { disk: true, text: (url) => docs.get(url)?.text });
  }
  function publish(uri, diagnostics, version) {
    send({ method: 'textDocument/publishDiagnostics', params: { uri, version, diagnostics } });
  }
  function refresh(uri) {
    const dir = folder(uri);
    for (const [key, doc] of docs)
      if (key === uri || (dir && folder(key) === dir))
        publish(key, open(key).diagnostics(), doc.version);
  }
  function dispatch(msg) {
    if (
      !msg ||
      typeof msg !== 'object' ||
      msg.jsonrpc !== '2.0' ||
      typeof msg.method !== 'string'
    ) {
      if (msg?.result !== undefined || msg?.error !== undefined) return;
      send({ id: null, error: { code: -32600, message: 'Invalid request' } });
      return;
    }
    const { id, method, params: p } = msg;
    const fail = (code, message) => {
      if (id !== undefined) send({ id, error: { code, message } });
    };
    const ok = (result) => {
      if (id !== undefined) send({ id, result });
    };
    try {
      if (method === 'exit') return stop(stopping ? 0 : 1);
      if (stopping) return fail(-32600, 'Server shut down.');
      if (method === 'initialize') {
        if (initialized || id === undefined) return fail(-32600, 'Already initialized.');
        initialized = true;
        return ok({
          serverInfo: { name: 'Rai', version },
          capabilities: {
            positionEncoding: 'utf-16',
            textDocumentSync: { openClose: true, change: 1, save: true },
            hoverProvider: true,
            definitionProvider: true,
            documentSymbolProvider: true,
            documentFormattingProvider: true,
            completionProvider: { triggerCharacters: ['.'] },
          },
        });
      }
      if (!initialized) return fail(-32002, 'Initialize the server first.');
      if (method === 'shutdown') {
        stopping = true;
        return ok(null);
      }
      if (method === 'initialized' || method === '$/cancelRequest' || method === '$/setTrace')
        return;
      if (!method.startsWith('textDocument/')) return fail(-32601, 'Method not supported.');
      const doc = p?.textDocument,
        uri = doc?.uri;
      if (typeof uri !== 'string' || !uri || uri.length > 4096) throw Error('Invalid URI.');
      const prev = docs.get(uri);
      if (method === 'textDocument/didOpen' || method === 'textDocument/didChange') {
        const changed = method.endsWith('didChange');
        if (changed && prev && doc.version <= prev.version) return;
        const text = changed ? p.contentChanges?.at(-1)?.text : doc.text;
        if (
          typeof text !== 'string' ||
          !Number.isInteger(doc.version) ||
          (changed && p.contentChanges.some((e) => e.range))
        )
          throw Error('Expected full document sync.');
        if ((!prev && docs.size >= 128) || text.length > 192000) {
          docs.delete(uri);
          publish(
            uri,
            [
              {
                message: 'Limit of 128 open files and 192,000 characters per file.',
                severity: 1,
                source: 'Rai',
                range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
              },
            ],
            doc.version,
          );
          return;
        }
        docs.set(uri, { text, version: doc.version });
        return refresh(uri);
      }
      if (method === 'textDocument/didClose') {
        docs.delete(uri);
        publish(uri, []);
        return refresh(uri);
      }
      if (method === 'textDocument/didSave') return refresh(uri);
      const api = open(uri);
      if (method === 'textDocument/formatting') return ok(api.format());
      if (method === 'textDocument/documentSymbol')
        return ok(
          api.symbols.map(({ name, kind, range }) => ({ name, kind, location: { uri, range } })),
        );
      if (
        !['textDocument/completion', 'textDocument/definition', 'textDocument/hover'].includes(
          method,
        )
      )
        return fail(-32601, 'Method not supported.');
      if (
        ![p.position?.line, p.position?.character].every((x) => Number.isSafeInteger(x) && x >= 0)
      )
        throw Error('Invalid position.');
      if (method === 'textDocument/completion') return ok(api.complete(p.position));
      const value = api.lookup(p.position);
      if (method === 'textDocument/definition') return ok(value?.location ?? null);
      return ok(
        value ? { contents: { kind: 'plaintext', value: value.info }, range: value.range } : null,
      );
    } catch (e) {
      fail(-32602, e.message);
    }
  }
  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (!closed) {
      if (needed === null) {
        const index = buffer.indexOf('\r\n\r\n');
        if (index < 0) {
          if (buffer.length > 8192) stop(1);
          return;
        }
        if (index > 8192) return stop(1);
        const lens = buffer
          .subarray(0, index)
          .toString('ascii')
          .split('\r\n')
          .filter((l) => /^Content-Length:/i.test(l));
        if (lens.length !== 1 || !/^Content-Length:\s*\d+\s*$/i.test(lens[0])) return stop(1);
        needed = Number(lens[0].split(':')[1]);
        if (needed > MAX) return stop(1);
        buffer = buffer.subarray(index + 4);
      }
      if (buffer.length < needed) return;
      const body = buffer.subarray(0, needed);
      buffer = buffer.subarray(needed);
      needed = null;
      let msg;
      try {
        msg = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
      } catch {
        send({ id: null, error: { code: -32700, message: 'Invalid JSON' } });
        continue;
      }
      dispatch(msg);
    }
  });
  process.stdin.on('end', () => {
    if (!closed) stop(stopping ? 0 : 1);
  });
}
module.exports = { start };
