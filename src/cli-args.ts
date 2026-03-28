/**
 * Minimal CLI argument parser.
 *
 * Handles:
 *   --key value       → { key: "value" }
 *   --key=value       → { key: "value" }
 *   --flag            → { flag: true }
 *   --key v1 --key v2 → { key: ["v1", "v2"] }
 *   positional args   → result._
 *
 * Flag names are converted from kebab-case to camelCase.
 */
export function parse(input: string | undefined): Record<string, any> & { _: string[] } {
  const result: Record<string, any> & { _: string[] } = { _: [] };
  if (!input?.trim()) return result;

  const tokens = tokenize(input);
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t.startsWith("--")) {
      const eqIdx = t.indexOf("=");
      if (eqIdx !== -1) {
        push(result, kebabToCamel(t.slice(2, eqIdx)), t.slice(eqIdx + 1));
        i++;
      } else {
        const key = kebabToCamel(t.slice(2));
        const next = tokens[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          push(result, key, next);
          i += 2;
        } else {
          push(result, key, true);
          i++;
        }
      }
    } else {
      result._.push(t);
      i++;
    }
  }
  return result;
}

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let cur = "";
  let quote = "";
  for (const ch of input) {
    if (quote) {
      if (ch === quote) quote = "";
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === " " || ch === "\t") {
      if (cur) { tokens.push(cur); cur = ""; }
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  return tokens;
}

function kebabToCamel(s: string): string {
  return s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function push(obj: Record<string, any>, key: string, val: any): void {
  if (key in obj) {
    obj[key] = Array.isArray(obj[key]) ? [...obj[key], val] : [obj[key], val];
  } else {
    obj[key] = val;
  }
}
