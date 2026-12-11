# Changelog — @ruleflow-ts/dsl-core

## 0.11.0

### Added

- **`{{path}}` placeholders in string action parameters**: a string literal parameter such as
  `action('send_email', {'subject': 'Alerta {{customer.name}}'})` now gets each `{{path}}` replaced
  with the value at that path in the event. Same behavior and output as ruleflow-java 0.20.0.
  - Keys are matched like property references: exact key first, then ignoring case.
  - A missing path, a `null` value or a path through a non-object value becomes an empty string.
  - Numbers use `String(n)`; arrays and objects are written as JSON.
  - One single pass: placeholders inside inserted values are not replaced again.
- **HTML escaping for the `send_email` body**: values inserted into the `content` parameter of
  `send_email` are HTML-escaped (`& < > " '`). Every other parameter is not escaped.
- New exports: `interpolateActionParam`, `unescapeStringLiteralContent`, `hasPlaceholder`,
  `formatValue` and `escapeHtmlValue`.

### Changed

- A string literal parameter that contains a valid `{{path}}` placeholder now gets it replaced, and
  in it `\'` and `''` are read as an apostrophe. A string literal without a valid placeholder gives
  exactly the same output as 0.10.0.

## 0.10.0

`rule_body` now matches ruleflow-java. Version 0.9.0 was skipped: 0.10.0 is the
first release with these changes and is already published on npm.

### ⚠️ Breaking change

- A matched rule **without a `return_result`** (`'r' cond THEN action('x')` or a bare
  `'r' cond RETURN`) now returns **the rule name** as its result, as ruleflow-java does.
  Before, it returned `allow`. Any consumer that relied on `allow` for these rules must
  add an explicit `RETURN allow`.

### Added

- `expr` is optional: a rule without a condition always matches
  (`'init' SET $base = 0 CONTINUE`).
- `THEN actions CONTINUE`: the actions accumulate and evaluation continues with the
  next rule, the same as `actions CONTINUE`. The AST serializes it as `inlineActions`,
  so code generation round-trips it.
- `RETURN` without a result is accepted (see the breaking change above).

### Known issue

- In the serialized AST, a rule without a `return_result` (`THEN actions` or a bare
  `RETURN`) still shows `result.value = "allow"`, while the evaluator returns the rule name. Read the evaluation result, not the AST, to know what
  the rule returns.
