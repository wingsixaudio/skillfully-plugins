# Plugins written for Skillfully

A plugin written for Skillfully's own contract lives here as code: one folder per plugin, named after its id,
with a `plugin.json` at its top. See [CONTRIBUTING.md](../CONTRIBUTING.md).

| Plugin                                | What it is                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| [`planning-center`](planning-center/) | A driver that reads the next plan from Planning Center Services. It only reads. |

A plugin's own tests (`*_test.ts` in its folder) are run by the checks with no permissions at all.

The ones the hub ships with (the simulated devices, One fader, Controls) live in the
[platform repository](https://github.com/wingsixaudio/skillfully/tree/main/plugins) because its own tests need
them.
