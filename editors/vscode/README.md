# Rai for Visual Studio Code

Write embedded control or small inference programs in English or Bangla. This extension includes a local copy of the Rai compiler. It needs no account, network connection or separate language server.

## Install from the project ZIP

In VS Code, open Extensions, choose **… → Install from VSIX…** and select `downloads/rai-language-0.10.0.vsix`. Open a file ending in .rai. The lower right corner should say **Rai**. If needed, use **Change Language Mode**.

## First simulation

~~~rai
use motion
input distance: u16 = 42cm
output pwm = motion.duty(distance, 15cm)
~~~

Choose **Rai: Simulate One Tick** from the Command Palette or press the play button. The Rai output channel should show `pwm = 135`. Change 42cm to 10cm and simulate again for 0. Each run starts from the initial state and uses the defaults in your editor. It never flashes a board.

Use **Rai: View Generated C99** to inspect a new unsaved C document beside your program. Save it where you want. Both commands use the active buffer.

## Editing

- Hover over a name to inspect its declaration. Use **Go to Definition** for a local declaration or imported project function. The Outline lists named declarations.
- Type a dot after an imported module for function completions. Edit a module in a second tab to see changes in its callers. Reopen a caller after modifying dependencies outside VS Code.
- **Format Document** preserves existing CRLF line endings. Try snippets `rai-track`, `rai-robot`, `rai-neuron` and `rai-distance-bn`.
- In Restricted Mode only open documents and built-in modules are available. In a trusted folder the compiler can also read regular .rai files in the sibling modules directory.

Navigation is a lightweight lexical index. It shows the first matching declaration and does not resolve every nested scope. The CLI provides a separate `rai lsp --stdio` command for other editors. Both use the same analysis code.
