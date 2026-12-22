# CodeMirror Mode Luau

[![npm](https://img.shields.io/npm/dm/codemirror-mode-luau.svg)](https://www.npmjs.com/package/codemirror-mode-luau)

[Luau](https://luau.org) syntax highlighting and indentation for [CodeMirror 5](https://codemirror.net/5/). CodeMirror 6 is not supported.

## Usage

```sh
npm install codemirror@5 codemirror-mode-luau
```

```js
import CodeMirror from "codemirror";
import "codemirror/lib/codemirror.css";
import "codemirror-mode-luau";

CodeMirror.fromTextArea(document.getElementById("code"), {
    mode: "luau", // or "text/x-luau"
    lineNumbers: true,
    indentUnit: 4, // CodeMirror defaults to 2
});
```

The mode also works with the `matchbrackets`, `closebrackets`, `comment`, `indent-fold` and `show-hint` addons.

## Tokens

These are standard CodeMirror styles, so existing themes work. Each one becomes a `cm-` class, such as `cm-keyword`.

| Style        | Used for                                                                         |
| ------------ | -------------------------------------------------------------------------------- |
| `keyword`    | `local`, `function`, `const`, `class`, `export`, ...                             |
| `atom`       | `true`, `false`, `nil`                                                           |
| `type`       | Names in type annotations and type declarations                                  |
| `def`        | Declared variables, constants, functions, classes, parameters and loop variables |
| `property`   | Table fields, class fields and methods                                           |
| `variable`   | Other identifiers                                                                |
| `variable-2` | References to parameters and local variables                                     |
| `builtin`    | Luau and Roblox globals, standard libraries and their members                    |
| `number`     | Integers and floats                                                              |
| `string`     | Quoted strings and `[[long strings]]`                                            |
| `string-2`   | Interpolated strings and escape sequences                                        |
| `comment`    | Comments                                                                         |
| `meta`       | Attributes such as `@native`, and `...`                                          |
| `operator`   | Operators                                                                        |
| `error`      | Malformed numbers, invalid escapes and characters that Luau does not allow       |

## Development

This project uses [Bun](https://bun.sh).

```sh
bun install
bun run build  # Build to dist
bun run format # Format with oxfmt
```

For a demo, run the build and open `index.html` in a browser.
