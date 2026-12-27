# Rai developer tools

## Install once

Extract the source ZIP or check out the preview branch. With Node.js 20+ and npm, run the following in the directory containing package.json.

~~~sh
npm run setup
rai --version
rai demo
~~~

Setup packs this local checkout, installs it in the global npm prefix and checks the version and a simulation. It works offline and skips package lifecycle scripts. It can replace a previous global installation of rai-embedded. Uninstall with `npm uninstall -g rai-embedded`.

For a separate install, use `npm run setup -- --prefix ./rai-tools` and add the printed executable directory to PATH. On Windows this is the prefix itself. On Linux and macOS it is the bin directory under the prefix. You can also run `node rai.js demo` directly from the source folder.

## Start a rover project

In a new empty folder, run the commands below. The project name is a label. All files are created in the current directory.

~~~sh
rai init rover
rai install @rai/drive
rai list
rai verify
~~~

The drive module depends on limits. The CLI installs both under modules. Save this as main.rai next to rai.json.

~~~rai
use drive
input distance: u16 = 42cm
output pwm = drive.duty(distance, 15cm)
~~~

Run `rai main.rai`. The input is 420 mm. The function subtracts 150 mm, halves the gap and clamps to an unsigned byte. Expect 135. Try 10cm and 100cm to see the two limits, 0 and 255. These are simulator values only.

## Share exact versions

Commit rai.json with rai.lock. The manifest records SHA-256 digests and the lock contains the exact module sources. Review both before sharing. Anyone with the lock can read those sources. Hashes check consistency and do not establish who wrote a module.

| Command | Effect |
| --- | --- |
| `rai install` | Recreate missing files from the lock without a network connection |
| `rai list --json` | Inspect module names, digests and installed status |
| `rai verify` | Check the graph and fail on missing or changed module files |
| `rai install ../lib/control.rai ../lib/gain.rai` | Add local modules in one transaction, using filenames as module names |
| `rai update ../lib/gain.rai` | Explicitly replace a previously locked module and recompute its digest |
| `rai remove drive limits` | Remove both locked modules if no remaining locked module imports them |

The offline catalog includes @rai/drive and @rai/limits. Supply local dependencies together if they are not locked yet. This preview has no remote registry or automatic version negotiation. The older `rai add` command copies unmanaged files separately. The manager checks imports between locked modules. After changing dependencies, run `rai check main.rai` to check the application too.

A project supports up to 32 locked modules and 192,000 UTF-16 code units of locked source, subject to compiler limits. To keep edits, move modified module files outside modules before restoring, then use `rai update` with the saved sources. Writes are staged with rollback on ordinary I/O failures. If the process was interrupted, confirm it has stopped and back up the directory including any .rai-stage-* files before removing a stale .rai-busy directory. Inspect the manifest and lock together, then run `rai verify`.

## Connect your editor

For VS Code, follow the [extension guide](../editors/vscode/README.md). It ships its own compiler. The CLI and an external language server are optional for that extension.

For another LSP client, configure the command as `["rai", "lsp", "--stdio"]`, map *.rai to language ID `rai` and use full document sync with UTF-16 positions. Use the project containing rai.json as the working folder. Start the server only for trusted local projects. It reads regular files from the modules directory beside the program and prefers open buffers. No TCP port is needed.

The server provides diagnostics, completion, hover, definition, document symbols and whole-document formatting. It handles up to 128 open documents and 2 MiB per incoming JSON-RPC message. Navigation uses the first matching declaration. Rename, full scope analysis and background indexing of unopened projects are outside this preview.
