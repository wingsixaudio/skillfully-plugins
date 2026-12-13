// The driver against a pretend board, in memory. No network is used, so these run with no permissions.

import manifest from "./plugin.json" with { type: "json" };
import { type Pace, Wing } from "./board.ts";
import { decimal, text, whole } from "./osc.ts";
import { PretendWing } from "./pretend_wing_test.ts";
import type { HealthStatus, Values } from "./sdk.ts";
import { assert, assertEquals, assertThrows, until } from "./testing_test.ts";
import {
  GAIN,
  identityIn,
  LEVEL,
  ownAt,
  ownKey,
  placeOf,
  PLACES,
  settingsIn,
  settingsOut,
  strip,
  stripAt,
  STRIPS,
  valueIn,
  valueShown,
  writable,
} from "./wing.ts";

/** A driver and a pretend board, joined the way a network joins them: nothing arrives in the same breath. */
function joined(pace: Partial<Pace> = {}) {
  const board = new PretendWing();
  const told = {
    changed: [] as Values[],
    replaced: 0,
    health: [] as [HealthStatus, string?][],
    events: [] as [string, Record<string, unknown>?][],
  };
  const wing: Wing = new Wing(
    (packet) =>
      queueMicrotask(() => board.handle(packet, (answer) => queueMicrotask(() => wing.receive(answer)))),
    {
      changed: (v) => told.changed.push(v),
      replaced: () => told.replaced++,
      health: (s, r) => told.health.push(r === undefined ? [s] : [s, r]),
      event: (n, d) => told.events.push(d === undefined ? [n] : [n, d]),
    },
    { answerMs: 40, beatMs: 30, tellMs: 2, againMs: 5, ...pace },
  );
  const health = () => told.health.at(-1);
  const sent = (address: string) => board.heard.filter((m) => m.address === address).length;
  return { board, wing, told, health, sent };
}

const IN9 = "console/input/9";
/** The ninth input, the third bus and the second effect, as the driver knows them. */
const CH9 = stripAt("/ch/9")!, BUS3 = stripAt("/bus/3")!, FX2 = stripAt("/fx/2")!;
/** The values the hub is promised: every one with a shared name except a preamp's, which not every input has. */
// What the hub is promised: not what the board has only here and there, and not what goes under names of
// the board's own choosing.
const PROMISED = PLACES.filter((p) => !p.sometimes && !p.loose);
/** What the board is asked for at an address of its own, since it does not hand it over with the input. */
const preampQuestion = (m: { address: string }) => /\/in\/set\/\$(g|vph|mode)$/.test(m.address);
const LEVEL_9_1 = `${IN9}/bus/1/level`;
const handover = (m: { args: { value: unknown }[] }) => m.args.length === 1 && m.args[0].value === "*";

Deno.test("the values with shared names are the ones its manifest promises", () => {
  const { inputs, buses, level, pan, mute, fader, sendOn, own, preamp, bus, sections } =
    manifest.capabilities.console;
  assert(pan && mute && sendOn && own && sections);
  const promised: string[] = [];
  // A bus itself has a name, a mute and a fader, and settings of its own. It is stereo unless it is switched
  // to mono, it goes on to the mains and the matrices, and it can be in a control group.
  assertEquals(bus, {
    name: true,
    mute: true,
    fader: LEVEL,
    own: true,
    width: true,
    to: { level: LEVEL, taps: ["pre", "post"] },
    groups: true,
    rename: true,
    // Its label has a color and a picture, which can be set. Neither is promised: the board may leave one out.
    color: true,
    icon: true,
    relabel: true,
    // What comes out of it is metered. The meters are asked for apart from all of this: see meters_test.ts.
    meter: { min: -90, max: 18 },
  });
  for (let b = 1; b <= buses; b++) {
    promised.push(`console/bus/${b}/name`, `console/bus/${b}/mute`, `console/bus/${b}/fader`);
    promised.push(`console/bus/${b}/width`);
  }
  assertEquals(placeOf("console/bus/3/fader")!.address, "/bus/3/fdr");
  for (let i = 1; i <= inputs; i++) {
    promised.push(`console/input/${i}/name`, `console/input/${i}/mute`, `console/input/${i}/fader`);
    promised.push(`console/input/${i}/width`);
    for (let b = 1; b <= buses; b++) {
      for (const v of ["level", "pan", "on", "tap"]) promised.push(`console/input/${i}/bus/${b}/${v}`);
    }
  }
  assertEquals(PROMISED.map((p) => p.key).sort(), promised.sort());
  assertEquals([level, fader], [LEVEL, LEVEL]);
  // A preamp is offered where the board answers for one, so it is not among what is promised.
  assertEquals(preamp, { ...GAIN, phantom: true });
  assertEquals(PLACES.filter((p) => p.sometimes).length, inputs * 2);
  // Whether an input is mono or stereo is promised, and the board says it at an address of its own too.
  assertEquals(placeOf(`${IN9}/width`)!.address, "/ch/9/in/set/$mode");
  assertEquals(placeOf(`${IN9}/preamp/gain`)!.address, "/ch/9/in/set/$g");
  assertEquals(placeOf("console/input/41/preamp/phantom")!.address, "/aux/1/in/set/$vph");
  assertEquals(new Set(PLACES.map((p) => p.address)).size, PLACES.length, "no two values share an address");
  // Channels first, then the aux inputs.
  assertEquals([strip(1), strip(40), strip(41), strip(48)], ["/ch/1", "/ch/40", "/aux/1", "/aux/8"]);
  assertEquals(placeOf("console/input/41/bus/16/pan")!.address, "/aux/1/send/16/pan");
  // What the board hands over whole: 48 inputs, 16 buses, and 4 mains, 8 matrices, 16 DCAs, 16 effects and
  // 8 mute groups.
  assertEquals(STRIPS.length, 48 + 16 + 4 + 8 + 16 + 16 + 8);
  assertEquals(
    ["/ch/9", "/ch/9/eq/1g", "/aux/8/name", "/bus/1", "/bus/16/fdr", "/fx/2/mdl", "/dca/16", "/mgrp/8/mute"]
      .map((a) => stripAt(a)?.base),
    [
      IN9,
      IN9,
      "console/input/48",
      "console/bus/1",
      "console/bus/16",
      "console/section/fx/2",
      "console/section/dca/16",
      "console/section/mgrp/8",
    ],
  );
  // An address that is none of them, or one more than the board has, is nothing.
  assertEquals(
    ["/ch/41", "/aux/9", "/ch/9*", "/ch/0", "/bus/17", "/main/5", "/fx/17", "/cfg/1", "/?", "/bus"].map(
      stripAt,
    ),
    Array(10).fill(undefined),
  );
});

Deno.test("an answer is read as the value itself, whichever way the board wrote it", () => {
  const level = placeOf(LEVEL_9_1)!, name = placeOf(`${IN9}/name`)!, mute = placeOf(`${IN9}/mute`)!;
  // Asked: shown, position, number. Told as a subscriber: the number alone.
  assertEquals(valueIn(level, [text("-3.0"), decimal(0.675), decimal(-3)]), -3);
  assertEquals(valueIn(level, [decimal(-6.5)]), -6.5);
  assertEquals(valueIn(level, [text("-oo"), decimal(0), decimal(-144)]), -144);
  assertEquals(valueIn(level, [text("-oo")]), -144);
  // The noise of a 32-bit decimal is dropped.
  assertEquals(valueIn(level, [decimal(Math.fround(-12.3))]), -12.3);
  assertEquals(valueIn(name, [text("Lead Vox")]), "Lead Vox");
  assertEquals(valueIn(mute, [text("1"), decimal(1), whole(1)]), true);
  assertEquals(valueIn(mute, [whole(0)]), false);
  // Handed over with a whole input, a value is text.
  assertEquals([valueShown(level, "-oo"), valueShown(level, "-10.0"), valueShown(level, "3")], [
    -144,
    -10,
    3,
  ]);
  assertEquals([valueShown(mute, "1"), valueShown(mute, "0"), valueShown(name, "")], [true, false, ""]);
  // Anything else is not a value.
  assertEquals(valueIn(level, []), undefined);
  assertEquals(valueIn(level, [text("loud")]), undefined);
  assertEquals(valueIn(level, [text("")]), undefined);
  assertEquals(valueIn(level, [decimal(40)]), undefined, "outside what a send level can be");
  assertEquals(valueIn(name, [decimal(1)]), undefined);
  assertEquals(valueIn(name, [text("x".repeat(65))]), undefined);
  assertEquals(valueIn(mute, [whole(2)]), undefined);
  assertEquals([valueShown(level, "1k0"), valueShown(level, "0x10"), valueShown(mute, "on")], [
    undefined,
    undefined,
    undefined,
  ]);
});

Deno.test("only a WING is taken for a WING", () => {
  assertEquals(identityIn([text("WING,192.0.2.10,Front of house,ngc-full,S123,3.0.5")]), {
    name: "Front of house",
    model: "ngc-full",
    firmware: "3.0.5",
  });
  assertEquals(identityIn([text("X32,192.0.2.10")]), undefined);
  assertEquals(identityIn([]), undefined);
  assertEquals(identityIn([decimal(1)]), undefined);
});

Deno.test("a whole input handed over is read name by name, each from where the last one was", () => {
  // Written by hand in the form the board's documentation shows.
  const handed =
    "in.set.inv=0,trim=0.0,.conn.grp=LCL,in=1,..flt.lc=0,lcf=100.2,hcf=10k02,.clink=0,name=,fdr=-oo," +
    "gate.on=0,ratio='1:3',.main.1.on=1,lvl=0.0,.2.on=0,..send.1.on=0,lvl=-oo,.MX8.pan=0.0,..tapwid=100,postins.w=0.0,.tags=,";
  assertEquals([...settingsIn(handed)!], [
    ["in.set.inv", "0"],
    ["in.set.trim", "0.0"],
    ["in.conn.grp", "LCL"],
    ["in.conn.in", "1"],
    ["flt.lc", "0"],
    ["flt.lcf", "100.2"],
    ["flt.hcf", "10k02"],
    ["clink", "0"],
    ["name", ""],
    ["fdr", "-oo"],
    ["gate.on", "0"],
    ["gate.ratio", "1:3"],
    ["main.1.on", "1"],
    ["main.1.lvl", "0.0"],
    ["main.2.on", "0"],
    ["send.1.on", "0"],
    ["send.1.lvl", "-oo"],
    ["send.MX8.pan", "0.0"],
    ["tapwid", "100"],
    ["postins.w", "0.0"],
    ["tags", ""],
  ]);
  // A quoted value may hold a comma. Written back out, it is the same text again.
  assertEquals([...settingsIn("name='Keys, left',col=3")!], [["name", "Keys, left"], ["col", "3"]]);
  assertEquals(settingsOut([...settingsIn(handed)!]) + ",", handed);

  // Anything that is not wholly of that form is not passed on in part.
  for (
    const bad of [
      "",
      "OK",
      "BUFFER OVERFLOW",
      "name",
      "..name=x",
      "a.b=1,...c=2",
      "name='open",
      "name='x'y,col=1",
      "a b=1",
      "a..b=1",
      "a=1,a=2",
      "=1",
      "a/b=1",
      "a=" + "x".repeat(40_001),
    ]
  ) {
    assertEquals(settingsIn(bad), null, JSON.stringify(bad.slice(0, 20)));
  }
});

Deno.test("the board's own settings are named by their group and the rest, and nothing with a shared name is", () => {
  assertEquals(ownKey(CH9, "eq.1g"), `${IN9}/own/eq/1g`);
  assertEquals(ownKey(CH9, "send.3.pon"), `${IN9}/own/send/3.pon`);
  assertEquals(ownKey(CH9, "send.MX1.plink"), `${IN9}/own/send/MX1.plink`);
  assertEquals(ownKey(CH9, "in.set.trim"), `${IN9}/own/in/set.trim`);
  assertEquals(ownKey(CH9, "led"), `${IN9}/own/strip/led`);
  for (
    const shared of [
      "name",
      "mute",
      "fdr",
      "send.1.lvl",
      "send.16.pan",
      "send.3.on",
      "send.3.mode",
      "main.1.on",
      "main.4.pre",
      "send.MX1.lvl",
      "send.MX8.mode",
      "col",
      "icon",
    ]
  ) {
    assertEquals(ownKey(CH9, shared), undefined, shared);
  }
  // A name with a $ is one of the board's passing values. It is read past, and never offered or written.
  assertEquals([...settingsIn("in.set.$g=10.0,trim=0.0")!.keys()], ["in.set.$g", "in.set.trim"]);
  assertEquals([ownKey(CH9, "in.set.$g"), ownKey(CH9, "$solo"), ownKey(CH9, "eq.$solobd")], [
    undefined,
    undefined,
    undefined,
  ]);
  assertEquals(ownAt(`${IN9}/own/in/set.$g`), undefined);
  assertThrows(() => settingsOut([["in.set.$g", "10"]]));
  // And back again.
  for (const within of ["eq.1g", "send.3.pon", "send.MX1.plink", "in.set.trim", "led", "tags"]) {
    assertEquals(ownAt(ownKey(CH9, within)!), { strip: CH9, within });
  }
  // A bus's own settings are named the same way, under the bus. Its name, mute and fader have shared names.
  assertEquals(ownKey(BUS3, "eq.1g"), "console/bus/3/own/eq/1g");
  assertEquals(ownKey(BUS3, "busmono"), "console/bus/3/own/strip/busmono");
  assertEquals([ownKey(BUS3, "name"), ownKey(BUS3, "mute"), ownKey(BUS3, "fdr")], [
    undefined,
    undefined,
    undefined,
  ]);
  // What a bus sends to a matrix has a shared name. What it sends to another bus is one more of the board's own.
  assertEquals(ownKey(BUS3, "send.MX1.lvl"), undefined);
  assertEquals(ownKey(BUS3, "send.4.lvl"), "console/bus/3/own/send/4.lvl");
  // In another section everything is the board's own, straight under the section. What the board gives no
  // group goes under the board's word for the section.
  assertEquals(ownKey(FX2, "mdl"), "console/section/fx/2/fx/mdl");
  assertEquals(ownKey(FX2, "1"), "console/section/fx/2/fx/1");
  // A DCA's name, mute, fader and label have shared names. The rest of it is the board's own.
  assertEquals(ownKey(stripAt("/dca/1")!, "led"), "console/section/dca/1/dca/led");
  assertEquals(ownKey(stripAt("/dca/1")!, "col"), undefined);
  assertEquals(ownKey(stripAt("/dca/1")!, "fdr"), undefined);
  assertEquals(ownKey(stripAt("/mgrp/1")!, "mute"), undefined);
  // An effect has no mute or fader of that meaning, so whatever it calls by those names stays its own.
  assertEquals(ownKey(FX2, "mute"), "console/section/fx/2/fx/mute");
  assertEquals(ownKey(stripAt("/main/1")!, "eq.1g"), "console/section/main/1/eq/1g");
  assertEquals(ownKey(FX2, "$esrc"), undefined);
  // A group the board named like that one could not be told from it on the way back, so it is not offered.
  assertEquals(ownKey(FX2, "fx.mdl"), undefined);
  for (const [at, within] of [[BUS3, "eq.1g"], [BUS3, "busmono"], [FX2, "mdl"], [FX2, "1"]] as const) {
    assertEquals(ownAt(ownKey(at, within)!), { strip: at, within });
  }
  assertEquals(ownAt("console/bus/17/own/eq/1g"), undefined);
  assertEquals(ownAt("console/section/fx/17/fx/mdl"), undefined);
  assertEquals(ownAt("console/section/lamp/1/fx/mdl"), undefined);
  assertEquals(ownAt("console/section/fx/2/fx"), undefined);
  assertEquals(ownAt("console/input/49/own/eq/1g"), undefined);
  assertEquals(ownAt("console/input/9/own/eq"), undefined);
  assertEquals(ownAt("console/input/9/own/eq/1g/x"), undefined);
  // What may be written back: plain text that cannot end its own value early.
  assertEquals(["2.5", "", "Lead Vox", "1:3", "#D1 #D2"].map(writable), [true, true, true, true, true]);
  assertEquals(["a,b", "it's", "a=b", "x".repeat(65), "line\nbreak", "é"].map(writable), [
    false,
    false,
    false,
    false,
    false,
    false,
  ]);
  assertEquals(
    settingsOut([["eq.1g", "2.5"], ["eq.1f", "1k50"], ["gate.ratio", "1:3"], ["name", "Lead Vox"]]),
    "eq.1g=2.5,1f=1k50,.gate.ratio='1:3',.name='Lead Vox'",
  );
  assertThrows(() => settingsOut([["eq.1g", "1,mute=1"]]));
  assertThrows(() => settingsOut([["eq/1g", "1"]]));
});

Deno.test("it reads every input, bus and section with one question each, and in Listen it only ever asks", async () => {
  const { board, wing, told, health } = joined();
  board.move("/ch/9/name", "Lead Vox");
  board.move("/ch/9/mute", 1);
  board.move("/ch/9/fdr", -4.5);
  board.move("/ch/9/send/1/on", 1);
  board.move("/ch/9/send/1/lvl", -6);
  board.move("/ch/9/send/1/pan", -30);
  board.move("/ch/9/eq/2g", -3.5);
  board.move("/aux/1/name", "Track L");
  board.move("/aux/8/send/16/lvl", 10);
  board.move("/bus/3/name", "Sam ears");
  board.move("/bus/3/fdr", -3);
  board.move("/bus/3/eq/2g", 2.5);
  board.move("/dca/1/mute", 1);
  board.move("/fx/2/dcy", 2.2);

  await wing.start(5000);
  const v = wing.values();
  assertEquals(v[`${IN9}/name`], "Lead Vox");
  assertEquals([v[`${IN9}/mute`], v[`${IN9}/fader`]], [true, -4.5]);
  assertEquals([v[LEVEL_9_1], v[`${IN9}/bus/1/pan`], v[`${IN9}/bus/1/on`]], [-6, -30, true]);
  assertEquals([v[`${IN9}/bus/2/level`], v[`${IN9}/bus/2/on`]], [-144, false]);
  assertEquals(v["console/input/41/name"], "Track L");
  assertEquals(v["console/input/48/bus/16/level"], 10);
  for (const p of PROMISED) assert(p.key in v, p.key);

  // The board's own settings, under its own names and written its own way. None of them is interpreted.
  assertEquals(v[`${IN9}/own/eq/2g`], "-3.5");
  assertEquals(v[`${IN9}/own/eq/mdl`], "STD");
  assertEquals(v[`${IN9}/own/flt/hcf`], "10k02", "a frequency stays as the board wrote it");
  assertEquals(v[`${IN9}/own/gate/ratio`], "1:3");
  assertEquals(v[`${IN9}/own/send/3.pon`], "0");
  assertEquals(v[`${IN9}/own/send/MX1.plink`], "0");
  assertEquals(v[`${IN9}/own/strip/led`], "0");
  // A label's color and picture go under the names every board shares, as the board's own number.
  assertEquals([v[`${IN9}/color`], v[`${IN9}/icon`]], ["1", "0"]);
  assert(!(`${IN9}/own/strip/col` in v) && !(`${IN9}/own/strip/icon` in v));
  assertEquals(v[`${IN9}/own/in/conn.grp`], "OFF");
  // Nothing is offered twice, and an aux input has no gate to offer.
  for (const twice of ["strip/mute", "strip/name", "strip/fdr", "send/1.lvl", "send/1.on", "send/1.pan"]) {
    assert(!(`${IN9}/own/${twice}` in v), twice);
  }
  assert(!("console/input/41/own/gate/on" in v) && "console/input/41/own/dyn/depth" in v);
  // A bus itself: its name, mute and fader under their shared names, and the rest under the board's.
  assertEquals([v["console/bus/3/name"], v["console/bus/3/fader"], v["console/bus/3/mute"]], [
    "Sam ears",
    -3,
    false,
  ]);
  assertEquals([v["console/bus/3/own/eq/2g"], v["console/bus/3/own/send/4.lvl"]], ["2.5", "-oo"]);
  assert(!("console/bus/3/own/strip/fdr" in v) && "console/bus/3/own/strip/busmono" in v);
  // The board's other sections, each under the board's word for it. An effect has whatever its model has.
  assertEquals(
    [
      v["console/section/fx/2/fx/mdl"],
      v["console/section/fx/2/fx/dcy"],
      v["console/section/fx/2/fx/1"],
      v["console/section/fx/9/fx/mdl"],
      v["console/section/fx/9/fx/dcy"],
    ],
    ["PLATE", "2.2", "0.0", "NONE", undefined],
  );
  assertEquals(
    [
      v["console/section/dca/1/color"],
      v["console/section/main/1/eq/on"],
      v["console/section/mtx/8/dir/tap"],
    ],
    ["1", "0", "PRE"],
  );
  // Every setting the board handed over is one value, under a shared name or the board's own. The mono
  // switch of a bus, a main and a matrix is two: the board's own, and whether the strip is mono or stereo.
  // Then what the driver works out or asks for apart: what kind of thing each section is, which of 16
  // control groups each strip that carries sound is in, a preamp's two for the 24 channels that have one,
  // whether each input is mono or stereo, and what feeds each input.
  const handed = [...board.strips.values()].reduce((n, names) => n + names.length, 0);
  assertEquals(
    Object.keys(v).length,
    handed + (16 + 4 + 8) + 52 + 16 * (48 + 16 + 4 + 8) + 24 * 2 + 48 + 48,
  );
  assertEquals(health(), ["ok"]);
  assertEquals(told.events, [["console.connected", {
    model: "ngc-full",
    firmware: "3.0.5",
    name: "Pretend",
  }]]);

  // The whole board took one question for who is there, and one for each input, bus and section. The rest
  // asked after preamps.
  assertEquals(board.heard.filter(handover).length, STRIPS.length);
  assertEquals(board.heard.filter((m) => !preampQuestion(m) && m.address !== "/?").length, STRIPS.length);

  // Asked to set something, it sends nothing.
  const refused = await wing.set({
    [LEVEL_9_1]: 0,
    [`${IN9}/mute`]: false,
    [`${IN9}/own/eq/2g`]: "0",
    "console/bus/3/fader": 0,
    "console/bus/3/own/eq/2g": "0",
    "console/section/fx/2/fx/dcy": "5",
  });
  assertEquals(Object.values(refused.errors).map((e) => e.code), Array(6).fill("read_only"));
  assertEquals(refused.values, {});
  assertEquals(board.changes, []);
  assertEquals([board.at("/ch/9/send/1/lvl"), board.at("/ch/9/eq/2g")], [-6, -3.5]);
  assert(!board.heard.some((m) => m.address === "/*S"), "it does not subscribe unless asked to");
  wing.close();
});

Deno.test("in Act it sets a value and reports what the board then holds", async () => {
  const { board, wing } = joined();
  wing.setMode("act");
  await wing.start(5000);

  const done = await wing.set({
    [LEVEL_9_1]: -12.5,
    [`${IN9}/bus/2/pan`]: 40,
    [`${IN9}/bus/2/on`]: true,
    [`${IN9}/mute`]: true,
    [`${IN9}/fader`]: -3,
  });
  assertEquals(done, {
    values: {
      [LEVEL_9_1]: -12.5,
      [`${IN9}/bus/2/pan`]: 40,
      [`${IN9}/bus/2/on`]: true,
      [`${IN9}/mute`]: true,
      [`${IN9}/fader`]: -3,
    },
    errors: {},
  });
  assertEquals(
    ["/ch/9/send/1/lvl", "/ch/9/send/2/pan", "/ch/9/send/2/on", "/ch/9/mute", "/ch/9/fdr"].map((a) =>
      board.at(a)
    ),
    [-12.5, 40, 1, 1, -3],
  );
  assertEquals(wing.values()[LEVEL_9_1], -12.5);

  // This board keeps one send below 0 dB. What is reported is what it holds, not what was asked for.
  const held = board.tree.get("/ch/9/send/3/lvl")!;
  if (held.kind === "f") held.max = 0;
  const kept = await wing.set({ [`${IN9}/bus/3/level`]: 6 });
  assertEquals(kept.values, { [`${IN9}/bus/3/level`]: 0 });

  // What cannot be set is refused before anything is sent.
  const before = board.changes.length;
  const no = await wing.set({
    [LEVEL_9_1]: 60,
    [`${IN9}/bus/1/pan`]: -101,
    [`${IN9}/name`]: "Mine\tnow",
    [`${IN9}/source`]: "LCL 2",
    "console/input/49/bus/1/level": 0,
    [`${IN9}/bus/4/level`]: "loud",
    [`${IN9}/bus/5/level`]: NaN,
    [`${IN9}/mute`]: 1,
  });
  assertEquals(Object.fromEntries(Object.entries(no.errors).map(([k, e]) => [k, e.code])), {
    [LEVEL_9_1]: "out_of_range",
    [`${IN9}/bus/1/pan`]: "out_of_range",
    [`${IN9}/name`]: "invalid",
    [`${IN9}/source`]: "unknown_key",
    "console/input/49/bus/1/level": "unknown_key",
    [`${IN9}/bus/4/level`]: "invalid",
    [`${IN9}/bus/5/level`]: "invalid",
    [`${IN9}/mute`]: "invalid",
  });
  assertEquals(no.values, {});
  assertEquals(board.changes.length, before);

  // Put back in Listen while it runs, it stops sending changes at once.
  wing.setMode("listen");
  assertEquals((await wing.set({ [LEVEL_9_1]: 0 })).errors[LEVEL_9_1].code, "read_only");
  assertEquals(board.changes.length, before);
  wing.close();
});

Deno.test("the board's own settings go back in one message for each input, and come back as the board wrote them", async () => {
  const { board, wing, sent } = joined();
  wing.setMode("act");
  await wing.start(5000);
  const before = board.changes.length;

  const done = await wing.set({
    [`${IN9}/own/eq/on`]: "1",
    [`${IN9}/own/eq/2g`]: "2.54",
    [`${IN9}/own/eq/2f`]: "1k50",
    [`${IN9}/own/dyn/mdl`]: "LA",
    [`${IN9}/own/gate/ratio`]: "1:4",
    [`${IN9}/own/strip/tags`]: "#D1 #D2",
    "console/input/10/own/eq/on": "1",
  });
  assertEquals(done.errors, {});
  assertEquals(done.values, {
    [`${IN9}/own/eq/on`]: "1",
    [`${IN9}/own/eq/2g`]: "2.5", // the board's way of writing 2.54
    [`${IN9}/own/eq/2f`]: "1k50",
    [`${IN9}/own/dyn/mdl`]: "LA",
    [`${IN9}/own/gate/ratio`]: "1:4",
    [`${IN9}/own/strip/tags`]: "#D1 #D2",
    "console/input/10/own/eq/on": "1",
  });
  assertEquals([board.at("/ch/9/eq/2g"), board.at("/ch/9/eq/2f"), board.at("/ch/9/dyn/mdl")], [
    2.54,
    1500,
    "LA",
  ]);
  assertEquals(wing.values()[`${IN9}/own/eq/2g`], "2.5");
  // Two inputs, two messages, each to the input's own address.
  const wrote = board.changes.slice(before);
  assertEquals(wrote.map((m) => m.address).sort(), ["/ch/10", "/ch/9"]);
  assertEquals(
    wrote.find((m) => m.address === "/ch/9")!.args[0].value,
    "eq.on=1,2g=2.54,2f=1k50,.dyn.mdl=LA,.gate.ratio='1:4',.tags='#D1 #D2'",
  );
  assertEquals(sent("/ch/9/eq/2g"), 0, "none of them was sent to an address of its own");

  // Only what the board handed over can be set, and only as text that cannot say more than one value.
  const at = board.changes.length;
  const no = await wing.set({
    [`${IN9}/own/eq/9g`]: "1",
    [`${IN9}/own/reverb/size`]: "1",
    [`${IN9}/own/strip/mute`]: "1",
    "console/input/41/own/gate/on": "1",
    [`${IN9}/own/eq/1g`]: 2,
    [`${IN9}/own/eq/3g`]: "1,mute=1",
    [`${IN9}/own/eq/4g`]: "it's",
  });
  assertEquals(Object.values(no.errors).map((e) => e.code), [
    "unknown_key",
    "unknown_key",
    "unknown_key",
    "unknown_key",
    "invalid",
    "invalid",
    "invalid",
  ]);
  assertEquals(board.changes.length, at);

  // A value the board will not take is reported as what it still holds.
  const kept = await wing.set({ [`${IN9}/own/eq/1g`]: "loud" });
  assertEquals(kept.values, { [`${IN9}/own/eq/1g`]: "0.0" });
  wing.close();
});

Deno.test("a preamp's gain and phantom power are read where an input has a preamp, and set only by name", async () => {
  const { board, wing, told, health } = joined({ answerMs: 5, beatMs: 10, readEvery: 1 });
  board.move("/ch/9/in/set/$g", 30);
  board.move("/ch/9/in/set/$vph", 1);
  await wing.start(5000);
  const v = wing.values();
  assertEquals([v[`${IN9}/preamp/gain`], v[`${IN9}/preamp/phantom`]], [30, true]);
  assertEquals([v["console/input/1/preamp/gain"], v["console/input/1/preamp/phantom"]], [0, false]);
  // An input with no preamp has no gain to show. That is not something missing.
  for (
    const none of [
      "console/input/25/preamp/gain",
      "console/input/25/preamp/phantom",
      "console/input/41/preamp/gain",
    ]
  ) {
    assert(!(none in v), none);
  }
  assertEquals(health(), ["ok"]);
  // The board does not hand them over with an input, so they are not among its own settings either.
  assert(!Object.keys(v).some((k) => k.includes("/own/") && /\$|vph/.test(k)));

  // In Listen nothing is sent. In Act each is set at its own address, and what the board holds comes back.
  assertEquals(
    (await wing.set({ [`${IN9}/preamp/gain`]: 20 })).errors[`${IN9}/preamp/gain`].code,
    "read_only",
  );
  assertEquals(board.changes, []);
  wing.setMode("act");
  const done = await wing.set({ [`${IN9}/preamp/gain`]: 13, [`${IN9}/preamp/phantom`]: false });
  assertEquals(done, {
    values: { [`${IN9}/preamp/gain`]: 12.5, [`${IN9}/preamp/phantom`]: false },
    errors: {},
  });
  assertEquals([board.at("/ch/9/in/set/$g"), board.at("/ch/9/in/set/$vph")], [12.5, 0]);
  const no = await wing.set({
    [`${IN9}/preamp/gain`]: 60,
    "console/input/25/preamp/gain": 10,
    "console/input/25/preamp/phantom": true,
    [`${IN9}/preamp/phantom`]: 1,
  });
  assertEquals(Object.values(no.errors).map((e) => e.code), [
    "out_of_range",
    "unknown_key",
    "unknown_key",
    "invalid",
  ]);
  // Writing an input's own settings never carries a preamp along.
  await wing.set({ [`${IN9}/own/in/set.trim`]: "3", [`${IN9}/own/eq/on`]: "1" });
  assert(!board.changes.some((m) => String(m.args[0].value).includes("$")));
  assertEquals(board.at("/ch/9/in/set/$g"), 12.5);

  // Given a source with no preamp, the input stops having one on the hub too.
  board.tree.delete("/ch/9/in/set/$g");
  board.tree.delete("/ch/9/in/set/$vph");
  await until("the hub is told everything again", () => told.replaced > 0);
  assert(!(`${IN9}/preamp/gain` in wing.values()) && !(`${IN9}/preamp/phantom` in wing.values()));
  assert("console/input/1/preamp/gain" in wing.values());
  wing.close();
});

Deno.test("a bus and an effect are set like an input: a shared value by its address, the rest in one message each", async () => {
  const { board, wing, sent } = joined();
  wing.setMode("act");
  await wing.start(5000);
  board.heard.length = 0;
  const done = await wing.set({
    "console/bus/3/fader": -6.004,
    "console/bus/3/mute": true,
    "console/bus/3/own/eq/2g": "2.54",
    "console/bus/3/own/eq/on": "1",
    "console/section/fx/2/fx/dcy": "3",
    "console/section/fx/2/fx/mdl": "HALL",
    "console/section/dca/1/mute": true,
    "console/bus/3/name": 3,
    "console/section/fx/2/fx/no-such": "1",
    "console/section/fx/2/par/time": "1",
    "console/section/lamp/1/lamp/on": "1",
  });
  // What the board holds is what is reported, written its way.
  assertEquals(done.values, {
    "console/bus/3/fader": -6,
    "console/bus/3/mute": true,
    "console/bus/3/own/eq/2g": "2.5",
    "console/bus/3/own/eq/on": "1",
    "console/section/fx/2/fx/dcy": "3.0",
    "console/section/fx/2/fx/mdl": "HALL",
    "console/section/dca/1/mute": true,
  });
  assertEquals(
    Object.fromEntries(Object.entries(done.errors).map(([k, e]) => [k, e.code])),
    {
      "console/bus/3/name": "invalid",
      "console/section/fx/2/fx/no-such": "unknown_key",
      "console/section/fx/2/par/time": "unknown_key",
      "console/section/lamp/1/lamp/on": "unknown_key",
    },
  );
  assertEquals([board.at("/bus/3/fdr"), board.at("/bus/3/mute"), board.at("/bus/3/eq/2g")], [-6, 1, 2.54]);
  assertEquals([board.at("/fx/2/dcy"), board.at("/fx/2/mdl"), board.at("/dca/1/mute")], [3, "HALL", 1]);
  // One message for each of them that had settings of the board's own to take.
  const written = board.changes.filter((m) => m.args[0].type === "s").map((
    m,
  ) => [m.address, m.args[0].value]);
  assertEquals(written.sort(), [
    ["/bus/3", "eq.2g=2.54,on=1"],
    ["/fx/2", "dcy=3,mdl=HALL"],
  ]);
  assertEquals([sent("/bus/3/fdr"), sent("/bus/3/mute")], [2, 2], "each set, then asked what it holds");
  wing.close();
});

Deno.test("a section the board does not hand over is left out, and nothing is said to be missing", async () => {
  const { board, wing, told, health, sent } = joined({ answerMs: 3, beatMs: 10, readEvery: 1 });
  // As a smaller board might: no mute groups, and no effects past the eighth.
  board.ignores = (a) => a.startsWith("/mgrp/") || /^\/fx\/(9|1[0-6])$/.test(a);
  await wing.start(20000);
  const v = wing.values();
  assert("console/section/fx/8/fx/mdl" in v && "console/section/dca/16/fader" in v);
  assert(
    !Object.keys(v).some((k) =>
      k.startsWith("console/section/mgrp/") || k.startsWith("console/section/fx/9/")
    ),
  );
  assertEquals(health(), ["ok"]);
  assertEquals(told.events.filter((e) => e[0] === "console.unread"), []);
  // It is not asked for again at every reading.
  const asked = sent("/mgrp/1");
  const readings = () => sent("/dca/1");
  const then = readings();
  await until("two more readings", () => readings() >= then + 2);
  assertEquals(sent("/mgrp/1"), asked);
  // A section that stops being handed over is gone from the hub, like a setting the board no longer has.
  const before = told.replaced;
  board.ignores = (a) => a.startsWith("/mgrp/") || a.startsWith("/fx/");
  await until("the effects are gone", () => !("console/section/fx/8/fx/mdl" in wing.values()));
  assert(told.replaced > before, "and the hub is told all the values again");
  assertEquals(health(), ["ok"]);
  wing.close();
});

Deno.test("a board that stops answering after a set is reported, not guessed at", async () => {
  const { board, wing } = joined({ answerMs: 5 });
  wing.setMode("act");
  await wing.start(5000);
  board.ignores = (a, m) => a === "/ch/9/send/1/lvl" || (a === "/ch/9" && handover(m));
  const r = await wing.set({ [LEVEL_9_1]: -20, [`${IN9}/own/eq/1g`]: "3" });
  assertEquals(Object.values(r.errors).map((e) => e.code), ["timeout", "timeout"]);
  assertEquals(r.values, {});
  wing.close();
});

Deno.test("a change made at the board shows up at the next reading", async () => {
  const { board, wing, told, sent } = joined({ beatMs: 10, readEvery: 1 });
  await wing.start(5000);
  told.changed.length = 0;
  board.move("/ch/9/send/1/lvl", -3);
  board.move("/ch/9/eq/1g", 4);
  await until(
    "the changes are passed on",
    () => told.changed.some((c) => c[LEVEL_9_1] === -3 && c[`${IN9}/own/eq/1g`] === "4.0"),
  );
  assertEquals(sent("/*S"), 0);
  wing.close();
});

Deno.test("subscribed, a change is heard as it happens, and the subscription is kept alive", async () => {
  const { board, wing, told, sent } = joined({ beatMs: 10, readEverySubscribed: 100000 });
  wing.subscribe = true;
  await wing.start(5000);
  assert(sent("/*S") >= 1);
  const asked = sent("/ch/9");
  told.changed.length = 0;
  board.move("/ch/9/send/1/lvl", -3);
  board.move("/ch/9/name", "Lead");
  await until("the changes are passed on", () => told.changed.length > 0);
  assertEquals(told.changed, [{ [LEVEL_9_1]: -3, [`${IN9}/name`]: "Lead" }], "together, in one message");
  assertEquals(sent("/ch/9"), asked, "it was told, it did not have to ask");

  // Told that one of the board's own settings changed, it reads that input again, once, for the board's
  // own way of writing it.
  board.move("/ch/9/eq/1g", 4);
  board.move("/ch/9/eq/1f", 2500);
  await until("the input is read again", () => told.changed.some((c) => c[`${IN9}/own/eq/1f`] === "2k50"));
  assertEquals(wing.values()[`${IN9}/own/eq/1g`], "4.0");
  assertEquals(sent("/ch/9"), asked + 1);
  assertEquals(sent("/ch/10"), 1, "and no other input");
  // The same for a bus and for an effect: a value with a shared name is heard, and one of the board's own
  // has that bus or that effect read again.
  board.move("/bus/3/fdr", -9);
  await until(
    "the bus's fader is passed on",
    () => told.changed.some((c) => c["console/bus/3/fader"] === -9),
  );
  assertEquals(sent("/bus/3"), 1, "it was told, it did not have to ask");
  board.move("/fx/2/dcy", 4.5);
  await until(
    "the effect is read again",
    () => told.changed.some((c) => c["console/section/fx/2/fx/dcy"] === "4.5"),
  );
  assertEquals([sent("/fx/2"), sent("/fx/3")], [2, 1]);
  await until("the subscription is renewed", () => sent("/*S") >= 3);
  // Subscribing is a question too: in Listen nothing that changes the board has been sent.
  assertEquals(board.changes, []);
  wing.close();
});

Deno.test("a setting the board no longer has is gone from the hub too", async () => {
  const { board, wing, told } = joined({ beatMs: 10, readEvery: 1 });
  await wing.start(5000);
  assert(`${IN9}/own/dynxo/depth` in wing.values());
  // As a board might do when a channel is given a different compressor.
  board.strips.set("/ch/9", board.strips.get("/ch/9")!.filter((n) => !n.startsWith("dynxo.")));
  await until("the hub is told everything again", () => told.replaced > 0);
  assert(!(`${IN9}/own/dynxo/depth` in wing.values()));
  assert(`${IN9}/own/dyn/thr` in wing.values() && "console/input/10/own/dynxo/depth" in wing.values());
  wing.close();
});

Deno.test("a lost datagram is asked for again", async () => {
  const { board, wing, health, sent } = joined({ answerMs: 10 });
  board.move("/ch/1/name", "Kick");
  board.move("/ch/3/send/3/lvl", -9);
  // The first question of all is lost, and then five more once the reading is under way.
  board.lose = 1;
  let once = false;
  board.ignores = (a) => {
    if (a === "/ch/1" && !once) (once = true, board.lose = 5);
    return false;
  };
  await wing.start(5000);
  assertEquals(health(), ["ok"]);
  assertEquals(wing.values()["console/input/1/name"], "Kick");
  assertEquals(wing.values()["console/input/3/bus/3/level"], -9);
  assertEquals(sent("/?"), 1, "the lost one never reached the board, the second did");
  wing.close();
});

Deno.test("a board that is not there is reported, and read once it is", async () => {
  const { board, wing, told, health } = joined({ answerMs: 5, beatMs: 10 });
  board.off = true;
  board.move("/ch/9/send/1/lvl", -6);
  await wing.start(5000);
  assertEquals(health()![0], "down");
  assert(health()![1]!.startsWith("No answer from the board."));
  assertEquals(wing.values()[LEVEL_9_1], -144, "nothing is known about it yet");
  // Everything promised, and what feeds each input, which is not known until the board hands an input over.
  assertEquals(Object.keys(wing.values()).length, PROMISED.length + 48, "and none of its own settings");
  assertEquals(told.events, []);

  board.off = false;
  await until("it is found and read", () => health()![0] === "ok");
  assertEquals(wing.values()[LEVEL_9_1], -6);
  assertEquals(told.events.map((e) => e[0]), ["console.connected"]);

  // Switched off again. One missed beat is not enough to say so. Two are. What it last said is kept.
  board.off = true;
  await until("it is reported gone", () => health()![0] === "down");
  assertEquals(told.events.map((e) => e[0]), ["console.connected", "console.disconnected"]);
  assertEquals(wing.values()[LEVEL_9_1], -6);

  board.off = false;
  board.move("/ch/9/send/1/lvl", 0);
  await until("it is read again", () => health()![0] === "ok" && wing.values()[LEVEL_9_1] === 0);
  wing.close();
});

Deno.test("a board that goes quiet part way through a reading is gone, not half read", async () => {
  const { board, wing, health } = joined({ answerMs: 3, beatMs: 10000 });
  board.ignores = (a) => {
    if (a === "/ch/20") board.off = true;
    return false;
  };
  await wing.start(5000);
  assertEquals(health()![0], "down");
  wing.close();
});

Deno.test("a board that does not hand over inputs is still read, one value at a time, and says so", async () => {
  const { board, wing, told, health, sent } = joined({ answerMs: 3, beatMs: 10, readEvery: 1 });
  // As other firmware might: no handing over, and no pan on a send.
  board.ignores = (a, m) => handover(m) || a.endsWith("/pan");
  board.move("/ch/9/send/1/lvl", -6);
  board.move("/ch/9/mute", 1);
  board.move("/bus/3/fdr", -3);
  await wing.start(20000);
  assertEquals(health(), [
    "degraded",
    "The board does not hand over whole inputs. Names, mutes, faders and sends are read one at a time, and its own settings and other sections are not read.",
  ]);
  assertEquals([wing.values()[LEVEL_9_1], wing.values()[`${IN9}/mute`]], [-6, true]);
  // A bus's name, mute and fader are read one at a time as well.
  assertEquals(wing.values()["console/bus/3/fader"], -3);
  assertEquals(
    Object.keys(wing.values()).length,
    PROMISED.length + 24 * 2 + 48,
    "none of its own settings, and none of its other sections",
  );
  const unread = told.events.filter((e) => e[0] === "console.unread");
  assertEquals(unread.length, 1);
  assertEquals([unread[0][1]!.handsOverInputs, unread[0][1]!.silent], [false, 768]);
  assertEquals((unread[0][1]!.examples as string[])[0], "/ch/1/send/1/pan");

  // Later readings ask a few inputs to hand over again, leave the silent addresses alone, and say nothing new.
  const asked = sent("/ch/1/send/1/pan");
  const readings = () => sent("/ch/1/name");
  const then = readings(), handovers = board.heard.filter(handover).length;
  await until("two more readings", () => readings() >= then + 2);
  assertEquals(sent("/ch/1/send/1/pan"), asked);
  // Eight inputs are asked at a time, each twice, before it is clear again that none will be handed over.
  const more = readings() - then + 1;
  assert(board.heard.filter(handover).length <= handovers + more * 8 * 2, "a few asked, not all of them");
  assertEquals(told.events.filter((e) => e[0] === "console.unread").length, 1);
  wing.close();
});

Deno.test("an answer it does not understand is left unread and said so", async () => {
  const { board, wing, told, health } = joined();
  board.tree.set("/ch/9/send/1/lvl", { kind: "s", value: "loud" });
  board.tree.set("/ch/9/send/2/lvl", { kind: "f", value: 55, min: -200, max: 99 });
  board.strips.set("/ch/12", board.strips.get("/ch/12")!.filter((n) => n !== "mute"));
  await wing.start(5000);
  assertEquals(health(), [
    "degraded",
    "3 answers from the board are missing or not understood. The log names them.",
  ]);
  assertEquals(wing.values()[LEVEL_9_1], -144);
  assertEquals(wing.values()[`${IN9}/bus/2/level`], -144, "a level no send can have is not passed on");
  assertEquals(wing.values()[`${IN9}/own/eq/mdl`], "STD", "the rest of the input is");
  const unread = told.events.find((e) => e[0] === "console.unread")![1]!;
  assertEquals(unread.notUnderstood, 3);
  assertEquals(unread.examples, [
    "/ch/9/send/1/lvl (handed over as text)",
    "/ch/9/send/2/lvl (handed over as text)",
    "/ch/12/mute (not in what the board handed over)",
  ]);
  wing.close();
});

Deno.test("the first full state does not wait for a slow board", async () => {
  const { board, wing, health } = joined({ answerMs: 50 });
  board.ignores = (a) => a === "/ch/3" || a.startsWith("/ch/3/");
  const began = Date.now();
  await wing.start(60);
  assert(Date.now() - began < 1000);
  assertEquals(health(), ["degraded", "Reading the board."]);
  wing.close();
});
