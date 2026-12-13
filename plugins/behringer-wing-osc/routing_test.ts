// What the board says about its routing, in the words every board shares: where a send is taken, what goes
// to what, which strips are stereo, what each section is, and what is in which control group.

import { Wing } from "./board.ts";
import { PretendWing } from "./pretend_wing_test.ts";
import type { Values } from "./sdk.ts";
import { assert, assertEquals } from "./testing_test.ts";
import { groupsIn, placeOf } from "./wing.ts";

function joined() {
  const board = new PretendWing();
  const told = { changed: [] as Values[], replaced: 0 };
  const wing: Wing = new Wing(
    (packet) =>
      queueMicrotask(() => board.handle(packet, (answer) => queueMicrotask(() => wing.receive(answer)))),
    {
      changed: (v) => told.changed.push(v),
      replaced: () => told.replaced++,
      health: () => {},
      event: () => {},
    },
    { answerMs: 40, beatMs: 30, tellMs: 2, againMs: 5 },
  );
  return { board, wing, told };
}
const IN9 = "console/input/9", BUS3 = "console/bus/3", MAIN1 = "console/section/main/1";

Deno.test("each of the hub's names for routing is one address on the board", () => {
  const at = (key: string) => placeOf(key)?.address;
  assertEquals(at(`${IN9}/bus/3/tap`), "/ch/9/send/3/mode");
  assertEquals(
    [at(`${IN9}/to/main/1/on`), at(`${IN9}/to/main/4/level`), at(`${IN9}/to/main/2/tap`)],
    ["/ch/9/main/1/on", "/ch/9/main/4/lvl", "/ch/9/main/2/pre"],
  );
  assertEquals(
    [at(`${IN9}/to/mtx/8/on`), at(`${IN9}/to/mtx/8/level`), at(`${IN9}/to/mtx/8/tap`)],
    ["/ch/9/send/MX8/on", "/ch/9/send/MX8/lvl", "/ch/9/send/MX8/mode"],
  );
  assertEquals(at("console/input/41/to/main/1/on"), "/aux/1/main/1/on");
  assertEquals([at(`${BUS3}/to/main/1/on`), at(`${BUS3}/to/mtx/2/tap`)], [
    "/bus/3/main/1/on",
    "/bus/3/send/MX2/pre",
  ]);
  assertEquals([at(`${MAIN1}/to/mtx/2/level`), at(`${MAIN1}/fader`)], [
    "/main/1/send/MX2/lvl",
    "/main/1/fdr",
  ]);
  assertEquals(
    [at("console/section/dca/16/fader"), at("console/section/mtx/8/mute"), at("console/section/mgrp/8/mute")],
    ["/dca/16/fdr", "/mtx/8/mute", "/mgrp/8/mute"],
  );
  // What the board does not have is not offered: a mute group has no fader, an effect has no mute, a matrix
  // goes nowhere, and there is no fifth main.
  for (
    const none of [
      "console/section/mgrp/1/fader",
      "console/section/fx/1/mute",
      "console/section/mtx/1/to/mtx/2/on",
      `${IN9}/to/main/5/on`,
      "console/section/dca/1/width",
    ]
  ) {
    assertEquals(at(none), undefined, none);
  }
  // A strip is in a control group when its tags name it, whatever else is written beside it.
  assertEquals([...groupsIn("#D1,#D12 drums #M2")], [1, 12]);
  assertEquals([...groupsIn("#D17,#D0,D3,#D160")], []);
  assertEquals([...groupsIn("")], []);
});

Deno.test("it reads the board's routing into the words every board shares", async () => {
  const { board, wing } = joined();
  board.move("/ch/9/send/3/mode", "POST");
  board.move("/ch/9/send/4/mode", "GRP");
  board.move("/ch/9/main/2/on", 1);
  board.move("/ch/9/main/2/lvl", -6);
  board.move("/ch/9/main/2/pre", 1);
  board.move("/ch/9/send/MX8/on", 1);
  board.move("/ch/9/send/MX8/mode", "POST");
  board.move("/ch/9/tags", "#D2,#D16");
  board.move("/bus/3/busmono", 1);
  board.move("/bus/3/main/1/on", 1);
  board.move("/bus/3/send/MX2/pre", 1);
  board.move("/bus/3/tags", "#D5");
  board.move("/main/1/name", "House");
  board.move("/main/1/send/MX2/on", 1);
  board.move("/main/1/send/MX2/lvl", -10);
  board.move("/dca/2/name", "Band");
  board.move("/dca/2/mute", 1);
  board.move("/dca/2/fdr", -5);
  board.move("/mgrp/1/name", "Stage");
  board.move("/mgrp/1/mute", 1);

  await wing.start(5000);
  const v = wing.values();
  // Where each send is taken.
  assertEquals([v[`${IN9}/bus/2/tap`], v[`${IN9}/bus/3/tap`], v[`${IN9}/bus/4/tap`]], [
    "pre",
    "post",
    "group",
  ]);
  // Into the mains and the matrices.
  assertEquals(
    [
      v[`${IN9}/to/main/1/on`],
      v[`${IN9}/to/main/2/on`],
      v[`${IN9}/to/main/2/level`],
      v[`${IN9}/to/main/2/tap`],
    ],
    [true, true, -6, "pre"],
  );
  assertEquals([v[`${IN9}/to/main/1/tap`], v[`${IN9}/to/main/3/level`]], ["post", 0]);
  assertEquals([v[`${IN9}/to/mtx/8/on`], v[`${IN9}/to/mtx/8/tap`], v[`${IN9}/to/mtx/8/level`]], [
    true,
    "post",
    -144,
  ]);
  assertEquals(
    [v[`${BUS3}/to/main/1/on`], v[`${BUS3}/to/mtx/2/tap`], v[`${BUS3}/to/mtx/1/tap`]],
    [true, "pre", "post"],
  );
  assertEquals([v[`${MAIN1}/to/mtx/2/on`], v[`${MAIN1}/to/mtx/2/level`]], [true, -10]);
  // Mono or stereo: an input as its source is, anything else by its mono switch, which stays the board's
  // own setting as well so that it can still be set.
  assertEquals([v[`${IN9}/width`], v["console/input/41/width"]], ["mono", "stereo"]);
  assertEquals([v[`${BUS3}/width`], v["console/bus/4/width"], v[`${BUS3}/own/strip/busmono`]], [
    "mono",
    "stereo",
    "1",
  ]);
  assertEquals([v[`${MAIN1}/width`], v["console/section/mtx/1/width"]], ["stereo", "stereo"]);
  // What each section is, and the name, mute and fader of the ones that have them.
  assertEquals(
    ["main/1", "mtx/8", "dca/16", "fx/2", "mgrp/8"].map((s) => v[`console/section/${s}/kind`]),
    ["main", "matrix", "group", "effect", "mute-group"],
  );
  assertEquals(
    [
      v[`${MAIN1}/name`],
      v["console/section/dca/2/name"],
      v["console/section/dca/2/mute"],
      v["console/section/dca/2/fader"],
    ],
    ["House", "Band", true, -5],
  );
  assertEquals([v["console/section/mgrp/1/name"], v["console/section/mgrp/1/mute"]], ["Stage", true]);
  assert(!("console/section/mgrp/1/fader" in v) && !("console/section/fx/2/mute" in v));
  // They are no longer also among the board's own under its own names.
  for (const twice of ["dca/2/dca/fdr", "dca/2/dca/mute", "main/1/main/name", "mgrp/1/mgrp/mute"]) {
    assert(!(`console/section/${twice}` in v), twice);
  }
  // Which control groups each strip is in. The tags themselves are still there as the board wrote them.
  const groups = (base: string) =>
    Array.from({ length: 16 }, (_, i) => i + 1).filter((n) => v[`${base}/in/dca/${n}`] === true);
  assertEquals([groups(IN9), groups(BUS3), groups(MAIN1), groups("console/input/10")], [
    [2, 16],
    [5],
    [],
    [],
  ]);
  assertEquals(v[`${IN9}/own/strip/tags`], "#D2,#D16");
  assert(!("console/section/dca/2/in/dca/1" in v), "a control group is not in a control group");
  wing.close();
});

Deno.test("it sets the board's routing, and says what the board then holds", async () => {
  const { board, wing } = joined();
  wing.setMode("act");
  await wing.start(5000);
  const done = await wing.set({
    [`${IN9}/bus/3/tap`]: "group",
    [`${IN9}/to/main/1/on`]: false,
    [`${IN9}/to/main/2/level`]: -12.004,
    [`${IN9}/to/main/2/tap`]: "pre",
    [`${IN9}/to/mtx/8/tap`]: "post",
    [`${BUS3}/to/mtx/2/on`]: true,
    [`${BUS3}/to/mtx/2/tap`]: "pre",
    [`${MAIN1}/to/mtx/2/level`]: -3,
    "console/section/dca/2/fader": -20,
    "console/section/mgrp/1/mute": true,
    // Not something this board can do, or not something this driver sets.
    [`${IN9}/to/main/3/tap`]: "group",
    [`${IN9}/bus/4/tap`]: "pre-eq",
    [`${IN9}/bus/5/tap`]: 1,
    [`${IN9}/in/dca/2`]: true,
    [`${IN9}/width`]: "stereo",
    [`${BUS3}/width`]: "mono",
    "console/section/dca/2/kind": "main",
    [`${IN9}/in/dca/17`]: true,
  });
  assertEquals(done.values, {
    [`${IN9}/bus/3/tap`]: "group",
    [`${IN9}/to/main/1/on`]: false,
    [`${IN9}/to/main/2/level`]: -12,
    [`${IN9}/to/main/2/tap`]: "pre",
    [`${IN9}/to/mtx/8/tap`]: "post",
    [`${BUS3}/to/mtx/2/on`]: true,
    [`${BUS3}/to/mtx/2/tap`]: "pre",
    [`${MAIN1}/to/mtx/2/level`]: -3,
    "console/section/dca/2/fader": -20,
    "console/section/mgrp/1/mute": true,
  });
  assertEquals(Object.fromEntries(Object.entries(done.errors).map(([k, e]) => [k, e.code])), {
    [`${IN9}/to/main/3/tap`]: "invalid",
    [`${IN9}/bus/4/tap`]: "invalid",
    [`${IN9}/bus/5/tap`]: "invalid",
    [`${IN9}/in/dca/2`]: "read_only",
    [`${IN9}/width`]: "read_only",
    [`${BUS3}/width`]: "read_only",
    "console/section/dca/2/kind": "unknown_key",
    [`${IN9}/in/dca/17`]: "unknown_key",
  });
  // A word is sent as the board's word, and a switch that stands for one as its number.
  assertEquals(
    [
      board.at("/ch/9/send/3/mode"),
      board.at("/ch/9/main/1/on"),
      board.at("/ch/9/main/2/lvl"),
      board.at("/ch/9/main/2/pre"),
      board.at("/ch/9/send/MX8/mode"),
      board.at("/bus/3/send/MX2/pre"),
      board.at("/dca/2/fdr"),
      board.at("/mgrp/1/mute"),
    ],
    ["GRP", 0, -12, 1, "POST", 1, -20, 1],
  );
  // Nothing was sent for what was refused.
  assertEquals([board.at("/ch/9/main/3/pre"), board.at("/ch/9/send/4/mode"), board.at("/ch/9/tags")], [
    0,
    "PRE",
    "",
  ]);
  wing.close();
});

Deno.test("subscribed, a change to the board's routing is heard as it happens", async () => {
  const { board, wing, told } = joined();
  wing.subscribe = true;
  await wing.start(5000);
  told.changed.length = 0;
  board.move("/ch/9/send/3/mode", "POST");
  board.move("/bus/3/send/MX2/pre", 1);
  board.move("/dca/2/mute", 1);
  board.move("/ch/9/tags", "#D4");
  const heard = () => Object.assign({}, ...told.changed) as Values;
  for (let i = 0; i < 200 && !(`${IN9}/in/dca/4` in heard()); i++) await new Promise((r) => setTimeout(r, 5));
  const v = heard();
  assertEquals(
    [v[`${IN9}/bus/3/tap`], v[`${BUS3}/to/mtx/2/tap`], v["console/section/dca/2/mute"], v[`${IN9}/in/dca/4`]],
    ["post", "pre", true, true],
  );
  wing.close();
});

Deno.test("a name is set, cut to what the board keeps, and what feeds an input is read", async () => {
  const { board, wing } = joined();
  board.move("/ch/9/in/conn/grp", "LCL");
  board.move("/ch/9/in/conn/in", 3);
  board.move("/ch/10/in/conn/grp", "A");
  board.move("/ch/10/in/conn/in", 12);
  // An input can have a second source, and a switch for which of the two is in use.
  board.move("/ch/11/in/conn/grp", "LCL");
  board.move("/ch/11/in/conn/in", 5);
  board.move("/ch/11/in/conn/altgrp", "USB");
  board.move("/ch/11/in/conn/altin", 7);
  board.move("/ch/11/in/set/altsrc", 1);
  wing.setMode("act");
  await wing.start(5000);
  const v = wing.values();
  assertEquals(
    [9, 10, 11, 12].map((n) => v[`console/input/${n}/source`]),
    ["LCL 3", "A 12", "USB 7", "OFF"],
  );
  const done = await wing.set({
    [`${IN9}/name`]: "SM57",
    [`${BUS3}/name`]: "Monitors stage left side",
    "console/section/dca/2/name": "Band",
    [`${MAIN1}/name`]: "House",
    "console/section/mgrp/1/name": "Stage",
    // Not a name, and not something to set.
    "console/input/10/name": "caf\u00e9",
    "console/section/fx/1/name": "Verb",
  });
  // The board keeps 16 characters of a name. What it holds is what is reported.
  assertEquals(done.values, {
    [`${IN9}/name`]: "SM57",
    [`${BUS3}/name`]: "Monitors stage l",
    "console/section/dca/2/name": "Band",
    [`${MAIN1}/name`]: "House",
    "console/section/mgrp/1/name": "Stage",
  });
  assertEquals(Object.fromEntries(Object.entries(done.errors).map(([k, e]) => [k, e.code])), {
    "console/input/10/name": "invalid",
    "console/section/fx/1/name": "unknown_key",
  });
  assertEquals(
    [board.at("/ch/9/name"), board.at("/bus/3/name"), board.at("/dca/2/name"), board.at("/mgrp/1/name")],
    ["SM57", "Monitors stage l", "Band", "Stage"],
  );
  wing.close();
});

Deno.test("a label's color and picture are read, set and heard under the shared names, as the board's numbers", async () => {
  const { board, wing, told } = joined();
  board.move("/ch/9/col", 9);
  board.move("/ch/9/icon", 105);
  board.move("/dca/2/col", 14);
  wing.setMode("act");
  wing.subscribe = true;
  await wing.start(5000);
  const v = wing.values();
  // The board's number is the word, written out. It is not turned into anything.
  assertEquals(
    [
      v[`${IN9}/color`],
      v[`${IN9}/icon`],
      v[`${BUS3}/color`],
      v["console/section/dca/2/color"],
      v[`${MAIN1}/icon`],
    ],
    ["9", "105", "1", "14", "0"],
  );
  // A mute group and an effect have no label, and nothing is said of one.
  assert(!("console/section/mgrp/1/color" in v) && !("console/section/fx/1/icon" in v));
  assertEquals([placeOf(`${IN9}/color`)?.address, placeOf(`${MAIN1}/icon`)?.address], [
    "/ch/9/col",
    "/main/1/icon",
  ]);

  const done = await wing.set({
    [`${IN9}/color`]: "12",
    [`${BUS3}/icon`]: "503",
    "console/section/mtx/1/color": "18",
    // Not one of the board's colors, not a number written as the board writes it, and not a word at all.
    [`${IN9}/icon`]: "1000",
    [`${BUS3}/color`]: "0",
    "console/input/10/color": 3,
  });
  assertEquals(done.values, {
    [`${IN9}/color`]: "12",
    [`${BUS3}/icon`]: "503",
    "console/section/mtx/1/color": "18",
  });
  assertEquals(Object.keys(done.errors).sort(), [
    "console/bus/3/color",
    "console/input/10/color",
    `${IN9}/icon`,
  ]);
  // The board is sent a number, as it keeps one.
  assertEquals([board.at("/ch/9/col"), board.at("/bus/3/icon"), board.at("/mtx/1/col")], [12, 503, 18]);
  assertEquals([board.at("/ch/9/icon"), board.at("/bus/3/col")], [105, 1]);

  // Changed at the board, it is heard as it happens.
  told.changed.length = 0;
  board.move("/ch/9/icon", 200);
  const heard = () => Object.assign({}, ...told.changed) as Values;
  for (let i = 0; i < 200 && !(`${IN9}/icon` in heard()); i++) await new Promise((r) => setTimeout(r, 5));
  assertEquals(heard()[`${IN9}/icon`], "200");
  wing.close();
});
