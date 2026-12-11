/**
 * Text helpers for string literal action parameters.
 *
 * TypeScript port of `ActionParamInterpolator` in ruleflow-java
 * (`com.gatekeeperx.ruleflow.visitors.ActionParamInterpolator`). Both must keep the same behavior.
 */

/**
 * A placeholder is `{{path}}`, where the path is one or more grammar `ID` segments joined by dots,
 * optionally padded with whitespace. Anything else, such as `{{1}}`, `{{ }}` or `{{a-b}}`, stays literal.
 * The whitespace class is spelled out so it matches Java's `\s` exactly.
 */
const PLACEHOLDER =
  /\{\{[ \t\n\x0B\f\r]*([a-zA-Z_][a-zA-Z_0-9]*(?:\.[a-zA-Z_][a-zA-Z_0-9]*)*)[ \t\n\x0B\f\r]*\}\}/g;

/** Same pattern without the global flag, so `test` keeps no state between calls. */
const PLACEHOLDER_ONCE = new RegExp(PLACEHOLDER.source);

/**
 * True when the text has at least one valid `{{path}}` placeholder. String literals without one keep the
 * exact output they had before interpolation existed.
 */
export function hasPlaceholder(text: string): boolean {
  return !!text && text.indexOf('{{') >= 0 && PLACEHOLDER_ONCE.test(text);
}

/**
 * Unescapes `\'` and `''` inside the content of a `string_literal` token (outer quotes already removed),
 * as defined by the `SQUOTA_STRING` lexer rule. Any other backslash sequence is kept as written.
 * Content without apostrophes is returned unchanged.
 */
export function unescapeStringLiteralContent(content: string): string {
  if (!content || content.indexOf("'") < 0) return content;
  let out = '';
  let i = 0;
  while (i < content.length) {
    const c = content[i];
    const hasNext = i + 1 < content.length;
    if (c === '\\' && hasNext) {
      const next = content[i + 1];
      out += next === "'" ? "'" : c + next;
      i += 2;
    } else if (c === "'" && hasNext && content[i + 1] === "'") {
      out += "'";
      i += 2;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Own-property lookup: exact key first, then ignoring case (same order as Java `MapUtils`). */
function findKey(obj: Record<string, unknown>, key: string): string | undefined {
  if (Object.prototype.hasOwnProperty.call(obj, key)) return key;
  const lowerKey = key.toLowerCase();
  return Object.keys(obj).find((k) => k.toLowerCase() === lowerKey);
}

function resolve(path: string, data: unknown): string {
  try {
    let current: unknown = data;
    for (const segment of path.split('.')) {
      if (!isPlainObject(current)) return '';
      const key = findKey(current, segment);
      if (key === undefined) return '';
      current = current[key];
    }
    return formatValue(current);
  } catch {
    return '';
  }
}

/**
 * Writes an event value as text. Same output as Java `ActionParamInterpolator.formatValue`:
 * null and undefined become an empty string, numbers use `String(n)` (`10`, `10.5`, `1e-7`),
 * arrays and objects are written as JSON, and anything else uses `String(value)`.
 */
export function formatValue(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value) ?? '';
    } catch {
      return '';
    }
  }
  return String(value);
}

/**
 * Replaces every `{{path}}` placeholder with the value found at that path in `data`.
 *
 * - Keys are matched like property references in expressions: exact key first, then ignoring case.
 * - A missing path, a null value or a path that walks through a non-object value becomes an empty string.
 * - Values are written with `formatValue`: scalars as text, arrays and objects as JSON.
 * - One single pass: placeholders inside inserted values are not interpolated again.
 * - Never throws.
 */
export function interpolateActionParam(text: string, data: unknown, escapeHtml = false): string {
  if (!text || text.indexOf('{{') < 0) return text;
  return text.replace(PLACEHOLDER, (_match, path: string) => {
    const value = resolve(path, data);
    return escapeHtml ? escapeHtmlValue(value) : value;
  });
}

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes `& < > " '` as HTML entities. Same output as Java `ActionParamInterpolator.escapeHtml`. */
export function escapeHtmlValue(value: string): string {
  if (!value) return value;
  return value.replace(/[&<>"']/g, (c) => HTML_ENTITIES[c]);
}
