// The driver against a pretend board, in memory. No network is used, so these run with no permissions.

import manifest from "./plugin.json" with { type: "json" };
import { HEAR, type Pace, WHO, X32 } from "./board.ts";
import { decimal, encode, text, whole } from "./osc.ts";
import { HEARING_MS, PretendX32 } from "./pretend_x32_test.ts";
import type { HealthStatus, Values } from "./sdk.ts";
import { assert, assertEquals, until } from "./testing_test.ts";
import {
  ADDRESSES,
  dbAt,
  expected,
  identityIn,
  LEVEL,
  pairOf,
  placeOf,
  PLACES,
  placesAt,
  positionAt,
  strip,
  toSet,
  valueIn,
} from "./x32.ts";

/** A driver and a pretend board, joined the way a network joins them: nothing arrives in the same breath. */
function joined(pace: Partial<Pace> = {}, mode: "listen" | "act" = "listen") {
  const board = new PretendX32();
  const told = {
    changed: [] as Values[],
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

const IN9 = "console/input/9";
const LEVEL_9_1 = `${IN9}/bus/1/level`;

Deno.test("the values with shared names are the ones its manifest promises", () => {
  const { inputs, buses, level, pan, mute, fader, sendOn, bus } = manifest.capabilities.console;
  assert(pan && mute && sendOn);
  assertEquals(bus, { name: true, mute: true, fader: LEVEL });
  assertEquals([level, fader], [LEVEL, LEVEL]);
  const promised: string[] = [];
  for (let b = 1; b <= buses; b++) {
    promised.push(`console/bus/${b}/name`, `console/bus/${b}/mute`, `console/bus/${b}/fader`);
  }
  for (let i = 1; i <= inputs; i++) {
    promised.push(`console/input/${i}/name`, `console/input/${i}/mute`, `console/input/${i}/fader`);
    for (let b = 1; b <= buses; b++) {
      for (const v of ["level", "pan", "on"]) promised.push(`console/input/${i}/bus/${b}/${v}`);
    }
  }
  assertEquals(PLACES.map((p) => p.key).sort(), promised.sort());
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
  // A name is read and never set. Everything else can be set.
  assertEquals(PLACES.filter((p) => !p.writable).map((p) => p.kind), Array(inputs + buses).fill("name"));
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
  // Nothing else shares an address.
  assertEquals(
    ADDRESSES.filter((a) => placesAt(a).length > 1).every((a) => a.endsWith("/pan")),
    true,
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
  assertEquals(Object.keys(v).length, PLACES.length);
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
    [`${IN9}/name`]: "Bass",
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
      [`${IN9}/name`]: "read_only",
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
  assertEquals(Object.keys(x32.values()).length, PLACES.length);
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
