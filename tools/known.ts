// Which change each plugin written for Skillfully is known by, printed as JSON: { "<id>": "<commit>" }.
// The publish step lists a plugin under this, so a hub is offered a newer one only when what it would be
// given changed. Needs the repository's whole history.
//   deno run --allow-read --allow-run=git tools/known.ts > plugins.json

import { pluginCommits, ROOT } from "./lib.ts";

console.log(JSON.stringify(await pluginCommits(ROOT), null, 2));
