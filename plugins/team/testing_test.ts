// What this plugin's tests check with. A plugin in the store stands by itself, so it brings its own.
import nodeAssert from "node:assert/strict";
import Ajv2020 from "ajv/dist/2020.js";

export function assert(condition: unknown, message?: string): asserts condition {
  nodeAssert.ok(condition, message);
}

export function assertEquals<T>(actual: T, expected: T, message?: string): void {
  // Passed only when there is one. An explicit undefined hides the real difference behind a type error.
  if (message === undefined) nodeAssert.deepStrictEqual(actual, expected);
  else nodeAssert.deepStrictEqual(actual, expected, message);
}

/** A checker for a JSON Schema, set up the way a hub sets up its own. */
// deno-lint-ignore no-explicit-any
export const ajv = new (Ajv2020 as any)({
  allErrors: true,
  strict: true,
  allowUnionTypes: true,
  useDefaults: false,
});
