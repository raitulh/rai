# Rai for VS Code

Copy this entire directory including engine.js into your VS Code extensions folder as `raitulh.rai-language-0.6.0`. Typical parent directories are `%USERPROFILE%\.vscode\extensions` on Windows and `~/.vscode/extensions` on macOS or Linux. Restart VS Code and open a .rai file. Select the Rai language mode if necessary.

Use Format Document, invoke completions inside an expression and try the `rai-track`, `rai-robot` or `rai-track-bn` snippet. This extension runs the bundled compiler in the extension host to provide diagnostics. Review the source before installation. It does not invoke a native compiler or send the document anywhere. Remove the folder and reload to uninstall.

This is a local preview. There is no Marketplace release or standalone LSP server. Regenerate the browser and extension engines from the repository root with `node tools/build.js`.
