# Contributing

English and Bengali reports are welcome. Describe the first line that surprised you, a small program with synthetic inputs, and the expected result. Avoid publishing private device logs. See [SECURITY.md](SECURITY.md) for sensitive issues.

Start with Node 20 or later and a GCC-compatible compiler. No runtime npm packages are required.

~~~sh
npm ci --ignore-scripts
npm run verify
node tools/bench.js
~~~

For cross tests, create a Python 3.11+ virtual environment, run `python -m pip install -r tests/requirements.txt` and then `python tests/cross.py`. For board work see [the serial bench guide](boards/README.md).

The sources are in src, ui and examples. Run `node tools/build.js` after editing to refresh the offline HTML, VS Code engine and board header. A language change should include a positive case, a negative case and C parity tests. Include commands and remaining gaps in your pull request. Contributions are under Apache-2.0.

Good first contributions include a Bengali lesson on fixed point, a sample stream from a documented sensor simulator, or a board report with repeatable timing measurements. Credit others' work and give respectful, specific feedback.
