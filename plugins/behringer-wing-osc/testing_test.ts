// The few checks the tests use, written out so that the plugin's tests import nothing from outside its
// folder and run with no permissions at all.

export function assert(ok: unknown, message = "expected this to hold"): asserts ok {
  if (!ok) throw new Error(message);
}

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a instanceof Uint8Array && b instanceof Uint8Array) {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length &&
    ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

const show = (v: unknown) => v instanceof Uint8Array ? `bytes [${[...v].join(" ")}]` : JSON.stringify(v);

export function assertEquals(got: unknown, wanted: unknown, message = ""): void {
  if (!same(got, wanted)) {
    throw new Error(`${message ? message + ": " : ""}got ${show(got)}, wanted ${show(wanted)}`);
  }
}

export function assertThrows(fn: () => unknown, message = "expected this to be refused"): void {
  try {
    fn();
  } catch {
    return;
  }
  throw new Error(message);
}

/** Wait until something holds, looking every couple of milliseconds. */
export async function until(what: string, holds: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!holds()) {
    if (Date.now() > end) throw new Error(`waited ${ms} ms for: ${what}`);
    await new Promise((r) => setTimeout(r, 2));
  }
}
