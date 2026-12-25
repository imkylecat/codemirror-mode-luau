# Changelog

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.1.2] - 2026-12-25

### Fixed

- Type errors in projects that expect the import to be untyped, as in 1.0.

## [1.1.1] - 2026-12-22

### Added

- Changelog.
- Automatic GitHub releases.

## [1.1.0] - 2026-12-22

### Added

- Auto indentation.
- Classes, exported values, conditional bindings, type functions and attribute lists.
- `nil`, `break`, `continue`, long strings and all number formats.
- Local variable, parameter and library member highlighting.
- Errors for invalid escapes, numbers and characters.
- Support for the bracket, comment, fold and hint addons.

### Changed

- Rewritten in TypeScript.
- Uses standard CodeMirror styles, so existing themes work.
- Ships as a minified CommonJS build.
- CodeMirror 5 is now a peer dependency.

## [1.0.10] - 2026-08-16

Only on GitHub Packages.

### Added

- `const` keyword.

## [1.0.9] - 2026-01-04

### Added

- Attributes such as `@native`.

### Removed

- Demo and config files from the package.

## [1.0.8] - 2025-12-29

### Fixed

- GitHub Packages permissions.

## [1.0.7] - 2025-12-29

### Changed

- GitHub Packages name is now `@imkylecat/codemirror-mode-luau`.

## [1.0.6] - 2025-12-29

### Changed

- GitHub Packages access is now public.

## [1.0.5] - 2025-12-29

### Fixed

- GitHub Packages registry URL.

## [1.0.4] - 2025-12-29

### Added

- `buffer` global.

## [1.0.3] - 2025-12-29

### Added

- Highlighting inside string interpolation.

### Changed

- `true` and `false` use the `atom` style.

### Fixed

- Names starting with `self` no longer highlight as `self`.

## [1.0.2] - 2024-07-29

### Added

- Parameter highlighting.
- `#` operator.

### Changed

- `self` has its own style.

## [1.0.1] - 2024-07-29

### Added

- `newproxy` global.

## [1.0.0] - 2024-07-29

### Added

- `setmetatable` and `getmetatable` globals.

## 0.0.21 - 2024-07-29

### Added

- Union types.
- Type annotations outside `local`.

### Fixed

- Method calls no longer highlight as types.

## 0.0.20 - 2024-07-29

### Changed

- Type annotations only highlight after `local` names.

## 0.0.19 - 2024-07-29

### Added

- `export`, `type` and `self` keywords.
- Type declaration names.
- `Vector2`, `Vector3`, `UDim` and `UDim2` globals.
- More operators.

## 0.0.18 - 2024-07-29

### Fixed

- Missing `codemirror` import.

## 0.0.17 - 2024-07-29

### Added

- Type annotations, operators and brackets.
- `game`, `pairs` and `ipairs` globals.

### Removed

- Table key highlighting.

## 0.0.16 - 2024-07-29

### Added

- Nested tables.

## 0.0.15 - 2024-07-29

### Added

- Table key highlighting.

## 0.0.14 - 2024-07-29

### Added

- Backtick strings.

## 0.0.13 - 2024-07-29

### Added

- `true` and `false`.

## 0.0.12 - 2024-07-29

### Added

- Globals such as `print` and `math`.

## 0.0.11 - 2024-07-29

### Fixed

- Multiline comments.

## 0.0.10 - 2024-07-29

### Added

- Variables and block comments.
- `text/x-lua` MIME type.

### Changed

- License is now MIT.

### Fixed

- Keyword and string highlighting.

## 0.0.9 - 2024-04-25

### Changed

- Debug build. Not usable.

## 0.0.8 - 2024-04-25

### Removed

- Keyword and string highlighting.
- Debug logging.

## 0.0.7 - 2024-04-25

### Added

- Debug logging.

## 0.0.6 - 2024-04-25

### Fixed

- Number highlighting.

## 0.0.5 - 2024-04-25

### Changed

- Mode name is `luau` again.

## 0.0.4 - 2024-04-25

### Changed

- Mode name is now `lua`.

## 0.0.3 - 2024-04-25

### Changed

- Simpler type declaration.

## 0.0.2 - 2024-04-25

### Changed

- Number matching.

## 0.0.1 - 2024-04-25

### Added

- Number highlighting.

## 0.0.0 - 2024-04-25

### Added

- Keywords, strings and comments.

[1.1.2]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.1.1...1.1.2
[1.1.1]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.1.0...1.1.1
[1.1.0]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.0.10...1.1.0
[1.0.10]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.0.9...1.0.10
[1.0.9]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.0.8...1.0.9
[1.0.8]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.0.7...1.0.8
[1.0.7]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.0.6...1.0.7
[1.0.6]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.0.5...1.0.6
[1.0.5]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.0.4...1.0.5
[1.0.4]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.0.3...1.0.4
[1.0.3]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.0.2...1.0.3
[1.0.2]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.0.1...1.0.2
[1.0.1]: https://github.com/imkylecat/codemirror-mode-luau/compare/1.0.0...1.0.1
[1.0.0]: https://github.com/imkylecat/codemirror-mode-luau/releases/tag/1.0.0
