import type { JsonObject, JsonValue } from "./protocol";

export interface Scope {
  model: JsonObject;
  /** JSON Pointer of the current template item; relative paths resolve against it. */
  base: string;
  /** Index of the current template item, for `@index`. */
  index?: number;
}

export function rootScope(model: JsonObject): Scope {
  return { model, base: "" };
}

function decode(token: string): string {
  return token.replace(/~1/g, "/").replace(/~0/g, "~");
}

export function absolutePath(path: string, base: string): string {
  if (path.startsWith("/")) return path;
  if (path === "" || path === ".") return base || "/";
  return `${base}/${path}`;
}

function tokens(pointer: string): string[] {
  if (pointer === "" || pointer === "/") return [];
  return pointer.replace(/^\//, "").split("/").map(decode);
}

export function getAt(model: JsonValue, pointer: string): JsonValue | undefined {
  let node: JsonValue | undefined = model;
  for (const token of tokens(pointer)) {
    if (Array.isArray(node)) node = node[Number(token)];
    else if (node && typeof node === "object") node = node[token];
    else return undefined;
  }
  return node;
}

/** Returns a copy of `model` with `value` written at `pointer`; `null` deletes the key. */
export function setAt(model: JsonObject, pointer: string, value: JsonValue): JsonObject {
  const path = tokens(pointer);
  if (path.length === 0) {
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  }
  const write = (node: JsonValue | undefined, depth: number): JsonValue => {
    const key = path[depth];
    const last = depth === path.length - 1;
    if (Array.isArray(node)) {
      const copy = node.slice();
      const index = Number(key);
      if (last && value === null) copy.splice(index, 1);
      else copy[index] = last ? value : write(copy[index], depth + 1);
      return copy;
    }
    const copy: JsonObject = node && typeof node === "object" ? { ...node } : {};
    if (last && value === null) delete copy[key];
    else copy[key] = last ? value : write(copy[key], depth + 1);
    return copy;
  };
  return write(model, 0) as JsonObject;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isPathBinding(value: unknown): value is { "@path": string } {
  return isRecord(value) && typeof value["@path"] === "string";
}

/** The absolute pointer an input writes to, or null when its value is a literal. */
export function boundPath(value: unknown, scope: Scope): string | null {
  return isPathBinding(value) ? absolutePath(value["@path"], scope.base) : null;
}

function toText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function toNumber(value: unknown): number {
  return typeof value === "number" ? value : Number(value);
}

function interpolate(template: string, scope: Scope): string {
  return template.replace(/\$\{([^}]*)\}/g, (_, path: string) =>
    toText(getAt(scope.model, absolutePath(path.trim(), scope.base))),
  );
}

type Fn = (args: Record<string, unknown>, scope: Scope) => unknown;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const FUNCTIONS: Record<string, Fn> = {
  required: ({ value }) =>
    !(value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)),
  regex: ({ value, pattern }) => {
    try {
      return new RegExp(toText(pattern)).test(toText(value));
    } catch {
      return false;
    }
  },
  length: ({ value, min, max }) => {
    const length = Array.isArray(value) ? value.length : toText(value).length;
    return (min === undefined || length >= toNumber(min)) && (max === undefined || length <= toNumber(max));
  },
  numeric: ({ value, min, max }) => {
    const number = toNumber(value);
    if (toText(value).trim() === "" || Number.isNaN(number)) return false;
    return (min === undefined || number >= toNumber(min)) && (max === undefined || number <= toNumber(max));
  },
  email: ({ value }) => EMAIL.test(toText(value)),
  formatString: ({ value }, scope) => interpolate(toText(value), scope),
  formatNumber: ({ value, decimals }) => {
    const digits = decimals === undefined ? undefined : toNumber(decimals);
    return toNumber(value).toLocaleString(undefined, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  },
  formatCurrency: ({ value, currency }) => {
    try {
      return toNumber(value).toLocaleString(undefined, { style: "currency", currency: toText(currency) || "USD" });
    } catch {
      return toText(value);
    }
  },
  formatDate: ({ value }) => {
    const date = new Date(toText(value));
    return Number.isNaN(date.getTime()) ? toText(value) : date.toLocaleString();
  },
  pluralize: ({ value, one, other }) => (toNumber(value) === 1 ? toText(one) : toText(other ?? one)),
  and: ({ values }) => Array.isArray(values) && values.every(Boolean),
  or: ({ values }) => Array.isArray(values) && values.some(Boolean),
  not: ({ value }) => !value,
  "@index": (_, scope) => scope.index ?? 0,
};

/**
 * Resolves an A2UI dynamic value: a literal, `{"@path"}`, or `{"@call", "args"}`.
 * Arrays and objects resolve each member, so action contexts resolve in one call.
 */
export function resolve(value: unknown, scope: Scope): unknown {
  if (Array.isArray(value)) return value.map((item) => resolve(item, scope));
  if (!isRecord(value)) return value;
  if (isPathBinding(value)) return getAt(scope.model, absolutePath(value["@path"], scope.base));
  if (typeof value["@call"] === "string") {
    const fn = FUNCTIONS[value["@call"]];
    if (!fn) return undefined;
    const args = resolve(value.args ?? {}, scope);
    return fn(isRecord(args) ? args : {}, scope);
  }
  if (typeof value["@@path"] === "string") return { "@path": value["@@path"] };
  const out: Record<string, unknown> = {};
  for (const [key, member] of Object.entries(value)) out[key] = resolve(member, scope);
  return out;
}

export function resolveText(value: unknown, scope: Scope): string {
  return toText(resolve(value, scope));
}

export interface CheckRule {
  condition: unknown;
  message?: unknown;
}

/** Messages of the `@checks` rules that fail, in order. */
export function failedChecks(checks: unknown, scope: Scope): string[] {
  if (!Array.isArray(checks)) return [];
  return checks
    .filter((rule): rule is CheckRule => isRecord(rule) && "condition" in rule)
    .filter((rule) => !resolve(rule.condition, scope))
    .map((rule) => resolveText(rule.message ?? "Invalid value", scope));
}
