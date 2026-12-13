// The driver against a pretend board, in memory. No network is used, so these run with no permissions.

import manifest from "./plugin.json" with { type: "json" };
import { HEAR, type Pace, X32 } from "./board.ts";
import { labelsOf } from "./effects.ts";
import { block, decimal, encode, text, whole } from "./osc.ts";
import { HEARING_MS, PretendX32 } from "./pretend_x32_test.ts";
import type { HealthStatus, Values } from "./sdk.ts";
import { assert, assertEquals, until } from "./testing_test.ts";
import {
  ADDRESSES,
  dbAt,
  expected,
  GAIN,
  gainOut,
  groupAround,
  groupAt,
  groupOf,
  GROUPS,
  handedIn,
  identityIn,
  KNOWN,
  LEVEL,
  mainMetersIn,
  METER,
  metersIn,
  near,
  otherHalf,
  pairAt,
  pairOf,
  PAIRS,
  placeOf,
  PLACES,
  placesAt,
  positionAt,
  strip,
  toSet,
  valueIn,
  WHO,
  writable,
} from "./x32.ts";

/** A driver and a pretend board, joined the way a network joins them: nothing arrives in the same breath. */
function joined(pace: Partial<Pace> = {}, mode: "listen" | "act" = "listen") {
  const board = new PretendX32();
  const told = {
    changed: [] as Values[],
    replaced: 0,
    meters: [] as Record<string, number>[],
    health: [] as [HealthStatus, string?][],
    events: [] as [string, Record<string, unknown>?][],
  };
  const x32: X32 = new X32(
    (packet) =>
      queueMicrotask(() =>
        board.handle(packet, (answer) => queueMicrotask(() => x32.receive(answer)), "driver")
      ),
    {
      changed: (v) => told.changed.push(v),
      replaced: () => told.replaced++,
      meters: (v) => told.meters.push(v),
      health: (s, r) => told.health.push(r === undefined ? [s] : [s, r]),
      event: (n, d) => told.events.push(d === undefined ? [n] : [n, d]),
    },
    { answerMs: 40, beatMs: 30, tellMs: 2, ...pace },
  );
  x32.setMode(mode);
  const health = () => told.health.at(-1);
  const sent = (address: string) => board.heard.filter((m) => m.address === address).length;
  return { board, x32, told, health, sent };
}

/** The groups kept as one line each: every strip's, and which effect is in each slot. */
const LINES = GROUPS.filter((g) => !g.effect || g.effect.holds === "effect").length;
/**
 * What the pretend board's effects come to beside that: the two sides of each of the first four, and the
 * settings of what it starts with in each slot.
 */
const EFFECT_VALUES = 4 * 2 +
  ["HALL", "PLAT", "DLY", "D/RV", "GEQ2", "GEQ", "DES", "LEC"].reduce(
    (n, word) => n + labelsOf(word)!.length,
    0,
  );

const IN9 = "console/input/9";
const LEVEL_9_1 = `${IN9}/bus/1/level`;

Deno.test("the values with shared names are the ones its manifest promises", () => {
  const { inputs, buses, level, pan, mute, fader, sendOn, bus, own, preamp, meter, sections, section } =
    manifest.capabilities.console;
  assert(pan && mute && sendOn && own && sections);
  const onward = { level: LEVEL, taps: ["input", "pre-eq", "post-eq", "pre", "post"] };
  assertEquals(section, {
    name: true,
    mute: true,
    fader: LEVEL,
    meter: METER,
    kind: true,
    linked: true,
    width: true,
    to: onward,
    groups: true,
    rename: true,
    color: true,
    icon: true,
    relabel: true,
  });
  assertEquals(bus, {
    name: true,
    mute: true,
    fader: LEVEL,
    own: true,
    meter: METER,
    linked: true,
    to: onward,
    groups: true,
    rename: true,
    color: true,
    icon: true,
    relabel: true,
  });
  // An input's send is taken at any of six places. What goes to a main has no place of its own.
  assertEquals(
    [manifest.capabilities.console.taps, manifest.capabilities.console.to],
    [[...onward.taps, "group"], { level: LEVEL }],
  );
  // A preamp is offered where the board says an input has one, so it is not among what is promised.
  assertEquals([preamp, meter], [{ ...GAIN, phantom: true }, METER]);
  assertEquals([level, fader], [LEVEL, LEVEL]);
  const promised: string[] = [];
  for (let b = 1; b <= buses; b++) {
    promised.push(`console/bus/${b}/name`, `console/bus/${b}/mute`, `console/bus/${b}/fader`);
    promised.push(`console/bus/${b}/color`, `console/bus/${b}/icon`);
  }
  for (let i = 1; i <= inputs; i++) {
    promised.push(`console/input/${i}/name`, `console/input/${i}/mute`, `console/input/${i}/fader`);
    promised.push(`console/input/${i}/color`, `console/input/${i}/icon`);
    // What feeds a channel and an aux input is asked of the board. An effect return's is known.
    if (i <= 40) promised.push(`console/input/${i}/source`);
    for (let b = 1; b <= buses; b++) {
      for (const v of ["level", "pan", "on", "tap"]) promised.push(`console/input/${i}/bus/${b}/${v}`);
    }
  }
  // Its mains, matrices and DCAs are sections, under the names the board has for them. The hub is promised
  // none of them by name, and is told of each.
  const sectioned: string[] = [];
  for (const which of ["main/st", "main/m", "mtx/1", "mtx/6", "dca/1", "dca/8"]) {
    const at = `console/section/${which}`;
    sectioned.push(`${at}/name`, `${at}/mute`, `${at}/fader`);
  }
  const held = PLACES.map((p) => p.key);
  // What goes where and what is in which group is under names of the board's, so it is told and not
  // promised either: 3 into the mains and 14 groups for each input, and 18 more into the matrices for a bus.
  const routed = (k: string) => /\/(to|in)\//.test(k);
  const strips = held.filter((k) => !k.startsWith("console/section/"));
  assertEquals(strips.filter((k) => !routed(k)).sort(), promised.sort());
  assertEquals(strips.filter(routed).length, inputs * (3 + 14) + buses * (3 + 18 + 14));
  // A main has its three, its label's color and icon, what it sends to six matrices, and its groups. A
  // matrix has its three, its label and its groups. A DCA has its three and its label, and a mute group its
  // one switch.
  assertEquals(
    held.filter((k) => k.startsWith("console/section/")).length,
    2 * (3 + 18 + 14 + 2) + 6 * (3 + 14 + 2) + 8 * (3 + 2) + 6,
  );
  assertEquals(sectioned.filter((k) => !held.includes(k)), []);
  // Channels first, then the aux inputs, then the effect returns. The board counts with two digits.
  assertEquals([strip(1), strip(32), strip(33), strip(40), strip(41), strip(48)], [
    "/ch/01",
    "/ch/32",
    "/auxin/01",
    "/auxin/08",
    "/fxrtn/01",
    "/fxrtn/08",
  ]);
  assertEquals(placeOf(`${IN9}/name`)!.address, "/ch/09/config/name");
  assertEquals(placeOf(`${IN9}/mute`)!.address, "/ch/09/mix/on");
  assertEquals(placeOf(`${IN9}/fader`)!.address, "/ch/09/mix/fader");
  assertEquals(placeOf(`${IN9}/bus/16/level`)!.address, "/ch/09/mix/16/level");
  assertEquals(placeOf("console/input/48/bus/3/on")!.address, "/fxrtn/08/mix/03/on");
  assertEquals(placeOf("console/bus/3/fader")!.address, "/bus/03/mix/fader");
  // A main and a matrix keep theirs where a bus does. A DCA is counted with one digit, and keeps its mute
  // and fader one step higher.
  assertEquals(
    [
      "main/st/fader",
      "main/m/mute",
      "main/st/name",
      "mtx/6/fader",
      "mtx/2/mute",
      "dca/8/fader",
      "dca/1/mute",
      "dca/3/name",
    ].map((k) => placeOf(`console/section/${k}`)!.address),
    [
      "/main/st/mix/fader",
      "/main/m/mix/on",
      "/main/st/config/name",
      "/mtx/06/mix/fader",
      "/mtx/02/mix/on",
      "/dca/8/fader",
      "/dca/1/on",
      "/dca/3/config/name",
    ],
  );
  assertEquals(
    ["mtx/7/fader", "dca/9/fader", "dca/0/fader", "main/lr/fader", "fx/1/fader", "main/st/pan"].map((k) =>
      placeOf(`console/section/${k}`)
    ),
    Array(6).fill(undefined),
  );
  // What feeds a channel or an aux input is read and never set. Everything else can be set, a name too.
  assertEquals(
    PLACES.filter((p) => !p.writable).map((p) => p.key.split("/").pop()),
    Array(32 + 8).fill("source"),
  );
  // Every address this driver asks about is one the pretend board has, and each is asked about once.
  const board = new PretendX32();
  assertEquals(ADDRESSES.filter((a) => !board.tree.has(a)), []);
  assertEquals(new Set(ADDRESSES).size, ADDRESSES.length);
});

Deno.test("the two buses of a pair share the one pan the board keeps for them", () => {
  assertEquals([1, 2, 3, 4, 15, 16].map(pairOf), [1, 1, 3, 3, 15, 15]);
  const odd = placeOf(`${IN9}/bus/3/pan`)!, even = placeOf(`${IN9}/bus/4/pan`)!;
  assertEquals([odd.address, even.address], ["/ch/09/mix/03/pan", "/ch/09/mix/03/pan"]);
  assertEquals(placesAt("/ch/09/mix/03/pan").map((p) => p.key), [odd.key, even.key]);
  // Where a send is taken is kept the same way, and so is where a bus or a main is taken for a matrix.
  assertEquals(placesAt("/ch/09/mix/03/type").map((p) => p.key), [`${IN9}/bus/3/tap`, `${IN9}/bus/4/tap`]);
  assertEquals(placesAt("/bus/03/mix/05/type").map((p) => p.key), [
    "console/bus/3/to/mtx/5/tap",
    "console/bus/3/to/mtx/6/tap",
  ]);
  // Which DCAs a strip is in is one number, a bit for each, and so is which mute groups.
  assertEquals(placesAt("/ch/09/grp/dca").map((p) => [p.key, p.bit]).slice(0, 2), [
    [`${IN9}/in/dca/1`, 0],
    [`${IN9}/in/dca/2`, 1],
  ]);
  assertEquals([placesAt("/ch/09/grp/dca").length, placesAt("/mtx/02/grp/mute").length], [8, 6]);
  // Nothing else shares an address.
  assertEquals(
    ADDRESSES.filter((a) => placesAt(a).length > 1).filter((a) =>
      !/\/(pan|type|grp\/dca|grp\/mute)$/.test(a)
    ),
    [],
  );
});

Deno.test("a fader's position is read as the level it stands for, and back", () => {
  // The four straight lines of the board's fader, at their ends.
  assertEquals([1, 0.75, 0.5, 0.25, 0.0625, 0].map(dbAt), [10, 0, -10, -30, -60, -90]);
  assertEquals([10, 0, -10, -30, -60, -90].map(positionAt), [1, 0.75, 0.5, 0.25, 0.0625, 0]);
  for (const db of [9.5, 3, -4.5, -17, -42, -75]) {
    assert(Math.abs(dbAt(positionAt(db)) - db) < 0.01, `${db} dB comes back as itself`);
  }
  // Outside what a fader can be is held to its ends.
  assertEquals([positionAt(40), positionAt(-200), dbAt(2), dbAt(-1)], [1, 0, 10, -90]);
});

Deno.test("an answer is read as the value itself, and anything else is not a value", () => {
  const level = placeOf(LEVEL_9_1)!, name = placeOf(`${IN9}/name`)!, mute = placeOf(`${IN9}/mute`)!;
  const on = placeOf(`${IN9}/bus/1/on`)!, pan = placeOf(`${IN9}/bus/1/pan`)!;
  assertEquals(valueIn(level, [decimal(0.75)]), 0);
  assertEquals(valueIn(level, [decimal(0)]), -90);
  // The noise of a 32-bit decimal is dropped.
  assertEquals(valueIn(level, [decimal(Math.fround(0.6))]), -6);
  assertEquals(valueIn(level, [decimal(0.5725)]), -7.1);
  assertEquals(valueIn(name, [text("Lead Vox")]), "Lead Vox");
  // The board keeps "on", and the hub is told "mute": the opposite.
  assertEquals([valueIn(mute, [whole(1)]), valueIn(mute, [whole(0)])], [false, true]);
  assertEquals([valueIn(on, [whole(1)]), valueIn(on, [whole(0)])], [true, false]);
  assertEquals([0, 0.5, 1, 0.75].map((f) => valueIn(pan, [decimal(f)])), [-100, 0, 100, 50]);
  assertEquals(valueIn(level, []), undefined);
  assertEquals(valueIn(level, [text("loud")]), undefined);
  assertEquals(valueIn(level, [decimal(1.5)]), undefined, "outside what a position can be");
  assertEquals(valueIn(level, [decimal(0.5), decimal(0.5)]), undefined);
  assertEquals(valueIn(mute, [whole(2)]), undefined);
  assertEquals(valueIn(name, [decimal(1)]), undefined);
  assertEquals(valueIn(name, [text("x".repeat(65))]), undefined);
});

Deno.test("what is sent to set a value, and what the board should then say", () => {
  const level = placeOf(LEVEL_9_1)!, fader = placeOf(`${IN9}/fader`)!, mute = placeOf(`${IN9}/mute`)!;
  const on = placeOf(`${IN9}/bus/1/on`)!, pan = placeOf(`${IN9}/bus/2/pan`)!;
  assertEquals(toSet(level, 0), [decimal(0.75)]);
  assertEquals(toSet(mute, true), [whole(0)]);
  assertEquals(toSet(mute, false), [whole(1)]);
  assertEquals(toSet(on, true), [whole(1)]);
  assertEquals(toSet(pan, -100), [decimal(0)]);
  // A send has 161 positions and a fader 1024, so the same level lands on a different step of each.
  assertEquals(expected(level, -7), -7);
  assertEquals(expected(level, -7.1), -7);
  assertEquals(expected(fader, -7.1), -7.1);
  // The step a fader has for 0 dB is a hair under it. The board shows that as 0.0, and so does this.
  assertEquals([expected(fader, 0), dbAt(767 / 1023)], [0, 0]);
  // A pan moves in steps of 2.
  assertEquals([expected(pan, 30.6), expected(pan, 0), expected(mute, true)], [30, 0, true]);
});

Deno.test("only this family of board is taken for one", () => {
  const says = (model: string) => [text("192.0.2.10"), text("Stage"), text(model), text("4.06")];
  assertEquals(identityIn(says("X32")), { name: "Stage", model: "X32", firmware: "4.06" });
  assertEquals(identityIn(says("M32R"))?.model, "M32R");
  assertEquals(identityIn(says("X32RACK"))?.model, "X32RACK");
  assertEquals(identityIn(says("XR18")), undefined);
  assertEquals(identityIn([text("X32")]), undefined);
  assertEquals(identityIn([text("a"), text("b"), text("X32"), whole(4)]), undefined);
});

Deno.test("in Listen the whole board is read, and nothing that could change it is sent", async () => {
  const { board, x32, told, health, sent } = joined();
  board.move("/ch/09/config/name", "Lead Vox");
  board.move("/ch/09/mix/on", 0);
  board.move("/ch/09/mix/fader", 0.75);
  board.move("/ch/09/mix/01/level", 0.5);
  board.move("/ch/09/mix/01/on", 1);
  board.move("/ch/09/mix/03/pan", 0.25);
  board.move("/fxrtn/08/config/name", "Verb R");
  board.move("/bus/01/config/name", "Ears 1");
  board.move("/bus/01/mix/fader", 1);
  await x32.start(2000);
  assertEquals(health(), ["ok"]);
  const v = x32.values();
  assertEquals(
    [
      v[`${IN9}/name`],
      v[`${IN9}/mute`],
      v[`${IN9}/fader`],
      v[LEVEL_9_1],
      v[`${IN9}/bus/1/on`],
      v[`${IN9}/bus/3/pan`],
      v[`${IN9}/bus/4/pan`],
      v["console/input/48/name"],
      v["console/bus/1/name"],
      v["console/bus/1/fader"],
      v["console/input/1/fader"],
    ],
    ["Lead Vox", true, 0, -10, true, -50, -50, "Verb R", "Ears 1", 10, -90],
  );
  // Every value with a shared name, every group of the board's own, and a preamp's two for each channel.
  assertEquals(
    Object.keys(v).length,
    PLACES.length + LINES + EFFECT_VALUES + 32 * 2 + Object.keys(KNOWN).length + PAIRS.length * 2,
  );
  // Who is there, then one question for each address.
  for (const a of ADDRESSES) assertEquals(sent(a), 1, a);
  assertEquals(board.changes, [], "every message was an address with nothing after it");
  assertEquals(told.events[0], ["console.connected", { model: "X32", firmware: "4.06", name: "Pretend" }]);
  // Asked to set something, it refuses and sends nothing.
  const out = await x32.set({ [LEVEL_9_1]: 0, [`${IN9}/mute`]: false });
  assertEquals(Object.values(out.errors).map((e) => e.code), ["read_only", "read_only"]);
  assertEquals(out.values, {});
  assertEquals(board.changes, []);
  assertEquals(board.at("/ch/09/mix/01/level"), 0.5);
  x32.close();
});

Deno.test("in Act a value is set, and what is reported is what the board then holds", async () => {
  const { board, x32 } = joined({}, "act");
  await x32.start(2000);
  const out = await x32.set({
    [LEVEL_9_1]: -7.1,
    [`${IN9}/fader`]: 0,
    [`${IN9}/mute`]: true,
    [`${IN9}/bus/1/on`]: true,
    "console/bus/2/mute": true,
  });
  assertEquals(out.errors, {});
  // A send has fewer steps than was asked for: the board holds -7, and that is what is reported.
  assertEquals(out.values, {
    [LEVEL_9_1]: -7,
    [`${IN9}/fader`]: 0,
    [`${IN9}/mute`]: true,
    [`${IN9}/bus/1/on`]: true,
    "console/bus/2/mute": true,
  });
  assertEquals(board.at("/ch/09/mix/on"), 0, "muted is the board's on switched off");
  assertEquals(board.at("/bus/02/mix/on"), 0);
  assertEquals(board.at("/ch/09/mix/01/on"), 1);
  assertEquals(x32.values()[LEVEL_9_1], -7);
  // One message with a value for each thing set, and nothing else.
  assertEquals(board.changes.map((m) => m.address).sort(), [
    "/bus/02/mix/on",
    "/ch/09/mix/01/level",
    "/ch/09/mix/01/on",
    "/ch/09/mix/fader",
    "/ch/09/mix/on",
  ]);
  x32.close();
});

Deno.test("what cannot be set is refused before anything is sent", async () => {
  const { board, x32 } = joined({}, "act");
  await x32.start(2000);
  const out = await x32.set({
    [LEVEL_9_1]: 11,
    [`${IN9}/fader`]: "loud",
    [`${IN9}/mute`]: 1,
    [`${IN9}/name`]: 9,
    [`${IN9}/source`]: "In 01",
    [`${IN9}/bus/1/pan`]: -101,
    "console/input/49/fader": 0,
    "console/input/9/own/eq/1g": "3",
  });
  assertEquals(out.values, {});
  assertEquals(
    Object.fromEntries(Object.entries(out.errors).map(([k, e]) => [k, e.code])),
    {
      [LEVEL_9_1]: "out_of_range",
      [`${IN9}/fader`]: "invalid",
      [`${IN9}/mute`]: "invalid",
      [`${IN9}/name`]: "invalid",
      [`${IN9}/source`]: "read_only",
      [`${IN9}/bus/1/pan`]: "out_of_range",
      "console/input/49/fader": "unknown_key",
      "console/input/9/own/eq/1g": "unknown_key",
    },
  );
  assertEquals(board.changes, []);
  x32.close();
});

Deno.test("setting the pan of either bus of a pair moves both", async () => {
  const { board, x32, told } = joined({}, "act");
  await x32.start(2000);
  told.changed.length = 0;
  const out = await x32.set({ [`${IN9}/bus/4/pan`]: 32.8 });
  // The board moves a pan in steps of 2.
  assertEquals(out, { values: { [`${IN9}/bus/4/pan`]: 32 }, errors: {} });
  assertEquals(board.at("/ch/09/mix/03/pan"), 0.66);
  await until("both buses of the pair are passed on", () => told.changed.length > 0);
  assertEquals(told.changed, [{ [`${IN9}/bus/3/pan`]: 32, [`${IN9}/bus/4/pan`]: 32 }]);
  x32.close();
});

Deno.test("a change made at the board is passed on, while the board is asked to keep telling", async () => {
  const { board, x32, told, sent } = joined();
  await x32.start(2000);
  assert(sent(HEAR) >= 1, "it asked to be told of changes");
  told.changed.length = 0;
  board.move("/ch/09/mix/01/level", 0.75);
  board.move("/ch/09/mix/on", 0);
  await until("the changes are passed on", () => told.changed.length > 0);
  assertEquals(told.changed, [{ [LEVEL_9_1]: 0, [`${IN9}/mute`]: true }]);
  // Asking again on every beat keeps it going. It is a question: it carries no value.
  const before = sent(HEAR);
  await until("it asks again", () => sent(HEAR) > before);
  assertEquals(board.changes, []);
  x32.close();
});

Deno.test("with hearing changes switched off, the board is not asked to tell, and is read again instead", async () => {
  const { board, x32, sent } = joined({ readEvery: 2 });
  x32.subscribe = false;
  await x32.start(2000);
  board.move("/ch/09/mix/01/level", 0.75);
  await until("the change is found on a later reading", () => x32.values()[LEVEL_9_1] === 0);
  assertEquals(sent(HEAR), 0);
  x32.close();
});

Deno.test("the board stops telling a program that stops asking", () => {
  const board = new PretendX32();
  let time = 0;
  board.now = () => time;
  const got: Uint8Array[] = [];
  board.handle(encode(HEAR), (p) => got.push(p), "probe");
  board.move("/ch/01/mix/on", 0);
  assertEquals(got.length, 1);
  time = HEARING_MS;
  board.move("/ch/01/mix/on", 1);
  assertEquals(got.length, 1);
});

Deno.test("a lost datagram is asked for once more", async () => {
  const { board, x32, health } = joined();
  // Who is there is answered. Then the next three questions are lost on the way.
  const lost = new Set<string>();
  board.ignores = (address) => {
    if (address === WHO || lost.has(address) || lost.size >= 3) return false;
    lost.add(address);
    return true;
  };
  await x32.start(2000);
  assertEquals(health(), ["ok"]);
  assertEquals(lost.size, 3);
  x32.close();
});

Deno.test("answers that never come are counted, named in the log, and not asked for on every reading", async () => {
  const { board, x32, told, health } = joined();
  board.ignores = (address) => address.startsWith("/fxrtn/08/mix/1");
  await x32.start(4000);
  const missing = ADDRESSES.filter((a) => a.startsWith("/fxrtn/08/mix/1")).length;
  assertEquals(health(), [
    "degraded",
    `${missing} answers from the board are missing or not understood. The log names them.`,
  ]);
  const unread = told.events.find(([name]) => name === "console.unread")!;
  assertEquals(unread[1]!.silent, missing);
  // Everything else was read.
  assertEquals(x32.values()["console/input/48/name"], "");
  x32.close();
});

Deno.test("a board that is not there is reported, and found again when it comes back", async () => {
  const { board, x32, told, health } = joined();
  board.off = true;
  await x32.start(500);
  assertEquals(health()![0], "down");
  board.off = false;
  await until("it is found", () => health()![0] === "ok");
  board.off = true;
  await until("it is lost again", () => health()![0] === "down");
  assertEquals(told.events.map(([name]) => name), ["console.connected", "console.disconnected"]);
  // What was last read is kept.
  assertEquals(
    Object.keys(x32.values()).length,
    PLACES.length + LINES + EFFECT_VALUES + 32 * 2 + Object.keys(KNOWN).length + PAIRS.length * 2,
  );
  x32.close();
});

Deno.test("something else that answers at that address is not taken for the board", async () => {
  const { board, x32, health, sent } = joined();
  board.model = "XR18";
  await x32.start(500);
  assertEquals(health()![0], "down");
  assertEquals(sent("/ch/01/mix/fader"), 0, "nothing was asked of it but who it is");
  assertEquals(sent(HEAR), 0);
  x32.close();
});

// --- The board's own settings, a group at a time ---

const EQ1 = `${IN9}/own/eq/1`, GATE = `${IN9}/own/gate/settings`;

Deno.test("each strip's groups of settings are named as the board nests them", () => {
  // 14 for a channel, 7 for an aux input, 6 for an effect return, 11 for a bus, 10 for a main or a matrix.
  // Then each effect slot's: which effect, its settings, and for the first four what feeds them.
  assertEquals(GROUPS.length, 32 * 13 + 8 * 6 + 8 * 5 + 16 * 10 + (2 + 6) * 10 + 8 + 8 + 4);
  // A section has no "own" in its name: everything it has besides its name, mute and fader is the board's.
  assertEquals(
    [
      "console/section/main/st/eq/1",
      "console/section/main/m/dyn/settings",
      "console/section/mtx/4/dyn/filter",
      "console/section/mtx/1/insert/settings",
      "console/section/dca/1/eq/1",
      "console/section/main/st/own/eq/1",
    ].map((k) => groupOf(k)?.node),
    ["main/st/eq/1", "main/m/dyn", "mtx/04/dyn/filter", "mtx/01/insert", undefined, undefined],
  );
  assertEquals(groupAround("/main/st/eq/6/g")?.key, "console/section/main/st/eq/6");
  assertEquals([groupAround("/main/st/mix/fader"), groupAround("/dca/1/fader")], [undefined, undefined]);
  assertEquals(
    [EQ1, GATE, `${IN9}/own/gate/filter`, `${IN9}/own/eq/settings`, "console/bus/3/own/eq/6"].map((k) =>
      groupOf(k)?.node
    ),
    ["ch/09/eq/1", "ch/09/gate", "ch/09/gate/filter", "ch/09/eq", "bus/03/eq/6"],
  );
  assertEquals(groupAt("auxin/01/preamp")?.key, "console/input/33/own/preamp/settings");
  // Which DCAs and mute groups a strip is in has shared names now, so that line is not also passed on.
  assertEquals(groupAt("fxrtn/08/grp"), undefined);
  assertEquals(groupAt("fxrtn/08/eq/4")?.key, "console/input/48/own/eq/4");
  // The groups that hold a value with a shared name are not offered a second time as the board's own.
  assertEquals(
    [
      "ch/09/mix",
      "ch/09/mix/01",
      "ch/09/config",
      "bus/03/mix",
      "auxin/01/gate",
      "fxrtn/01/preamp",
      "ch/33/eq",
    ]
      .map(groupAt),
    Array(7).fill(undefined),
  );
  assertEquals(new Set(GROUPS.map((g) => g.key)).size, GROUPS.length);
  // One setting's own address is part of its group.
  assertEquals(groupAround("/ch/09/eq/1/g")?.key, EQ1);
  assertEquals(groupAround("/ch/09/gate/filter/f")?.key, `${IN9}/own/gate/filter`);
  assertEquals(groupAround("/ch/09/gate/thr")?.key, GATE);
  assertEquals([groupAround("/ch/09/mix/fader"), groupAround("/"), groupAround("/xinfo")], [
    undefined,
    undefined,
    undefined,
  ]);
});

Deno.test("a group handed over is its name and its line, and anything else is not one", () => {
  assertEquals(handedIn([text("/ch/09/eq/1 PEQ 124.7 +0.00 2.0\n")]), {
    group: groupAt("ch/09/eq/1")!,
    line: "PEQ 124.7 +0.00 2.0",
  });
  assertEquals(handedIn([text("/ch/09/eq OFF\n")])!.line, "OFF");
  assertEquals(handedIn([text("/ch/09/eq\n")])!.line, "");
  assertEquals(handedIn([text('/ch/09/config "Lead" 1 YE 9\n')]), undefined, "not a group it offers");
  assertEquals(handedIn([text("ch/09/eq OFF\n")]), undefined, "no slash in front");
  assertEquals(handedIn([text("/ch/09/eq OFF\nmore")]), undefined, "a second line");
  assertEquals(handedIn([text("/ch/09/eq " + "x".repeat(201))]), undefined);
  assertEquals(handedIn([whole(1)]), undefined);
  assertEquals(handedIn([]), undefined);
  // Only the board's own way of writing a line is sent back to it.
  assert(writable("PEQ 124.7 +0.00 2.0") && writable("%00000000 %000000") && writable("OFF"));
  for (const no of ["", " OFF", "OFF ", "a\nch/01/eq ON", 'x "y"', "a,b", "a=b", "é", "x".repeat(161)]) {
    assert(!writable(no), JSON.stringify(no));
  }
});

Deno.test("in Listen each group is read as the board writes it, with questions only", async () => {
  const { board, x32, health } = joined();
  board.moveGroup("ch/09/eq/1", "PEQ 250.0 -3.50 2.0");
  await x32.start(3000);
  assertEquals(health(), ["ok"]);
  const v = x32.values();
  assertEquals([v[EQ1], v[GATE], v["console/bus/3/own/dyn/filter"], v["console/input/48/own/eq/settings"]], [
    "PEQ 250.0 -3.50 2.0",
    "OFF GATE -80.0 60.0 0 0.02 100 0",
    "OFF 3.0 990.9",
    "OFF",
  ]);
  // The only messages with anything after their address are for a group to be handed over and for meters.
  const withMore = board.heard.filter((m) => m.args.length > 0);
  assertEquals([...new Set(withMore.map((m) => m.address))].sort(), ["/meters", "/node"]);
  assertEquals(withMore.filter((m) => m.address === "/node").length, GROUPS.length);
  assertEquals(board.changes, []);
  // Asked to set one, it refuses and sends nothing.
  const out = await x32.set({ [EQ1]: "PEQ 250.0 +0.00 2.0" });
  assertEquals(out, {
    values: {},
    errors: { [EQ1]: { code: "read_only", message: "This device is in Listen. Nothing was sent." } },
  });
  assertEquals(board.groups.get("ch/09/eq/1"), "PEQ 250.0 -3.50 2.0");
  x32.close();
});

Deno.test("in Listen nothing but the two requests it knows may carry anything", async () => {
  const { board, x32 } = joined();
  await x32.start(3000);
  const before = board.heard.length;
  const refused = (address: string, args: Parameters<typeof x32.ask>[1]) => {
    let threw = false;
    try {
      void x32.ask(address, args);
    } catch {
      threw = true;
    }
    assert(threw, `${address} ${JSON.stringify(args)} was sent in Listen`);
  };
  // A group taken back, a group it does not offer, another set of meters, more than one thing, a value.
  refused("/", [text("ch/09/eq/1 PEQ 250.0 +0.00 2.0")]);
  refused("/node", [text("ch/09/config")]);
  refused("/node", [text("ch/09/eq/1 PEQ 250.0 +0.00 2.0")]);
  refused("/node", [text("ch/09/eq/1"), whole(1)]);
  refused("/meters", [text("/meters/1")]);
  refused("/meters", [text("/meters/3")]);
  refused("/meters", [text("/meters/0"), whole(1)]);
  refused("/meters", [text("/meters/2"), whole(1)]);
  refused("/ch/09/mix/fader", [decimal(0.5)]);
  refused("/load", [text("scene"), whole(1)]);
  await new Promise((r) => setTimeout(r, 10));
  assertEquals(board.heard.slice(before).filter((m) => m.args.length > 0 && m.address !== "/meters"), []);
  // What was refused is not left waiting for an answer: the next question is asked as usual.
  assert(await x32.ask("/ch/09/mix/fader"));
  x32.close();
});

Deno.test("in Act a group goes back as one line, and what the board then holds is reported", async () => {
  const { board, x32 } = joined({}, "act");
  await x32.start(3000);
  // The board writes a number its own way.
  board.writes = (_, line) => line.replace("+3 ", "+3.00 ");
  const out = await x32.set({ [EQ1]: "PEQ 250.0 +3 2.0", [GATE]: "ON GATE -40.0 60.0 0 0.02 100 0" });
  assertEquals(out, {
    values: { [EQ1]: "PEQ 250.0 +3.00 2.0", [GATE]: "ON GATE -40.0 60.0 0 0.02 100 0" },
    errors: {},
  });
  assertEquals(board.changes.map((m) => [m.address, m.args[0].value]), [
    ["/", "ch/09/eq/1 PEQ 250.0 +3 2.0"],
    ["/", "ch/09/gate ON GATE -40.0 60.0 0 0.02 100 0"],
  ]);
  assertEquals(x32.values()[EQ1], "PEQ 250.0 +3.00 2.0");
  // What is not a line the board would write, or not a group it handed over, is refused and not sent.
  const no = await x32.set({
    [EQ1]: "PEQ 250.0\nch/01/mix ON",
    [GATE]: 4,
    "console/input/9/own/mix/settings": "ON",
    "console/input/41/own/gate/settings": "OFF",
    "console/input/9/own/eq/5": band(),
  });
  assertEquals(Object.fromEntries(Object.entries(no.errors).map(([k, e]) => [k, e.code])), {
    [EQ1]: "invalid",
    [GATE]: "invalid",
    "console/input/9/own/mix/settings": "unknown_key",
    "console/input/41/own/gate/settings": "unknown_key",
    "console/input/9/own/eq/5": "unknown_key",
  });
  assertEquals(board.changes.length, 2);
  x32.close();
});
const band = () => "PEQ 124.7 +0.00 2.0";

Deno.test("a group changed at the board is read again and passed on as the board writes it", async () => {
  const { board, x32, told, sent } = joined();
  await x32.start(3000);
  told.changed.length = 0;
  const before = sent("/node");
  board.moveGroup("ch/09/eq/1", "PEQ 250.0 -6.00 2.0");
  board.moveGroup("ch/09/eq/1", "PEQ 250.0 -7.25 2.0");
  await until("the group is passed on", () => told.changed.length > 0);
  assertEquals(told.changed, [{ [EQ1]: "PEQ 250.0 -7.25 2.0" }]);
  assertEquals(sent("/node") - before, 1, "two changes close together are one reading");
  assertEquals(told.replaced, 0);
  x32.close();
});

// --- Preamps ---

Deno.test("a preamp's gain is read and sent in half dB steps", () => {
  assertEquals(gainOut(-12), { args: [decimal(0)], expected: -12 });
  assertEquals(gainOut(60).expected, 60);
  assertEquals(gainOut(24).expected, 24);
  assertEquals(gainOut(24.2).expected, 24);
  assertEquals(gainOut(24.3).expected, 24.5);
});

Deno.test("each input has the preamp that feeds it, and one fed by something else has none", async () => {
  const { board, x32, health } = joined();
  board.move("/headamp/008/gain", 0.5);
  board.move("/headamp/008/phantom", 1);
  await x32.start(3000);
  assertEquals(health(), ["ok"]);
  const v = x32.values();
  assertEquals([v[`${IN9}/preamp/gain`], v[`${IN9}/preamp/phantom`], v["console/input/1/preamp/gain"]], [
    24,
    true,
    -12,
  ]);
  // An aux input and an effect return have no preamp, and that is not something missing.
  for (const none of [33, 40, 41, 48]) assert(!(`console/input/${none}/preamp/gain` in v));
  // Only the preamps that feed something are asked about: 32 of the board's 128.
  assertEquals(board.heard.filter((m) => m.address.startsWith("/headamp/")).length, 32 * 2);
  assertEquals(board.changes, []);
  const out = await x32.set({ [`${IN9}/preamp/gain`]: 30 });
  assertEquals(out.errors[`${IN9}/preamp/gain`].code, "read_only");
  x32.close();
});

Deno.test("in Act a preamp is set by name, and every input it feeds hears of it", async () => {
  const { board, x32, told } = joined({}, "act");
  // Inputs 9 and 10 are fed by the same socket.
  board.patch(10, 8);
  await x32.start(3000);
  told.changed.length = 0;
  const out = await x32.set({ [`${IN9}/preamp/gain`]: 30.2, [`${IN9}/preamp/phantom`]: true });
  assertEquals(out, { values: { [`${IN9}/preamp/gain`]: 30, [`${IN9}/preamp/phantom`]: true }, errors: {} });
  assertEquals(board.changes.map((m) => m.address).sort(), ["/headamp/008/gain", "/headamp/008/phantom"]);
  await until("the changes are passed on", () => told.changed.length > 0);
  assertEquals(Object.assign({}, ...told.changed), {
    [`${IN9}/preamp/gain`]: 30,
    [`${IN9}/preamp/phantom`]: true,
    "console/input/10/preamp/gain": 30,
    "console/input/10/preamp/phantom": true,
  });
  // Outside its range, of the wrong kind, and for an input with no preamp: refused, nothing sent.
  const no = await x32.set({
    [`${IN9}/preamp/gain`]: 61,
    [`${IN9}/preamp/phantom`]: 1,
    "console/input/33/preamp/gain": 10,
    "console/input/49/preamp/gain": 10,
  });
  assertEquals(Object.values(no.errors).map((e) => e.code), [
    "out_of_range",
    "invalid",
    "unknown_key",
    "unknown_key",
  ]);
  assertEquals(board.changes.length, 2);
  x32.close();
});

Deno.test("an input patched to something with no preamp stops having one", async () => {
  const { board, x32, told, sent } = joined();
  await x32.start(3000);
  assert(`${IN9}/preamp/gain` in x32.values());
  const asked = sent("/-ha/08/index");
  board.patch(9, -1);
  await until("the hub is told every value again, without it", () => told.replaced > 0);
  assert(!(`${IN9}/preamp/gain` in x32.values()) && !(`${IN9}/preamp/phantom` in x32.values()));
  // The board said what feeds it now. That is taken as said, and not asked for again and again.
  await new Promise((r) => setTimeout(r, 20));
  assertEquals(sent("/-ha/08/index"), asked);
  // Patched back to another socket, it has that one's.
  board.move("/headamp/020/gain", 1);
  board.patch(9, 20);
  await until("it has the new preamp's gain", () => x32.values()[`${IN9}/preamp/gain`] === 60);
  x32.close();
});

// --- Meters ---

/** The block of bytes the board sends its meters in: how many, then each, least significant byte first. */
function meterBlock(levels: number[], count = levels.length): Uint8Array {
  const bytes = new Uint8Array(4 + levels.length * 4);
  const view = new DataView(bytes.buffer);
  view.setInt32(0, count, true);
  levels.forEach((level, i) => view.setFloat32(4 + i * 4, level, true));
  return bytes;
}

Deno.test("a meter is read as dB below full scale, in the order the board sends them", () => {
  const levels = Array(70).fill(0);
  [levels[0], levels[1], levels[8], levels[47], levels[48], levels[63], levels[64]] = [
    1,
    0.5,
    8,
    0.1,
    0.001,
    20,
    1,
  ];
  const read = metersIn([block(meterBlock(levels))])!;
  assertEquals(Object.keys(read).length, 48 + 16 + 6);
  // The last six are the matrices, which are sections of the board.
  assertEquals([read["console/section/mtx/1/meter"], read["console/section/mtx/6/meter"]], [0, -90]);
  assertEquals(
    [
      read["console/input/1/meter"],
      read["console/input/2/meter"],
      read[`${IN9}/meter`],
      read["console/input/48/meter"],
      read["console/bus/1/meter"],
      read["console/bus/16/meter"],
      read["console/input/3/meter"],
    ],
    // Full scale, half of it, the top of the board's headroom, a tenth, a thousandth, more than there can
    // be, and nothing at all.
    [0, -6, 18, -20, -60, 18, -90],
  );
  assertEquals([METER.min, METER.max], [-90, 18]);
  // Anything that is not such a block is not read.
  assertEquals(metersIn([block(meterBlock(levels.slice(0, 69)))]), undefined, "fewer than it has meters");
  assertEquals(metersIn([block(meterBlock(levels.slice(0, 64), 70))]), undefined, "says more than it holds");
  assertEquals(metersIn([block(meterBlock([...levels.slice(0, 5), NaN, ...levels.slice(6)]))]), undefined);
  assertEquals(metersIn([block(new Uint8Array(2))]), undefined);
  assertEquals(metersIn([decimal(1)]), undefined);
  assertEquals(metersIn([]), undefined);

  // The mains are in another set: after 16 buses and 6 matrices, the left and the right of the stereo main
  // and then the mono one. The stereo main is one meter, and reads the louder of its sides.
  const mains = Array(49).fill(0);
  [mains[21], mains[22], mains[23], mains[24], mains[25]] = [8, 0.5, 1, 0.1, 8];
  assertEquals(mainMetersIn([block(meterBlock(mains))]), {
    "console/section/main/st/meter": 0,
    "console/section/main/m/meter": -20,
  });
  [mains[22], mains[23]] = [0.5, 0];
  assertEquals(mainMetersIn([block(meterBlock(mains))])!["console/section/main/st/meter"], -6);
  assertEquals(mainMetersIn([block(meterBlock(mains.slice(0, 24)))]), undefined, "too few to hold the mains");
  assertEquals(
    mainMetersIn([block(meterBlock([...mains.slice(0, 22), NaN, ...mains.slice(23)]))]),
    undefined,
  );
  assertEquals(mainMetersIn([text("/meters/2")]), undefined);
});

Deno.test("the meters are asked for with a question, passed on as they come, and kept nowhere", async () => {
  const { board, x32, told, sent } = joined();
  await x32.start(3000);
  // One question for each of the two sets it reads, in Listen.
  assertEquals(
    [...new Set(board.heard.filter((m) => m.address === "/meters").map((m) => m.args[0].value))].sort(),
    ["/meters/0", "/meters/2"],
  );
  board.levels[8] = 0.5;
  board.levels[48] = 1;
  board.levels[66] = 0.1;
  [board.mains[22], board.mains[23], board.mains[24]] = [0.25, 0.5, 1];
  // The two sets arrive apart. They are passed on together, so the hub hears of every meter at once and
  // no more often than the board sends one set.
  board.meter();
  board.meter();
  await until("the meters are passed on", () => told.meters.length >= 2);
  assertEquals(told.meters.length, 2, "one message for each time the board sent its meters");
  const read = told.meters[1];
  assertEquals(
    [
      read[`${IN9}/meter`],
      read["console/bus/1/meter"],
      read["console/section/mtx/3/meter"],
      read["console/section/main/st/meter"],
      read["console/section/main/m/meter"],
    ],
    [-6, 0, -20, -6, 0],
  );
  // 48 inputs, 16 buses, 6 matrices and the 2 mains.
  assertEquals(Object.keys(read).length, 72);
  // A reading of the mains from a while ago is not what they read now. It is left out, not sent again.
  await new Promise((r) => setTimeout(r, 600));
  x32.receive(encode("/meters/0", [block(meterBlock(Array(70).fill(0.5)))]));
  assertEquals(Object.keys(told.meters.at(-1)!).length, 70);
  assert(!Object.keys(x32.values()).some((k) => k.endsWith("/meter")), "a meter is not among the values");
  // Asking again on every beat keeps them coming.
  const before = sent("/meters");
  await until("it asks again", () => sent("/meters") > before);
  assertEquals(board.changes, []);
  x32.close();
});

Deno.test("with the meters switched off they are not asked for, and any that come are not passed on", async () => {
  const { board, x32, told, sent } = joined();
  x32.metering = false;
  await x32.start(3000);
  x32.receive(encode("/meters/0", [block(meterBlock(Array(70).fill(0.5)))]));
  x32.receive(encode("/meters/2", [block(meterBlock(Array(49).fill(0.5)))]));
  board.meter();
  await new Promise((r) => setTimeout(r, 60));
  assertEquals([sent("/meters"), told.meters.length], [0, 0]);
  x32.close();
});

const AUX1 = "console/input/33", AUX2 = "console/input/34";

Deno.test("strips the board has tied as a pair are set as one: one is sent, and the other is only looked at", async () => {
  // Whether or not the board tells the one who set a value that the other strip moved with it.
  for (const tells of [false, true]) {
    const { board, x32, told } = joined({}, "act");
    board.tellsOfTheOther = tells;
    board.move("/config/auxlink/1-2", 1);
    await x32.start(2000);
    board.heard.length = 0;
    // Both faders, a hair apart, as two fades started together ask for them. And both mutes.
    const out = await x32.set({
      [`${AUX1}/fader`]: -20,
      [`${AUX2}/fader`]: -20.02,
      [`${AUX1}/mute`]: true,
      [`${AUX2}/mute`]: true,
      [`${AUX1}/bus/3/level`]: -10,
      [`${AUX2}/bus/3/level`]: -10,
    });
    assertEquals(out.errors, {});
    const fader = out.values[`${AUX1}/fader`] as number;
    assert(Math.abs(fader + 20) < 0.1, String(fader));
    // Both are answered for, each with what the board holds, which is the same thing.
    assertEquals(out.values, {
      [`${AUX1}/fader`]: fader,
      [`${AUX2}/fader`]: fader,
      [`${AUX1}/mute`]: true,
      [`${AUX2}/mute`]: true,
      [`${AUX1}/bus/3/level`]: -10,
      [`${AUX2}/bus/3/level`]: -10,
    });
    // One message for each thing the pair shares, to one strip of it. Nothing is sent to the other.
    assertEquals(
      board.changes.map((m) => m.address).sort(),
      ["/auxin/01/mix/03/level", "/auxin/01/mix/fader", "/auxin/01/mix/on"],
      `tells ${tells}`,
    );
    assertEquals([board.at("/auxin/02/mix/on"), x32.values()[`${AUX2}/fader`]], [0, fader]);

    // One of the pair set by itself: the hub hears of the other too, told by the board or not.
    told.changed.length = 0;
    assertEquals((await x32.set({ [`${AUX2}/fader`]: -40 })).errors, {});
    await until("the other half is passed on", () => told.changed.some((c) => `${AUX1}/fader` in c));
    const both = x32.values();
    assert(
      Math.abs((both[`${AUX1}/fader`] as number) + 40) < 0.2 &&
        both[`${AUX1}/fader`] === both[`${AUX2}/fader`],
    );
    x32.close();
  }
});

Deno.test("what a tied pair does not share is still set on each, and strips that are not tied are left alone", async () => {
  const { board, x32 } = joined({}, "act");
  board.move("/config/auxlink/1-2", 1);
  await x32.start(2000);
  board.heard.length = 0;
  const out = await x32.set({
    // Where each sits between left and right is its own, tied or not: the board does not move it, so it is sent.
    [`${AUX1}/bus/1/pan`]: -100,
    [`${AUX2}/bus/1/pan`]: 100,
    // Different levels asked of a tied pair cannot both hold. Each is sent in turn and the board has the last.
    [`${AUX1}/fader`]: -10,
    [`${AUX2}/fader`]: -30,
    // 35 and 36 are neighbours and not tied.
    "console/input/35/fader": -5,
    "console/input/36/fader": -5,
  });
  assertEquals(out.errors, {});
  assertEquals(board.changes.map((m) => m.address).sort(), [
    "/auxin/01/mix/01/pan",
    "/auxin/01/mix/fader",
    "/auxin/02/mix/01/pan",
    "/auxin/02/mix/fader",
    "/auxin/03/mix/fader",
    "/auxin/04/mix/fader",
  ]);
  assertEquals([out.values[`${AUX1}/bus/1/pan`], out.values[`${AUX2}/bus/1/pan`]], [-100, 100]);
  assert(Math.abs((out.values[`${AUX2}/fader`] as number) + 30) < 0.2, String(out.values[`${AUX2}/fader`]));

  // Untied at the board, the two are two again: the driver hears of it and sends both.
  board.move("/config/auxlink/1-2", 0);
  await new Promise((r) => setTimeout(r, 20));
  board.heard.length = 0;
  await x32.set({ [`${AUX1}/fader`]: -15, [`${AUX2}/fader`]: -15 });
  assertEquals(board.changes.map((m) => m.address).sort(), ["/auxin/01/mix/fader", "/auxin/02/mix/fader"]);
  x32.close();
});

Deno.test("in Listen a tied pair is refused like any value, and nothing is sent", async () => {
  const { board, x32 } = joined();
  board.move("/config/buslink/3-4", 1);
  await x32.start(2000);
  const out = await x32.set({
    "console/bus/3/fader": -6,
    "console/bus/4/fader": -6,
    "console/bus/4/mute": "yes",
  });
  assertEquals(
    [
      out.errors["console/bus/3/fader"].code,
      out.errors["console/bus/4/fader"].code,
      out.errors["console/bus/4/mute"].code,
    ],
    ["read_only", "read_only", "invalid"],
  );
  assertEquals(board.changes, []);
  x32.close();
});

const SEC = "console/section";

Deno.test("in Listen the mains, the matrices and the DCAs are read as sections, by the board's own names for them", async () => {
  const { board, x32, health } = joined();
  board.move("/main/st/mix/fader", 0.75);
  board.move("/main/m/mix/on", 0);
  board.move("/mtx/03/config/name", "Lobby");
  board.move("/mtx/03/mix/fader", 0.5);
  board.move("/dca/2/config/name", "Band");
  board.move("/dca/2/on", 0);
  board.move("/dca/2/fader", 1);
  board.moveGroup("main/st/eq/2", "PEQ 250.0 -3.50 2.0");
  await x32.start(3000);
  assertEquals(health(), ["ok"]);
  const v = x32.values();
  assertEquals(
    [
      v[`${SEC}/main/st/fader`],
      v[`${SEC}/main/st/mute`],
      v[`${SEC}/main/m/mute`],
      v[`${SEC}/mtx/3/name`],
      v[`${SEC}/mtx/3/fader`],
      v[`${SEC}/dca/2/name`],
      v[`${SEC}/dca/2/mute`],
      v[`${SEC}/dca/2/fader`],
      v[`${SEC}/dca/1/fader`],
      v[`${SEC}/main/st/eq/2`],
      v[`${SEC}/mtx/6/dyn/settings`],
    ],
    [0, false, true, "Lobby", -10, "Band", true, 10, -90, "PEQ 250.0 -3.50 2.0", DYN],
  );
  // A DCA has a name, a mute and a fader, the color and icon of its label, and says what kind of thing it is.
  assertEquals(Object.keys(v).filter((k) => k.startsWith(`${SEC}/dca/2/`)).length, 6);
  // Asked to set one, it refuses and sends nothing.
  const out = await x32.set({ [`${SEC}/main/st/fader`]: -20, [`${SEC}/dca/2/mute`]: false });
  assertEquals(Object.values(out.errors).map((e) => e.code), ["read_only", "read_only"]);
  assertEquals([board.changes, dbAt(Number(board.at("/main/st/mix/fader")))], [[], 0]);
  x32.close();
});
const DYN = "OFF COMP RMS LOG -20.0 3.0 1 0.00 10 0.00 151 POST 0 100 OFF";

Deno.test("in Act a main, a matrix and a DCA are set, and what the board then holds is reported", async () => {
  const { board, x32, told } = joined({}, "act");
  await x32.start(3000);
  const out = await x32.set({
    [`${SEC}/main/st/fader`]: -10,
    [`${SEC}/main/m/mute`]: true,
    [`${SEC}/mtx/3/fader`]: -20.02,
    [`${SEC}/dca/2/fader`]: 0,
    [`${SEC}/dca/2/mute`]: true,
    [`${SEC}/mtx/3/eq/1`]: "PEQ 250.0 -3.50 2.0",
  });
  assertEquals(out.errors, {});
  const mtx = out.values[`${SEC}/mtx/3/fader`] as number;
  assert(Math.abs(mtx + 20) < 0.1, String(mtx));
  assertEquals(out.values, {
    [`${SEC}/main/st/fader`]: -10,
    [`${SEC}/main/m/mute`]: true,
    [`${SEC}/mtx/3/fader`]: mtx,
    [`${SEC}/dca/2/fader`]: 0,
    [`${SEC}/dca/2/mute`]: true,
    [`${SEC}/mtx/3/eq/1`]: "PEQ 250.0 -3.50 2.0",
  });
  // A fader is kept at the nearest of the board's own steps, which is the level that was asked for.
  assertEquals(
    [
      dbAt(Number(board.at("/main/st/mix/fader"))),
      board.at("/main/m/mix/on"),
      dbAt(Number(board.at("/dca/2/fader"))),
      board.at("/dca/2/on"),
    ],
    [-10, 0, 0, 0],
  );
  assertEquals(board.groups.get("mtx/03/eq/1"), "PEQ 250.0 -3.50 2.0");
  // One message with a value for each thing set, and nothing else.
  assertEquals(board.changes.map((m) => m.address).sort(), [
    "/",
    "/dca/2/fader",
    "/dca/2/on",
    "/main/m/mix/on",
    "/main/st/mix/fader",
    "/mtx/03/mix/fader",
  ]);
  // What cannot be set is refused before anything is sent.
  board.heard.length = 0;
  const no = await x32.set({
    [`${SEC}/main/st/fader`]: 11,
    [`${SEC}/main/st/name`]: "Left\nRight",
    [`${SEC}/dca/2/mute`]: 1,
    [`${SEC}/dca/9/fader`]: 0,
    [`${SEC}/mtx/7/mute`]: true,
    [`${SEC}/main/lr/fader`]: 0,
    [`${SEC}/fx/1/fader`]: 0,
    [`${SEC}/dca/2/eq/1`]: band(),
    [`${SEC}/main/st/mix/settings`]: "ON",
  });
  assertEquals(no.values, {});
  assertEquals(Object.fromEntries(Object.entries(no.errors).map(([k, e]) => [k, e.code])), {
    [`${SEC}/main/st/fader`]: "out_of_range",
    [`${SEC}/main/st/name`]: "invalid",
    [`${SEC}/dca/2/mute`]: "invalid",
    [`${SEC}/dca/9/fader`]: "unknown_key",
    [`${SEC}/mtx/7/mute`]: "unknown_key",
    [`${SEC}/main/lr/fader`]: "unknown_key",
    [`${SEC}/fx/1/fader`]: "unknown_key",
    [`${SEC}/dca/2/eq/1`]: "unknown_key",
    [`${SEC}/main/st/mix/settings`]: "unknown_key",
  });
  assertEquals(board.changes, []);
  // A fader moved at the board, and a group changed there, are passed on like any other.
  told.changed.length = 0;
  board.move("/dca/8/fader", 0.5);
  board.move("/main/st/mix/on", 0);
  board.moveGroup("main/m/dyn", DYN.replace("OFF COMP", "ON COMP"));
  await until("they are passed on", () =>
    told.changed.some((c) => `${SEC}/main/m/dyn/settings` in c) &&
    told.changed.some((c) => `${SEC}/dca/8/fader` in c));
  const heard = Object.assign({}, ...told.changed);
  assertEquals(
    [heard[`${SEC}/dca/8/fader`], heard[`${SEC}/main/st/mute`], heard[`${SEC}/main/m/dyn/settings`]],
    [-10, true, DYN.replace("OFF COMP", "ON COMP")],
  );
  x32.close();
});

Deno.test("two matrices the board has tied are set as one, and a main and a DCA are never one of a pair", async () => {
  for (const tells of [false, true]) {
    const { board, x32, told } = joined({}, "act");
    board.tellsOfTheOther = tells;
    board.move("/config/mtxlink/1-2", 1);
    await x32.start(3000);
    board.heard.length = 0;
    const out = await x32.set({
      [`${SEC}/mtx/1/fader`]: -20,
      [`${SEC}/mtx/2/fader`]: -20.02,
      [`${SEC}/mtx/3/fader`]: -20,
      [`${SEC}/mtx/4/fader`]: -20,
      [`${SEC}/main/st/fader`]: -20,
      [`${SEC}/main/m/fader`]: -20,
      [`${SEC}/dca/1/fader`]: -20,
      [`${SEC}/dca/2/fader`]: -20,
    });
    assertEquals(out.errors, {});
    assertEquals(out.values[`${SEC}/mtx/1/fader`], out.values[`${SEC}/mtx/2/fader`]);
    // One message to one of the tied pair. Everything else is its own, and is sent.
    assertEquals(
      board.changes.map((m) => m.address).sort(),
      [
        "/dca/1/fader",
        "/dca/2/fader",
        "/main/m/mix/fader",
        "/main/st/mix/fader",
        "/mtx/01/mix/fader",
        "/mtx/03/mix/fader",
        "/mtx/04/mix/fader",
      ],
      `tells ${tells}`,
    );
    // One of the pair set by itself: the hub hears of the other too, told by the board or not.
    told.changed.length = 0;
    assertEquals((await x32.set({ [`${SEC}/mtx/2/mute`]: true })).errors, {});
    await until("the other half is passed on", () => told.changed.some((c) => `${SEC}/mtx/1/mute` in c));
    assertEquals([board.at("/mtx/01/mix/on"), x32.values()[`${SEC}/mtx/1/mute`]], [0, true]);
    x32.close();
  }
});

Deno.test("where the board says which strips are tied, and the same value on the other strip of a pair", () => {
  assertEquals(PAIRS.length, 16 + 4 + 4 + 8 + 3);
  // Two matrices can be tied too. A main and a DCA never are.
  assertEquals(pairAt("/config/mtxlink/5-6"), { address: "/config/mtxlink/5-6", of: "mtx", first: 5 });
  assertEquals(otherHalf("console/section/mtx/6/fader"), {
    key: "console/section/mtx/5/fader",
    pair: "mtx 5",
  });
  assertEquals(
    [
      otherHalf("console/section/main/st/fader"),
      otherHalf("console/section/dca/1/fader"),
      otherHalf("console/section/mtx/1/eq/1"),
    ],
    [undefined, undefined, undefined],
  );
  assertEquals(
    [pairAt("/config/chlink/31-32"), pairAt("/config/auxlink/1-2"), pairAt("/config/fxlink/7-8")],
    [
      { address: "/config/chlink/31-32", of: "input", first: 31 },
      { address: "/config/auxlink/1-2", of: "input", first: 33 },
      { address: "/config/fxlink/7-8", of: "input", first: 47 },
    ],
  );
  assertEquals(pairAt("/config/buslink/15-16"), { address: "/config/buslink/15-16", of: "bus", first: 15 });
  assertEquals(pairAt("/config/chlink/2-3"), undefined);
  assertEquals(otherHalf("console/input/34/fader"), { key: "console/input/33/fader", pair: "input 33" });
  assertEquals(otherHalf("console/input/33/bus/16/level"), {
    key: "console/input/34/bus/16/level",
    pair: "input 33",
  });
  assertEquals(otherHalf("console/bus/7/mute"), { key: "console/bus/8/mute", pair: "bus 7" });
  assertEquals([otherHalf("console/input/33/meter"), otherHalf("nothing/at/all")], [undefined, undefined]);
  // Within a step of what was wanted is what was wanted. Further off is not.
  const fader = placeOf("console/input/33/fader")!;
  assert(near(fader, expected(fader, -20), -20.02) && !near(fader, expected(fader, -20), -21));
  const mute = placeOf("console/input/33/mute")!;
  assert(near(mute, true, true) && !near(mute, false, true));
});
