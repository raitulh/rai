'use strict';
const v = require('vscode');
const rai = require('./engine');
const symbols =
  'use struct enum motion.duty motion.enabled signal.clip signal.mean ব্যবহার গঠন তালিকা dense add_bias quantize dequantize half softmax input output track over state every print if else repeat as let set check fn trace dot8 matmul argmax relu sum len at raw i8 u8 u16 i16 i32 f32 q16 sat8 sat_i8 ইনপুট মসৃণ ধাপে দেখাও প্রতি'.split(
    ' ',
  );
exports.activate = (context) => {
  const diagnostics = v.languages.createDiagnosticCollection('rai');
  function check(doc) {
    if (doc.languageId !== 'rai') return;
    let issues = [];
    try {
      issues = rai.check(doc.getText()).warnings.map((w) => ({ ...w, warning: true }));
    } catch (e) {
      issues = [e];
    }
    diagnostics.set(
      doc.uri,
      issues.map((e) => {
        const start = doc.validatePosition(new v.Position((e.line || 1) - 1, (e.column || 1) - 1));
        return new v.Diagnostic(
          new v.Range(start, doc.validatePosition(start.translate(0, 1))),
          e.message,
          e.warning ? v.DiagnosticSeverity.Warning : v.DiagnosticSeverity.Error,
        );
      }),
    );
  }
  context.subscriptions.push(
    diagnostics,
    v.workspace.onDidOpenTextDocument(check),
    v.workspace.onDidChangeTextDocument((e) => check(e.document)),
    v.workspace.onDidCloseTextDocument((doc) => diagnostics.delete(doc.uri)),
    v.languages.registerCompletionItemProvider('rai', {
      provideCompletionItems(doc) {
        const names = Array.from(
          doc
            .getText()
            .matchAll(
              /^\s*(?:(?:let|input|output|state|track)\s+)?([\p{L}_][\p{L}\p{M}\p{N}_]*)\s*[:=]/gmu,
            ),
          (m) => m[1],
        );
        return [...new Set([...symbols, ...names])].map(
          (x) =>
            new v.CompletionItem(
              x,
              names.includes(x) ? v.CompletionItemKind.Variable : v.CompletionItemKind.Keyword,
            ),
        );
      },
    }),
    v.languages.registerDocumentFormattingEditProvider('rai', {
      provideDocumentFormattingEdits(doc) {
        const src = doc.getText();
        try {
          return [
            v.TextEdit.replace(
              new v.Range(doc.positionAt(0), doc.positionAt(src.length)),
              rai.format(src),
            ),
          ];
        } catch {
          return [];
        }
      },
    }),
  );
  v.workspace.textDocuments.forEach(check);
};
