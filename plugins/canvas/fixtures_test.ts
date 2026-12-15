// Five canvases a team might write, for the tests. Kept as JSON so the story in a browser reads the same
// ones. Named _test so that neither is in the package.
import all from "./fixtures_test.json" with { type: "json" };

// deno-lint-ignore no-explicit-any
export const FIXTURES: Record<string, any> = all;
