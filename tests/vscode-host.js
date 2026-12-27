'use strict';
// Invoked inside the official VS Code extension development host.
const v = require('vscode'),
  assert = require('node:assert/strict');
exports.run = async () => {
  const extension = v.extensions.getExtension('raitulh.rai-language');
  assert.ok(extension);
  await extension.activate();
  const doc = await v.workspace.openTextDocument({
    language: 'rai',
    content: 'ইনপুট মান=২১\nআউটপুট উত্তর=মান*২',
  });
  await v.window.showTextDocument(doc);
  const position = new v.Position(1, doc.lineAt(1).text.indexOf('মান') + 1);
  const invoke = (command, ...args) =>
    v.commands.executeCommand('vscode.' + command, doc.uri, ...args);
  const definitions = await invoke('executeDefinitionProvider', position);
  assert.ok(definitions.some((x) => (x.range || x.targetRange).start.line === 0));
  const hovers = await invoke('executeHoverProvider', position);
  assert.ok(hovers.length);
  const symbols = await invoke('executeDocumentSymbolProvider');
  assert.ok(symbols.some((x) => x.name === 'মান'));
  const edits = await invoke('executeFormatDocumentProvider', { tabSize: 4, insertSpaces: true });
  assert.ok(edits.length);
  const list = await invoke('executeCompletionItemProvider', position);
  assert.ok(list.items.some((i) => i.label === 'মান'));
  await v.commands.executeCommand('rai.simulate');
  await v.window.showTextDocument(doc);
  await v.commands.executeCommand('rai.showC');
  assert.ok(
    v.workspace.textDocuments.some(
      (d) => d.languageId === 'c' && d.getText().includes('int32_t rai_tick'),
    ),
  );
  console.log(
    'OK | live VS Code extension host, Bangla navigation, formatting, completion, simulation and C preview',
  );
};
