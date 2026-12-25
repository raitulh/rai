'use strict';
// Exercise providers against the minimal public VS Code interface they consume.
const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync('editors/vscode/extension.js', 'utf8');
const exportsUnderTest = {},
  providers = {},
  reports = [];
const fake = {
  Position: class {
    constructor(line, column) {
      this.line = line;
      this.column = column;
    }
    translate() {
      return this;
    }
  },
  Range: class {},
  Diagnostic: class {
    constructor(range, message, severity) {
      Object.assign(this, { message, severity });
    }
  },
  DiagnosticSeverity: { Warning: 1, Error: 2 },
  CompletionItemKind: { Variable: 1, Keyword: 2 },
  CompletionItem: class {
    constructor(label) {
      this.label = label;
    }
  },
  TextEdit: { replace: (r, s) => s },
  languages: {
    createDiagnosticCollection: () => ({ set: (uri, issues) => reports.push(issues) }),
    registerCompletionItemProvider: (id, p) => (providers.complete = p),
    registerDocumentFormattingEditProvider: (id, p) => (providers.format = p),
  },
  workspace: {
    textDocuments: [],
    onDidOpenTextDocument: (f) => (providers.open = f),
    onDidChangeTextDocument: (f) => (providers.change = f),
    onDidCloseTextDocument: (f) => (providers.close = f),
  },
};
const engine = require('../editors/vscode/engine.js');
require('node:vm').runInNewContext(source, {
  require: (name) => (name === 'vscode' ? fake : engine),
  exports: exportsUnderTest,
});
exportsUnderTest.activate({ subscriptions: [] });
const doc = {
  languageId: 'rai',
  uri: 'unit.rai',
  getText: () => 'speed=0\nsped=1',
  validatePosition: (p) => p,
  positionAt: (i) => i,
};
providers.open(doc);
assert.equal(reports[0][0].severity, 1);
assert.ok(providers.complete.provideCompletionItems(doc).some((o) => o.label === 'speed'));
assert.equal(providers.format.provideDocumentFormattingEdits(doc)[0], 'speed = 0\nsped = 1\n');
doc.getText = () => 'let speed:u8=300';
providers.change({ document: doc });
assert.equal(reports[1][0].severity, 2);
for (const example of Object.values(require('../editors/vscode/snippets.json')))
  engine.run(example.body.join('\n'));
console.log('OK | mock VS Code diagnostics, completion, formatter and snippets');
