'use strict';
const v = require('vscode');
const { service, folder } = require('./service');
const position = (p) => new v.Position(p.line, p.character);
const range = (r) => new v.Range(position(r.start), position(r.end));
exports.activate = (context) => {
  const diagnostics = v.languages.createDiagnosticCollection('rai');
  const output = v.window.createOutputChannel('Rai');
  const docs = () => v.workspace.textDocuments.filter((d) => d.languageId === 'rai');
  function api(doc) {
    return service(doc.uri.toString(), doc.getText(), {
      disk: v.workspace.isTrusted,
      text: (uri) =>
        docs()
          .find((d) => d.uri.toString() === uri)
          ?.getText(),
    });
  }
  function check(doc) {
    if (doc.languageId !== 'rai') return;
    diagnostics.set(
      doc.uri,
      api(doc)
        .diagnostics()
        .map(
          (e) =>
            new v.Diagnostic(
              range(e.range),
              e.message,
              e.severity === 2 ? v.DiagnosticSeverity.Warning : v.DiagnosticSeverity.Error,
            ),
        ),
    );
  }
  function refresh(doc, closed = false) {
    if (doc.languageId !== 'rai') return;
    if (closed) diagnostics.delete(doc.uri);
    else check(doc);
    const root = folder(doc.uri.toString());
    if (root) for (const d of docs()) if (d !== doc && root === folder(d.uri.toString())) check(d);
  }
  const action = (name, fn) =>
    v.commands.registerCommand(name, async () => {
      const doc = v.window.activeTextEditor?.document;
      if (doc?.languageId !== 'rai')
        return v.window.showInformationMessage('Open a .rai file first.');
      try {
        await fn(api(doc));
      } catch (e) {
        v.window.showErrorMessage(
          'Rai · ' +
            (e.module ? e.module + '.rai ' : '') +
            'line ' +
            (e.line || 1) +
            ' · ' +
            e.message,
        );
      }
    });
  context.subscriptions.push(
    output,
    diagnostics,
    v.workspace.onDidOpenTextDocument((d) => refresh(d)),
    v.workspace.onDidChangeTextDocument((e) => refresh(e.document)),
    v.workspace.onDidCloseTextDocument((d) => refresh(d, true)),
    v.workspace.onDidGrantWorkspaceTrust(() => docs().forEach(check)),
    v.languages.registerCompletionItemProvider(
      'rai',
      {
        provideCompletionItems(doc, pos) {
          return api(doc)
            .complete(pos)
            .map((x) => {
              const kind = { 3: 'Function', 9: 'Module', 6: 'Variable' }[x.kind] || 'Keyword';
              const item = new v.CompletionItem(x.label, v.CompletionItemKind[kind]);
              item.detail = x.detail;
              return item;
            });
        },
      },
      '.',
    ),
    v.languages.registerDocumentFormattingEditProvider('rai', {
      provideDocumentFormattingEdits(doc) {
        return api(doc)
          .format()
          .map((e) => v.TextEdit.replace(range(e.range), e.newText));
      },
    }),
    v.languages.registerHoverProvider('rai', {
      provideHover(doc, pos) {
        const found = api(doc).lookup(pos);
        if (found) return new v.Hover({ language: 'rai', value: found.info }, range(found.range));
      },
    }),
    v.languages.registerDefinitionProvider('rai', {
      provideDefinition(doc, pos) {
        const target = api(doc).lookup(pos)?.location;
        if (target) return new v.Location(v.Uri.parse(target.uri), range(target.range));
      },
    }),
    v.languages.registerDocumentSymbolProvider('rai', {
      provideDocumentSymbols(doc) {
        return api(doc).symbols.map(
          (x) =>
            new v.DocumentSymbol(
              x.name,
              x.signature,
              v.SymbolKind[
                { 2: 'Module', 12: 'Function', 10: 'Enum', 23: 'Struct' }[x.kind] || 'Variable'
              ],
              range(x.range),
              range(x.range),
            ),
        );
      },
    }),
    action('rai.simulate', (a) => {
      const { result, info } = a.simulate();
      output.clear();
      output.appendLine('One simulated tick · ' + info.scratchBytes + ' B native scratch');
      for (const x of result.traces)
        output.appendLine((x.label ? x.label + ' = ' : '') + x.value + x.unit);
      for (const x of result.ports) output.appendLine(x.name + ' = ' + x.value + x.unit);
      output.show(true);
    }),
    action('rai.showC', async (a) => {
      const doc = await v.workspace.openTextDocument({ language: 'c', content: a.c99() });
      await v.window.showTextDocument(doc, { viewColumn: v.ViewColumn.Beside, preview: true });
    }),
  );
  docs().forEach(check);
};
