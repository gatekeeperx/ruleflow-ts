import type { ActionsContext, ActionContext, ActionParamValueContext } from '../generated/src/grammar/RuleFlowLanguageParser';
import type { Visitor } from './Visitor';
import type { Action } from '../types';
import {
  hasPlaceholder,
  interpolateActionParam,
  unescapeStringLiteralContent,
} from '../utils/interpolateActionParam';

function stripQuotes(s: string): string {
  if (!s) return s;
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s.substring(1, s.length - 1);
  }
  return s;
}

const SEND_EMAIL_HTML_PARAM = 'content';

export class ActionsVisitorTs {
  constructor(private readonly evalVisitor: Visitor) {}

  visit(ctx: ActionsContext | undefined): Action[] {
    if (!ctx) return [];
    const actions = ctx.action();
    const result: Action[] = [];
    for (const a of actions) {
      const name = this.resolveActionName(a);
      const params = this.resolveParams(a, name === 'send_email');
      result.push({ name, params });
    }
    return result;
  }

  private resolveActionName(action: ActionContext): string {
    // Form 1: action('name', {...})
    const kAction = (action as any).K_ACTION?.();
    if (kAction) {
      const paramValue = (action as any)._param_value || (action as any).param_value;
      return stripQuotes(paramValue?.text || '');
    }
    // Form 2: action_id(...)
    const actionId = (action as any)._action_id || (action as any).action_id;
    if (actionId && actionId.text) {
      return stripQuotes(actionId.text);
    }
    throw new Error(`Cannot find action name or identifier in ${action.text}`);
  }

  private resolveParams(action: ActionContext, isSendEmail: boolean): Record<string, string> {
    const paramsCtx = action.action_params?.();
    if (!paramsCtx) return {};

    const pairsCtx = paramsCtx.param_pairs();
    const pairList = pairsCtx.param_pair();
    const out: Record<string, string> = {};
    for (const p of pairList) {
      const key = stripQuotes((p as any)._field_name?.text || '');
      // Only the send_email body is rendered as HTML: its interpolated values are HTML-escaped
      const escapeHtml = isSendEmail && key === SEND_EMAIL_HTML_PARAM;
      const value = this.evalActionParamValue((p as any)._field_value, escapeHtml);
      out[key] = value;
    }
    return out;
  }

  private evalActionParamValue(fieldValue: ActionParamValueContext, escapeHtml: boolean): string {
    if (!fieldValue) return '';
    const vv = fieldValue.validValue?.();
    if (vv) {
      const raw = vv.text || '';
      if (vv._string && hasPlaceholder(raw)) {
        // String literal with {{path}} placeholders: unescape it, then replace them with event values
        const text = unescapeStringLiteralContent(stripQuotes(raw));
        return interpolateActionParam(text, this.evalVisitor.getData(), escapeHtml);
      }
      // Numbers, booleans, null, current date and string literals without placeholders: unchanged since 0.10.0
      return stripQuotes(raw);
    }
    const vp = fieldValue.validProperty?.();
    if (vp) {
      try {
        const resolved = this.evalVisitor.visit(vp);
        return resolved != null ? String(resolved) : 'null';
      } catch (e: any) {
        throw new Error(
          `Failed to resolve property '${vp.text}' in action parameter: ${e?.message || e}`
        );
      }
    }
    throw new Error(`Unsupported action parameter value type: ${fieldValue.text}`);
  }
}
