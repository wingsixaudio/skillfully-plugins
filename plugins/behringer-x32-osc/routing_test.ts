// What the board says about its routing, in the words every board shares: where a send is taken, what goes
// to what, which strips are tied as a pair, what each section is, and what is in which group.

import { type Pace, X32 } from "./board.ts";
import { PretendX32 } from "./pretend_x32_test.ts";
import type { Values } from "./sdk.ts";
import { assert, assertEquals } from "./testing_test.ts";
import { KNOWN, maskWith, placeOf, TAPS } from "./x32.ts";

function joined(pace: Partial<Pace> = {}, mode: "listen" | "act" = "listen") {
  const board = new PretendX32();
  const told = { changed: [] as Values[] };
  const x32: X32 = new X32(
    (packet) =>
      queueMicrotask(() =>
        board.handle(packet, (answer) => queueMicrotask(() => x32.receive(answer)), "driver")
      ),
    {
      changed: (v) => told.changed.push(v),
      replaced: () => {},
      meters: () => {},
      health: () => {},
      event: () => {},
    },
    { answerMs: 40, beatMs: 30, tellMs: 2, ...pace },
  );
  x32.setMode(mode);
  const sent = (address: string) => board.heard.filter((m) => m.address === address && m.args.length).length;
  return { board, x32, told, sent };
}
const IN9 = "console/input/9", BUS3 = "console/bus/3", SEC = "console/section";

Deno.test("each of the hub's names for routing is one place on the board", () => {
  const at = (key: string) => placeOf(key)?.address;
  // The board numbers the places a send is taken from. The hub has a word for each, in the board's order.
  assertEquals(TAPS, ["input", "pre-eq", "post-eq", "pre", "post", "group"]);
  assertEquals([at(`${IN9}/bus/3/tap`), at(`${IN9}/bus/4/tap`)], [
    "/ch/09/mix/03/type",
    "/ch/09/mix/03/type",
  ]);
  assertEquals(
    [at(`${IN9}/to/main/st/on`), at(`${IN9}/to/main/m/on`), at(`${IN9}/to/main/m/level`)],
    ["/ch/09/mix/st", "/ch/09/mix/mono", "/ch/09/mix/mlevel"],
  );
  assertEquals(at("console/input/41/to/main/st/on"), "/fxrtn/01/mix/st");
  assertEquals(
    [at(`${BUS3}/to/mtx/4/on`), at(`${BUS3}/to/mtx/4/level`), at(`${BUS3}/to/mtx/4/tap`)],
    ["/bus/03/mix/04/on", "/bus/03/mix/04/level", "/bus/03/mix/03/type"],
  );
  assertEquals(at(`${SEC}/main/m/to/mtx/6/level`), "/main/m/mix/06/level");
  assertEquals(
    [
      at(`${IN9}/in/dca/8`),
      at(`${BUS3}/in/mutegroup/6`),
      at(`${SEC}/mtx/2/in/dca/1`),
      at(`${SEC}/main/st/in/dca/1`),
    ],
    ["/ch/09/grp/dca", "/bus/03/grp/mute", "/mtx/02/grp/dca", "/main/st/grp/dca"],
  );
  assertEquals(at(`${SEC}/mutegroup/6/mute`), "/config/mute/6");
  // What the board does not have is not offered.
  for (
    const none of [
      `${IN9}/to/main/st/level`,
      `${IN9}/to/mtx/1/on`,
      `${SEC}/mtx/1/to/mtx/2/on`,
      `${IN9}/in/dca/9`,
      `${IN9}/in/mutegroup/7`,
      `${SEC}/dca/1/in/dca/2`,
      `${SEC}/mutegroup/7/mute`,
    ]
  ) {
    assertEquals(at(none), undefined, none);
  }
  // What every model of the board has is known without asking.
  assertEquals(
    [
      "main/st/kind",
      "main/m/kind",
      "mtx/6/kind",
      "dca/8/kind",
      "mutegroup/6/kind",
      "main/st/width",
      "main/m/width",
    ]
      .map((k) => KNOWN[`${SEC}/${k}`]),
    ["main", "main", "matrix", "group", "mute-group", "stereo", "mono"],
  );
  // One bit is changed by sending the whole number, with the others as they are held.
  const dca3 = placeOf(`${IN9}/in/dca/3`)!;
  const held = (on: number[]) => (key: string) => on.some((n) => key === `${IN9}/in/dca/${n}`);
  assertEquals(maskWith(dca3, true, held([1, 8])), 0b10000101);
  assertEquals(maskWith(dca3, false, held([1, 3, 8])), 0b10000001);
  assertEquals(maskWith(dca3, true, held([])), 0b100);
});

Deno.test("it reads the board's routing into the words every board shares", async () => {
  const { board, x32 } = joined();
  board.move("/ch/09/mix/03/type", 4);
  board.move("/ch/09/mix/05/type", 5);
  board.move("/ch/09/mix/07/type", 0);
  board.move("/ch/09/mix/st", 0);
  board.move("/ch/09/mix/mono", 1);
  board.move("/ch/09/mix/mlevel", 0.75);
  board.move("/ch/09/grp/dca", 0b10000010);
  board.move("/ch/09/grp/mute", 0b000001);
  board.move("/bus/03/mix/04/on", 1);
  board.move("/bus/03/mix/04/level", 0.5);
  board.move("/bus/03/mix/03/type", 3);
  board.move("/bus/03/grp/dca", 0b1);
  board.move("/main/st/mix/01/on", 1);
  board.move("/main/st/mix/01/type", 2);
  board.move("/mtx/02/grp/mute", 0b100000);
  board.move("/config/mute/2", 1);
  board.move("/config/chlink/9-10", 1);
  board.move("/config/buslink/3-4", 1);
  board.move("/config/mtxlink/1-2", 1);
  await x32.start(5000);
  const v = x32.values();
  // Where each send is taken. Both buses of a pair say the same, since the board keeps it once for the two.
  assertEquals(
    [1, 2, 3, 4, 5, 6, 7, 8].map((b) => v[`${IN9}/bus/${b}/tap`]),
    ["pre", "pre", "post", "post", "group", "group", "input", "input"],
  );
  // Into the mains.
  assertEquals(
    [
      v[`${IN9}/to/main/st/on`],
      v[`${IN9}/to/main/m/on`],
      v[`${IN9}/to/main/m/level`],
      v["console/input/10/to/main/st/on"],
    ],
    [false, true, 0, true],
  );
  // A bus and a main into the matrices.
  assertEquals(
    [
      v[`${BUS3}/to/mtx/4/on`],
      v[`${BUS3}/to/mtx/4/level`],
      v[`${BUS3}/to/mtx/3/tap`],
      v[`${BUS3}/to/mtx/4/tap`],
    ],
    [true, -10, "pre", "pre"],
  );
  assertEquals(
    [v[`${BUS3}/to/mtx/1/tap`], v[`${SEC}/main/st/to/mtx/1/on`], v[`${SEC}/main/st/to/mtx/2/tap`]],
    [
      "post",
      true,
      "post-eq",
    ],
  );
  // Which groups each is in.
  const among = (base: string, sort: string, count: number) =>
    Array.from({ length: count }, (_, i) => i + 1).filter((n) => v[`${base}/in/${sort}/${n}`] === true);
  assertEquals(
    [
      among(IN9, "dca", 8),
      among(IN9, "mutegroup", 6),
      among(BUS3, "dca", 8),
      among(`${SEC}/mtx/2`, "mutegroup", 6),
    ],
    [[2, 8], [1], [1], [6]],
  );
  assertEquals([v[`${SEC}/mutegroup/2/mute`], v[`${SEC}/mutegroup/1/mute`]], [true, false]);
  // Which strips are tied as a pair: each says the other. A matrix, which the board names, says its name.
  assertEquals(
    [9, 10, 11].map((n) => v[`console/input/${n}/linked`]).concat(
      [3, 4, 5].map((n) => v[`console/bus/${n}/linked`]),
    ),
    [10, 9, 0, 4, 3, 0],
  );
  assertEquals([1, 2, 3].map((n) => v[`${SEC}/mtx/${n}/linked`]), ["2", "1", ""]);
  // What each section is.
  assertEquals(
    ["main/st", "mtx/3", "dca/4", "mutegroup/5"].map((s) => v[`${SEC}/${s}/kind`]),
    ["main", "matrix", "group", "mute-group"],
  );
  x32.close();
});

Deno.test("it sets the board's routing, and one group is changed without disturbing the others", async () => {
  const { board, x32, sent } = joined({}, "act");
  // Someone at the board has put input 9 in DCAs 1 and 8 since it was last read.
  await x32.start(5000);
  board.tree.set("/ch/09/grp/dca", { kind: "e", value: 0b10000001, max: 255 });
  const done = await x32.set({
    [`${IN9}/bus/3/tap`]: "post",
    [`${IN9}/to/main/st/on`]: false,
    [`${IN9}/to/main/m/level`]: -10,
    [`${IN9}/in/dca/3`]: true,
    [`${BUS3}/to/mtx/4/on`]: true,
    [`${BUS3}/to/mtx/4/tap`]: "pre-eq",
    [`${SEC}/main/st/to/mtx/1/level`]: 0,
    [`${SEC}/mutegroup/2/mute`]: true,
    [`${SEC}/mtx/2/in/mutegroup/4`]: true,
    // Not something this board can do.
    [`${BUS3}/to/mtx/1/tap`]: "group",
    [`${IN9}/bus/5/tap`]: "sideways",
    [`${IN9}/bus/7/tap`]: 4,
    [`${IN9}/in/dca/2`]: "yes",
    [`${SEC}/dca/1/kind`]: "main",
    [`${IN9}/linked`]: 10,
  });
  assertEquals(done.values, {
    [`${IN9}/bus/3/tap`]: "post",
    [`${IN9}/to/main/st/on`]: false,
    [`${IN9}/to/main/m/level`]: -10,
    [`${IN9}/in/dca/3`]: true,
    [`${BUS3}/to/mtx/4/on`]: true,
    [`${BUS3}/to/mtx/4/tap`]: "pre-eq",
    [`${SEC}/main/st/to/mtx/1/level`]: 0,
    [`${SEC}/mutegroup/2/mute`]: true,
    [`${SEC}/mtx/2/in/mutegroup/4`]: true,
  });
  assertEquals(Object.fromEntries(Object.entries(done.errors).map(([k, e]) => [k, e.code])), {
    [`${BUS3}/to/mtx/1/tap`]: "invalid",
    [`${IN9}/bus/5/tap`]: "invalid",
    [`${IN9}/bus/7/tap`]: "invalid",
    [`${IN9}/in/dca/2`]: "invalid",
    [`${SEC}/dca/1/kind`]: "unknown_key",
    [`${IN9}/linked`]: "unknown_key",
  });
  assertEquals(
    [
      board.at("/ch/09/mix/03/type"),
      board.at("/ch/09/mix/st"),
      board.at("/bus/03/mix/04/on"),
      board.at("/bus/03/mix/03/type"),
      board.at("/config/mute/2"),
      board.at("/mtx/02/grp/mute"),
    ],
    [4, 0, 1, 1, 1, 0b001000],
  );
  // DCA 3 was added to the two the board already had, which this driver had not read: it asked first.
  assertEquals(board.at("/ch/09/grp/dca"), 0b10000101);
  const v = x32.values();
  assertEquals([1, 2, 3, 8].map((n) => v[`${IN9}/in/dca/${n}`]), [true, false, true, true]);
  // The other bus of the pair is told of the tap too, since the board keeps one for the two.
  assertEquals(v[`${IN9}/bus/4/tap`], "post");
  // Nothing was sent for what was refused.
  assertEquals([sent("/ch/09/mix/05/type"), sent("/ch/09/mix/07/type"), sent("/bus/03/mix/01/type")], [
    0,
    0,
    0,
  ]);
  x32.close();
});

Deno.test("a group is not changed when the board will not say what the strip is in now", async () => {
  const { board, x32, sent } = joined({ answerMs: 10 }, "act");
  await x32.start(5000);
  board.tree.set("/ch/09/grp/dca", { kind: "e", value: 0b11, max: 255 });
  board.ignores = (a, m) => a === "/ch/09/grp/dca" && m.args.length === 0;
  const done = await x32.set({ [`${IN9}/in/dca/3`]: true });
  assertEquals(Object.values(done.errors).map((e) => e.code), ["timeout"]);
  // Nothing was sent, so the two it was in are as they were.
  assertEquals([sent("/ch/09/grp/dca"), board.at("/ch/09/grp/dca")], [0, 0b11]);
  x32.close();
});

Deno.test("in Listen nothing about the routing is sent, and a change at the board is heard", async () => {
  const { board, x32, told, sent } = joined();
  await x32.start(5000);
  const out = await x32.set({ [`${IN9}/in/dca/3`]: true, [`${IN9}/bus/3/tap`]: "post" });
  assertEquals(Object.values(out.errors).map((e) => e.code), ["read_only", "read_only"]);
  assertEquals([sent("/ch/09/grp/dca"), sent("/ch/09/mix/03/type")], [0, 0]);
  told.changed.length = 0;
  board.move("/ch/09/grp/dca", 0b100);
  board.move("/ch/09/mix/03/type", 5);
  board.move("/config/chlink/9-10", 1);
  const heard = () => Object.assign({}, ...told.changed) as Values;
  for (let i = 0; i < 200 && !(`${IN9}/linked` in heard()); i++) await new Promise((r) => setTimeout(r, 5));
  const v = heard();
  assertEquals(
    [
      v[`${IN9}/in/dca/3`],
      v[`${IN9}/bus/3/tap`],
      v[`${IN9}/bus/4/tap`],
      v[`${IN9}/linked`],
      v["console/input/10/linked"],
    ],
    [true, "group", "group", 10, 9],
  );
  assert(!(`${IN9}/in/dca/1` in v), "a group it was not in and is not in is not news");
  x32.close();
});

Deno.test("a name is set, cut to what the board keeps, and what feeds an input is read", async () => {
  const { board, x32, sent } = joined({}, "act");
  board.move("/ch/09/config/source", 17);
  board.move("/auxin/01/config/source", 39);
  await x32.start(5000);
  const v = x32.values();
  // What feeds each input, in the board's words. An effect return is fed by its effect, known without asking.
  assertEquals(
    [9, 10, 33, 34, 41, 48].map((n) => v[`console/input/${n}/source`]),
    ["In 17", "In 10", "USB L", "Aux 2", "Fx 1L", "Fx 4R"],
  );
  const done = await x32.set({
    [`${IN9}/name`]: "SM57",
    [`${BUS3}/name`]: "Monitors stage left",
    [`${SEC}/dca/2/name`]: "Band",
    [`${SEC}/main/st/name`]: "House",
    [`${SEC}/mtx/3/name`]: "",
    // Not a name, and not something to set.
    [`${IN9}/source`]: "In 01",
    [`${SEC}/mutegroup/1/name`]: "Stage",
    ["console/input/10/name"]: "caf\u00e9",
  });
  // The board keeps 12 characters of a name. What it holds is what is reported.
  assertEquals(done.values, {
    [`${IN9}/name`]: "SM57",
    [`${BUS3}/name`]: "Monitors sta",
    [`${SEC}/dca/2/name`]: "Band",
    [`${SEC}/main/st/name`]: "House",
    [`${SEC}/mtx/3/name`]: "",
  });
  assertEquals(Object.fromEntries(Object.entries(done.errors).map(([k, e]) => [k, e.code])), {
    [`${IN9}/source`]: "read_only",
    [`${SEC}/mutegroup/1/name`]: "unknown_key",
    ["console/input/10/name"]: "invalid",
  });
  assertEquals(
    [board.at("/ch/09/config/name"), board.at("/bus/03/config/name"), board.at("/dca/2/config/name")],
    ["SM57", "Monitors sta", "Band"],
  );
  assertEquals([sent("/ch/09/config/source"), sent("/ch/10/config/name")], [0, 0]);
  x32.close();
});

Deno.test("in Listen a name is not sent", async () => {
  const { board, x32, sent } = joined();
  await x32.start(5000);
  const out = await x32.set({ [`${IN9}/name`]: "SM57" });
  assertEquals(Object.values(out.errors).map((e) => e.code), ["read_only"]);
  assertEquals([sent("/ch/09/config/name"), board.at("/ch/09/config/name")], [0, ""]);
  x32.close();
});

Deno.test("one strip put in two groups in the same breath ends up in both, and in the ones it was in", async () => {
  const { board, x32 } = joined({}, "act");
  await x32.start(5000);
  board.tree.set("/ch/09/grp/dca", { kind: "e", value: 0b10000000, max: 255 });
  // Which groups a strip is in is one number on the board. Each of these reads it and writes it back.
  const done = await x32.set({
    [`${IN9}/in/dca/1`]: true,
    [`${IN9}/in/dca/2`]: true,
    [`${IN9}/in/dca/5`]: true,
    [`${IN9}/in/mutegroup/3`]: true,
    [`${IN9}/in/mutegroup/6`]: true,
  });
  assertEquals(done.errors, {});
  assertEquals(Object.values(done.values), [true, true, true, true, true]);
  assertEquals(
    [board.at("/ch/09/grp/dca"), board.at("/ch/09/grp/mute")],
    [0b10010011, 0b100100],
  );
});

Deno.test("the color and the icon of a strip's label are read in the board's words, and set once in Act", async () => {
  const { board, x32, sent } = joined({}, "act");
  board.move("/ch/17/config/color", 1);
  board.move("/ch/17/config/icon", 50);
  board.move("/bus/03/config/color", 12);
  board.move("/main/st/config/icon", 66);
  board.move("/dca/4/config/color", 7);
  // A number the board's list of icons does not have is still what the board holds, and is passed on.
  board.tree.set("/ch/02/config/icon", { kind: "e", value: 0, max: 74 });
  await x32.start(5000);
  const v = x32.values();
  assertEquals(v["console/input/2/own/config/icon"], "0");
  // An input's and a bus's are among its own settings. A section's are beside its name.
  assertEquals(
    [
      v["console/input/17/own/config/color"],
      v["console/input/17/own/config/icon"],
      v["console/input/1/own/config/color"],
      v["console/input/1/own/config/icon"],
      v[`${BUS3}/own/config/color`],
      v[`${SEC}/main/st/config/icon`],
      v[`${SEC}/dca/4/config/color`],
      v[`${SEC}/mtx/2/config/icon`],
      v[`${SEC}/mutegroup/1/config/color`],
    ],
    ["RD", "50", "OFF", "1", "BLi", "66", "WH", "1", undefined],
  );
  const done = await x32.set({
    "console/input/17/own/config/color": "GNi",
    "console/input/17/own/config/icon": "47",
    [`${SEC}/dca/4/config/icon`]: "74",
    // Not a color or an icon the board has.
    "console/input/18/own/config/color": "PURPLE",
    "console/input/18/own/config/icon": "0",
    "console/input/19/own/config/icon": "75",
    "console/input/20/own/config/icon": 3,
  });
  assertEquals(done.values, {
    "console/input/17/own/config/color": "GNi",
    "console/input/17/own/config/icon": "47",
    [`${SEC}/dca/4/config/icon`]: "74",
  });
  assertEquals(
    [18, 19, 20].map((n) => done.errors[`console/input/${n}/own/config/icon`]?.code),
    ["invalid", "invalid", "invalid"],
  );
  assertEquals(done.errors["console/input/18/own/config/color"].code, "invalid");
  assertEquals(
    [board.at("/ch/17/config/color"), board.at("/ch/17/config/icon"), board.at("/dca/4/config/icon")],
    [10, 47, 74],
  );
  assertEquals(
    [sent("/ch/18/config/color"), sent("/ch/18/config/icon"), sent("/ch/19/config/icon")],
    [0, 0, 0],
  );
  x32.close();
});
