import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { Workflow, formatValue, interpolateActionParam, unescapeStringLiteralContent } from '@ruleflow-ts/dsl-core';

interface SharedCase {
  name: string;
  action?: string;
  field?: string;
  param: string;
  event: Record<string, unknown>;
  expected: string;
}

// Same file and same expected outputs as ruleflow-java (src/test/resources/action-interpolation-cases.json)
const fixtureBytes = fs.readFileSync(path.join(__dirname, 'fixtures', 'action-interpolation-cases.json'));
const shared: { cases: SharedCase[] } = JSON.parse(fixtureBytes.toString('utf8'));

// Both repos pin the same hash: a change in one copy fails until the other copy and both constants are updated.
const SHARED_FIXTURE_SHA256 = '11a5467ec316f64bfec7f410f8449b3a6a7e47af527ffcea0de517087e8eeb37';

const workflowWithParams = (params: string, actionName: string) => `workflow 'test'
  ruleset 'dummy'
    'rule_a' user_id = 15 return block with action('${actionName}', {${params}})
  default allow
end`;

function evaluateParams(
  params: string,
  event: Record<string, unknown>,
  actionName = 'send_email'
): Record<string, string> {
  const res = new Workflow(workflowWithParams(params, actionName)).evaluate({ ...event, user_id: 15 });
  expect(res.result, `warnings: ${JSON.stringify(res.warnings)}`).toBe('block');
  expect(res.actions).toHaveLength(1);
  expect(res.actions![0].name).toBe(actionName);
  return res.actions![0].params;
}

describe('action parameter interpolation: shared cases', () => {
  it('table is not empty', () => {
    expect(shared.cases.length).toBeGreaterThan(0);
  });
  it('fixture matches the ruleflow-java copy', () => {
    const sha256 = crypto.createHash('sha256').update(fixtureBytes).digest('hex');
    expect(sha256, 'fixture changed: copy it to ruleflow-java and update the hash in both repos').toBe(
      SHARED_FIXTURE_SHA256
    );
  });
  for (const c of shared.cases) {
    it(c.name, () => {
      const field = c.field ?? 'content';
      expect(evaluateParams(`'${field}': ${c.param}`, c.event, c.action)[field]).toBe(c.expected);
    });
  }
});

describe('action parameter interpolation: TypeScript specific', () => {
  it('interpolates subject and content together', () => {
    const params = evaluateParams(
      "'to': 'ops@example.com', 'subject': 'Alerta {{customer.name}}', 'content': 'Cliente {{customer.name}} con monto {{amount}}'",
      { customer: { name: 'Ana' }, amount: 250 }
    );
    expect(params).toEqual({ to: 'ops@example.com', subject: 'Alerta Ana', content: 'Cliente Ana con monto 250' });
  });

  it('writes values like ruleflow-java', () => {
    const params = evaluateParams(
      "'d': '{{decimal}}', 'l': '{{list}}', 'm': '{{map}}'",
      { decimal: 10.5, list: ['a', 'b'], map: { k: 'v', z: null, d: 3.0, arr: [1, 2] } },
      'notify'
    );
    expect(params).toEqual({ d: '10.5', l: '["a","b"]', m: '{"k":"v","z":null,"d":3,"arr":[1,2]}' });
  });

  it('formats values without throwing', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(formatValue(circular)).toBe('');
    expect(formatValue(null)).toBe('');
    expect(formatValue(undefined)).toBe('');
    expect(formatValue(1e21)).toBe('1e+21');
    expect(formatValue([Number.NaN, null])).toBe('[null,null]');
  });

  it('keeps the 0.10.0 apostrophe handling in literals without placeholders', () => {
    const params = evaluateParams(
      "'a': 'it''s', 'b': 'O\\'Brien', 'c': 'Code {{1}} it''s', 'd': 'it''s {{customer.name}}'",
      { customer: { name: 'Ana' } }
    );
    expect(params).toEqual({ a: "it''s", b: "O\\'Brien", c: "Code {{1}} it''s", d: "it's Ana" });
  });

  it('escapes only the send_email content', () => {
    const event = { v: `<b>&'"` };
    const email = evaluateParams("'to': '{{v}}', 'subject': '{{v}}', 'content': '{{v}}', 'other': '{{v}}'", event);
    expect(email).toEqual({ to: `<b>&'"`, subject: `<b>&'"`, content: '&lt;b&gt;&amp;&#39;&quot;', other: `<b>&'"` });
    expect(evaluateParams("'content': '{{v}}'", event, 'notify').content).toBe(`<b>&'"`);
  });

  it('does not resolve inherited object properties or walk into arrays', () => {
    const params = evaluateParams(
      "'a': '[{{customer.constructor}}]', 'b': '[{{customer.toString}}]', 'c': '[{{items.length}}]'",
      { customer: { name: 'Ana' }, items: ['x', 'y'] }
    );
    expect(params).toEqual({ a: '[]', b: '[]', c: '[]' });
  });

  it('never throws', () => {
    const throwing = new Proxy({}, {
      ownKeys() { throw new Error('boom'); },
      getOwnPropertyDescriptor() { throw new Error('boom'); },
    });
    expect(interpolateActionParam('Hola {{customer}}!', throwing)).toBe('Hola !');
    expect(interpolateActionParam('Hola {{customer}}!', null)).toBe('Hola !');
    expect(interpolateActionParam('Hola {{customer}}!', undefined)).toBe('Hola !');
    expect(interpolateActionParam('', {})).toBe('');
  });

  it('unescapes only escaped apostrophes', () => {
    expect(unescapeStringLiteralContent('abc')).toBe('abc');
    expect(unescapeStringLiteralContent("it\\'s")).toBe("it's");
    expect(unescapeStringLiteralContent("it''s")).toBe("it's");
    expect(unescapeStringLiteralContent('C:\\\\temp')).toBe('C:\\\\temp');
    expect(unescapeStringLiteralContent('')).toBe('');
  });

  it('keeps numbers, booleans, null and unquoted properties as before', () => {
    const params = evaluateParams(
      "'n': 10, 'd': 2.5, 'b': true, 'z': null, 'p': customer.name, 'q': amount",
      { customer: { name: 'Ana {{x}}' }, amount: 7 }
    );
    expect(params).toEqual({ n: '10', d: '2.5', b: 'true', z: 'null', p: 'Ana {{x}}', q: '7' });
  });

  it('does not affect SET variables or the decision', () => {
    const dsl = `workflow 'test'
  ruleset 'dummy'
    'rule_a' amount > 100 set $score = amount * 2 return block with action('send_email', {'content': 'Monto {{amount}}'})
  default allow
end`;
    const res = new Workflow(dsl).evaluate({ amount: 150 });
    expect(res.result).toBe('block');
    expect(res.actions![0].params.content).toBe('Monto 150');
    expect(res.variables?.score).toBeCloseTo(300);
  });
});

// Guarantee 1: parameters in use today (no {{path}} placeholder) give exactly the 0.10.0 output.
const CURRENT_PARAMS = [
  "'ops@example.com'",
  "'fraud-team@gatekeeperx.com,risk@gatekeeperx.com'",
  "'Transaccion sospechosa'",
  "'Se detecto una transaccion de alto riesgo. Revisar en la consola.'",
  "'high_risk'",
  "'tag-1'",
  "'vip,blocked,review'",
  "'__b64__PGgxPkFsZXJ0YTwvaDE+PHA+UmV2aXNhciBsYSB0cmFuc2FjY2lvbjwvcD4='",
  "'https://hooks.example.com/notify?source=ruleflow&level=2'",
  "'Monto > 1000 & pais = CO'",
  "'{curly} [brackets] (parens) $dollar #hash %percent'",
  "'linea1\\nlinea2'",
  "'C:\\\\ruta\\\\archivo'",
  "'Acentos: acción, información, niño'",
  "'  spaces around  '",
  "''",
  "'{MONITOR_NAME}'",
  "'single { brace and } brace'",
  '15',
  '0',
  '2.75',
  'true',
  'false',
  'null',
];

/** 0.10.0 behavior: only the outer quotes were removed. */
function legacyLiteral(token: string): string {
  if (token.length >= 2 && token.startsWith("'") && token.endsWith("'")) return token.substring(1, token.length - 1);
  return token;
}

describe('action parameter interpolation: compatibility with 0.10.0', () => {
  it('current parameters produce exactly the same output', () => {
    const params = [
      ...CURRENT_PARAMS.map((p, i) => `'p${i}': ${p}`),
      "'prop_simple': amount",
      "'prop_nested': customer.email",
    ].join(', ');
    const actual = evaluateParams(params, { customer: { name: 'Ana', email: 'ana@example.com' }, amount: 120 });
    CURRENT_PARAMS.forEach((p, i) => {
      expect(actual[`p${i}`], `param ${p}`).toBe(legacyLiteral(p));
    });
    expect(actual.prop_simple).toBe('120');
    expect(actual.prop_nested).toBe('ana@example.com');
  });

  it('only parameters with placeholders change', () => {
    const params = evaluateParams(
      "'subject': 'Alerta {{customer.name}}', 'reason': 'It''s for {{customer.email}}', 'note': 'O\\'Brien', 'twilio': 'Code {{1}}'",
      { customer: { name: 'Ana', email: 'ana@example.com' } }
    );
    expect(params).toEqual({
      subject: 'Alerta Ana',
      reason: "It's for ana@example.com",
      // No valid placeholder: same output as 0.10.0
      note: "O\\'Brien",
      twilio: 'Code {{1}}',
    });
  });
});
