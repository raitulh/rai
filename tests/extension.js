'use strict';
// Isolated provider tests. tests/vscode-host.js also runs in a real extension host in CI.
const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync('editors/vscode/extension.js', 'utf8');
const providers = {},
  commands = {},
  reports = [],
  logs = [],
  exportsUnderTest = {};
const fake = {
  Position: class {
    constructor(line, character) {
      Object.assign(this, { line, character });
    }
  },
  Range: class {
    constructor(start, end) {
      Object.assign(this, { start, end });
    }
  },
  Diagnostic: class {
    constructor(range, message, severity) {
      Object.assign(this, { range, message, severity });
    }
  },
  Hover: class {
    constructor(contents) {
      this.contents = contents;
    }
  },
  Location: class {
    constructor(uri, range) {
      Object.assign(this, { uri, range });
    }
  },
  DocumentSymbol: class {
    constructor(name) {
      this.name = name;
    }
  },
  Uri: { parse: (x) => x },
  SymbolKind: { Function: 12, Variable: 13 },
  DiagnosticSeverity: { Warning: 1, Error: 2 },
  CompletionItemKind: { Variable: 1, Keyword: 2, Function: 3, Module: 4 },
  CompletionItem: class {
    constructor(label) {
      this.label = label;
    }
  },
  TextEdit: { replace: (r, s) => s },
  ViewColumn: { Beside: 2 },
  window: {
    createOutputChannel: () => ({
      appendLine: (s) => logs.push(s),
      clear: () => (logs.length = 0),
      show: () => {},
    }),
    showTextDocument: (d) => logs.push(d.content),
    showErrorMessage: (m) => {
      throw Error(m);
    },
  },
  commands: { registerCommand: (name, fn) => (commands[name] = fn) },
  languages: {
    createDiagnosticCollection: () => ({
      set: (uri, issues) => reports.push(issues),
      delete: () => {},
    }),
    registerCompletionItemProvider: (id, p) => (providers.complete = p),
    registerDocumentFormattingEditProvider: (id, p) => (providers.format = p),
    registerDefinitionProvider: (id, p) => (providers.definition = p),
    registerHoverProvider: (id, p) => (providers.hover = p),
    registerDocumentSymbolProvider: (id, p) => (providers.outline = p),
  },
  workspace: {
    textDocuments: [],
    isTrusted: true,
    onDidGrantWorkspaceTrust: () => {},
    openTextDocument: async (d) => d,
    onDidOpenTextDocument: (f) => (providers.open = f),
    onDidChangeTextDocument: (f) => (providers.change = f),
    onDidCloseTextDocument: (f) => (providers.close = f),
  },
};
const engine = require('../editors/vscode/engine');
require('node:vm').runInNewContext(source, {
  require: (name) => (name === 'vscode' ? fake : require('../editors/vscode/service')),
  exports: exportsUnderTest,
});
exportsUnderTest.activate({ subscriptions: [] });
async function test() {
  const doc = {
    languageId: 'rai',
    uri: 'file:///robot/main.rai',
    getText: () => 'speed=0\nsped=1',
  };
  providers.open(doc);
  assert.equal(reports[0][0].severity, 1);
  assert.ok(providers.complete.provideCompletionItems(doc).some((o) => o.label === 'speed'));
  assert.equal(providers.format.provideDocumentFormattingEdits(doc)[0], 'speed = 0\nsped = 1\n');
  doc.getText = () => 'let speed:u8=300';
  providers.change({ document: doc });
  assert.equal(reports[1][0].severity, 2);
  doc.getText = () => 'use gain\noutput y=gain.twice(21)';
  const mod = {
    ...doc,
    uri: 'file:///robot/modules/gain.rai',
    getText: () => 'fn twice(x) => x*2',
  };
  fake.workspace.textDocuments = [doc, mod];
  fake.window.activeTextEditor = { document: doc };
  providers.change({ document: mod });
  assert.equal(reports.at(-1).length, 0);
  const pos = { line: 1, character: 15 };
  assert.equal(providers.definition.provideDefinition(doc, pos).uri, mod.uri);
  assert.equal(providers.hover.provideHover(doc, pos).contents.value, 'fn twice(x)');
  assert.equal(providers.outline.provideDocumentSymbols(doc).length, 2);
  assert.ok(providers.complete.provideCompletionItems(doc, pos).some((c) => c.label === 'twice'));
  await commands['rai.simulate']();
  assert.ok(logs.includes('y = 42'));
  await commands['rai.showC']();
  assert.match(logs.at(-1), /int32_t rai_tick/);
  for (const example of Object.values(require('../editors/vscode/snippets.json')))
    engine.run(example.body.join('\n'));
  console.log(
    'OK | VS Code provider mock, diagnostics, hover, symbols, definitions, simulation, C preview and snippets',
  );
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
