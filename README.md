# Diff by Taedonn

Compare JSON, text, SQL, XML and YAML in your browser. **Your input is never sent to a server.**

**[diff.taedonn.com](https://diff.taedonn.com)**

## Features

Paste two texts or open two files, and press Compare or Ctrl+Enter. The differences are highlighted side by side, with equal lines next to each other. Step through them with the arrow buttons, and keep editing: the result follows along. The editors have syntax highlighting, code folding, search, dark mode, full width and an adjustable height.

**JSON**

- Compares values, so layout, escape sequences and spellings such as `1` and `1.0` make no difference
- Key order is ignored, or compared if you want
- Added, removed and changed values with their path, such as `users[1].name`
- Array elements are matched by similarity, so one removed element does not change all that follow
- Large integers are compared digit by digit

**Text**

- Compares line by line and marks the words that differ
- Can ignore whitespace, case or both

**SQL, XML and YAML**

- Both sides are formatted first, so that only real changes remain
- SQL keywords are compared regardless of case, in 8 dialects
- Syntax errors in XML and YAML marked as you type

## Privacy

Comparing runs entirely in your browser. The site is a set of static files with no backend. The site's own cookies only store your preferences, such as the theme and key order, and never your input. Ads come from Google AdSense and visits are counted with Google Analytics. Both load scripts from Google and may set their own cookies.

Found a bug or have an idea? [Open an issue](https://github.com/taedonn/diff-by-taedonn/issues).

## License

Copyright (c) 2026 [taedonn](https://github.com/taedonn)

Licensed under the [GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a website, you must offer its source code to its users under the same license.
