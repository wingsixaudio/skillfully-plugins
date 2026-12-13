# Plugins written for Skillfully

A plugin written for Skillfully's own contract lives here as code: one folder per plugin, named after its id,
with a `plugin.json` at its top. See [CONTRIBUTING.md](../CONTRIBUTING.md).

| Plugin                                              | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`behringer-wing-osc`](behringer-wing-osc/)         | A driver that reads and sets a Behringer WING directly over OSC: its inputs, buses, mains, matrices, DCAs, effects and mute groups, their names, what feeds each input, where each send is taken, what goes to what, and which strips are stereo. Ships notes on what the board's own settings mean. Not yet run against a real WING. In Listen it only asks.                                                                                                                                |
| [`behringer-x32-osc`](behringer-x32-osc/)           | A driver that reads and sets a Behringer X32 or Midas M32 over OSC: its inputs, buses, mains, matrices, DCAs and mute groups, their names, what feeds each input, where each send is taken, what goes to what, which strips are tied as pairs, its preamps, its own settings and its meters. Ships notes on what the board's own settings mean. Finds a board on the local network. Run against one real X32: read by it up to version 0.7.0, set by it up to 0.4.0. In Listen it only asks. |
| [`check-before-a-service`](check-before-a-service/) | A skill: teaches a hub's agent to look over a team's equipment before people arrive and say what is not ready. It only reads.                                                                                                                                                                                                                                                                                                                                                                |
| [`find-missing-sound`](find-missing-sound/)         | A skill: teaches a hub's agent to work out why something cannot be heard, by following it through a soundboard a step at a time. It only reads.                                                                                                                                                                                                                                                                                                                                              |
| [`planning-center`](planning-center/)               | A driver that reads the next plan from Planning Center Services. It only reads.                                                                                                                                                                                                                                                                                                                                                                                                              |
| [`report-after-a-service`](report-after-a-service/) | A skill: teaches a hub's agent to write a short report of how a service went, from the log and the record of levels. It only reads.                                                                                                                                                                                                                                                                                                                                                          |

A plugin's own tests (`*_test.ts` in its folder) are run by the checks with no permissions at all.

A skill is a folder of words: a `plugin.json` of kind `skill`, a `SKILL.md`, a `LICENSE`, and at most other
`.md` and `.txt` files. Nothing in it runs. A hub lists the store's skills under Settings, in Skills, apart
from its devices.

Each plugin here is packed and listed for hubs when the store publishes, under "written for this hub" in a
hub's catalog. For that it has to name a license the store hands out (`"license"` in its `plugin.json`) and
carry the license's text in a `LICENSE` file. MIT is the usual choice. Its tests are left out of the package.

The ones the hub ships with (the simulated devices, One fader, Controls) live in the
[platform repository](https://github.com/wingsixaudio/skillfully/tree/main/plugins) because its own tests need
them.
