/**
 * JSON Patch (RFC 6902) for the shared state: the server sends STATE_DELTA operations and both
 * sides apply them the same way. Immutable: objects along the changed path are copied and the
 * rest is shared, so React re-renders only what changed. Supports add, replace and remove, the
 * operations the server sends; anything else is rejected rather than guessed at.
 */
import type { JsonPatchOperation } from "@ag-ui/core";

/** Keys that could reach an object's prototype; a patch never gets to touch them. */
const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);

/** Builds a JSON pointer, escaping "~" and "/" in each segment. */
export function pointer(...segments: (string | number)[]): string {
  return segments
    .map((segment) => `/${String(segment).replaceAll("~", "~0").replaceAll("/", "~1")}`)
    .join("");
}

function parsePointer(path: string): string[] {
  if (path === "") return [];
  if (!path.startsWith("/")) throw new Error(`Invalid JSON pointer "${path}"`);
  return path
    .slice(1)
    .split("/")
    .map((segment) => segment.replaceAll("~1", "/").replaceAll("~0", "~"));
}

type Op = JsonPatchOperation;

function notFound(op: Op): Error {
  return new Error(`JSON Patch ${op.op}: nothing at "${op.path}"`);
}

function applyAt(node: unknown, keys: string[], op: Op): unknown {
  const [key, ...rest] = keys as [string, ...string[]];
  if (FORBIDDEN.has(key)) throw new Error(`JSON Patch: "${key}" is not allowed in a path`);

  if (Array.isArray(node)) {
    const copy = node.slice();
    const index = key === "-" ? copy.length : Number(key);
    const exists = Number.isInteger(index) && index >= 0 && index < copy.length;
    if (rest.length > 0) {
      if (!exists) throw notFound(op);
      copy[index] = applyAt(copy[index], rest, op);
    } else if (op.op === "add") {
      if (!Number.isInteger(index) || index < 0 || index > copy.length) throw notFound(op);
      copy.splice(index, 0, op.value);
    } else if (!exists) {
      throw notFound(op);
    } else if (op.op === "replace") {
      copy[index] = op.value;
    } else {
      copy.splice(index, 1);
    }
    return copy;
  }

  if (node !== null && typeof node === "object") {
    const copy: Record<string, unknown> = { ...(node as Record<string, unknown>) };
    const exists = Object.hasOwn(copy, key);
    if (rest.length > 0) {
      if (!exists) throw notFound(op);
      copy[key] = applyAt(copy[key], rest, op);
    } else if (op.op === "add") {
      copy[key] = op.value;
    } else if (!exists) {
      throw notFound(op);
    } else if (op.op === "replace") {
      copy[key] = op.value;
    } else {
      delete copy[key];
    }
    return copy;
  }

  throw notFound(op);
}

/** Applies the operations in order and returns the new document; `doc` is left untouched. */
export function applyPatch<T>(doc: T, operations: readonly JsonPatchOperation[]): T {
  let result: unknown = doc;
  for (const op of operations) {
    if (op.op !== "add" && op.op !== "replace" && op.op !== "remove") {
      throw new Error(`JSON Patch "${op.op}" isn't supported`);
    }
    const keys = parsePointer(op.path);
    if (keys.length === 0) {
      if (op.op === "remove") throw new Error("JSON Patch can't remove the whole document");
      result = op.value;
    } else {
      result = applyAt(result, keys, op);
    }
  }
  return result as T;
}
