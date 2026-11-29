// The driver against a pretend board, in memory. No network is used, so these run with no permissions.

import manifest from "./plugin.json" with { type: "json" };
import { type Pace, Wing } from "./board.ts";
import { decimal, text } from "./osc.ts";
import { PretendWing } from "./pretend_wing_test.ts";
import type { HealthStatus, Values } from "./sdk.ts";
import { assert, assertEquals, until } from "./testing_test.ts";
import { identityIn, LEVEL, placeOf, PLACES, strip, valueIn } from "./wing.ts";

/** A driver and a pretend board, joined the way a network joins them: nothing arrives in the same breath. */
function joined(pace: Partial<Pace> = {}) {
  const board = new PretendWing();
  const told = {
    changed: [] as Values[],
    health: [] as [HealthStatus, string?][],
    events: [] as [string, Record<string, unknown>?][],
  };
  const wing: Wing = new Wing(
    (packet) =>
      queueMicrotask(() => board.handle(packet, (answer) => queueMicrotask(() => wing.receive(answer)))),
    {
      changed: (v) => told.changed.push(v),
      health: (s, r) => told.health.push(r === undefined ? [s] : [s, r]),
      event: (n, d) => told.events.push(d === undefined ? [n] : [n, d]),
    },
    { answerMs: 40, beatMs: 30, tellMs: 2, ...pace },
  );
  const health = () => told.health.at(-1);
  const sent = (address: string) => board.heard.filter((m) => m.address === address).length;
  return { board, wing, told, health, sent };
}

const LEVEL_9_1 = "console/input/9/bus/1/level";

Deno.test("the values it reads are the ones its manifest promises", () => {
  const { inputs, buses, level, pan } = manifest.capabilities.console;
  const promised: string[] = [];
  for (let i = 1; i <= inputs; i++) {
    promised.push(`console/input/${i}/name`);
    for (let b = 1; b <= buses; b++) {
      promised.push(`console/input/${i}/bus/${b}/level`);
      if (pan) promised.push(`console/input/${i}/bus/${b}/pan`);
    }
  }
  assertEquals(PLACES.map((p) => p.key).sort(), promised.sort());
  assertEquals(level, LEVEL);
  assertEquals(new Set(PLACES.map((p) => p.address)).size, PLACES.length, "no two values share an address");
  // Channels first, then the aux inputs.
  assertEquals([strip(1), strip(40), strip(41), strip(48)], ["/ch/1", "/ch/40", "/aux/1", "/aux/8"]);
  assertEquals(placeOf("console/input/41/bus/16/pan")!.address, "/aux/1/send/16/pan");
});

Deno.test("an answer is read as the number itself, whichever way the board wrote it", () => {
  const level = placeOf(LEVEL_9_1)!, name = placeOf("console/input/9/name")!;
  // Asked: shown, position, number. Told as a subscriber: the number alone.
  assertEquals(valueIn(level, [text("-3.0"), decimal(0.675), decimal(-3)]), -3);
  assertEquals(valueIn(level, [decimal(-6.5)]), -6.5);
  assertEquals(valueIn(level, [text("-oo"), decimal(0), decimal(-144)]), -144);
  assertEquals(valueIn(level, [text("-oo")]), -144);
  assertEquals(valueIn(level, [text("2.5")]), 2.5);
  // The noise of a 32-bit decimal is dropped.
  assertEquals(valueIn(level, [decimal(Math.fround(-12.3))]), -12.3);
  assertEquals(valueIn(name, [text("Lead Vox")]), "Lead Vox");
  // Anything else is not a value.
  assertEquals(valueIn(level, []), undefined);
  assertEquals(valueIn(level, [text("loud")]), undefined);
  assertEquals(valueIn(level, [text("")]), undefined);
  assertEquals(valueIn(level, [decimal(40)]), undefined, "outside what a send level can be");
  assertEquals(valueIn(name, [decimal(1)]), undefined);
  assertEquals(valueIn(name, [text("x".repeat(65))]), undefined);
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

Deno.test("it reads every value from the board, and in Listen it only ever asks", async () => {
  const { board, wing, told, health } = joined();
  board.move("/ch/9/name", "Lead Vox");
  board.move("/ch/9/send/1/lvl", -6);
  board.move("/ch/9/send/1/pan", -30);
  board.move("/aux/1/name", "Track L");
  board.move("/aux/8/send/16/lvl", 10);

  await wing.start(5000);
  const v = wing.values();
  assertEquals(Object.keys(v).length, 48 + 48 * 16 * 2);
  assertEquals(v["console/input/9/name"], "Lead Vox");
  assertEquals(v[LEVEL_9_1], -6);
  assertEquals(v["console/input/9/bus/1/pan"], -30);
  assertEquals(v["console/input/41/name"], "Track L");
  assertEquals(v["console/input/48/bus/16/level"], 10);
  assertEquals(v["console/input/1/bus/1/level"], -144, "a send that is off is at the bottom of its range");
  assertEquals(health(), ["ok"]);
  assertEquals(told.events, [["console.connected", {
    model: "ngc-full",
    firmware: "3.0.5",
    name: "Pretend",
  }]]);

  // Everything that reached the board was a question. Asked to set something, it sends nothing.
  const refused = await wing.set({ [LEVEL_9_1]: 0 });
  assertEquals(refused.errors[LEVEL_9_1].code, "read_only");
  assertEquals(refused.values, {});
  assertEquals(board.changes, []);
  assertEquals(board.at("/ch/9/send/1/lvl"), -6);
  assert(!board.heard.some((m) => m.address === "/*S"), "it does not subscribe unless asked to");
  wing.close();
});

Deno.test("in Act it sets a value and reports what the board then holds", async () => {
  const { board, wing } = joined();
  wing.setMode("act");
  await wing.start(5000);

  const done = await wing.set({ [LEVEL_9_1]: -12.5, "console/input/9/bus/2/pan": 40 });
  assertEquals(done, { values: { [LEVEL_9_1]: -12.5, "console/input/9/bus/2/pan": 40 }, errors: {} });
  assertEquals(board.at("/ch/9/send/1/lvl"), -12.5);
  assertEquals(board.at("/ch/9/send/2/pan"), 40);
  assertEquals(wing.values()[LEVEL_9_1], -12.5);

  // This board keeps one send below 0 dB. What is reported is what it holds, not what was asked for.
  const held = board.tree.get("/ch/9/send/3/lvl")!;
  if (held.kind === "f") held.max = 0;
  const kept = await wing.set({ "console/input/9/bus/3/level": 6 });
  assertEquals(kept.values, { "console/input/9/bus/3/level": 0 });

  // What cannot be set is refused before anything is sent.
  const before = board.changes.length;
  const no = await wing.set({
    [LEVEL_9_1]: 60,
    "console/input/9/bus/1/pan": -101,
    "console/input/9/name": "Mine",
    "console/input/49/bus/1/level": 0,
    "console/input/9/bus/4/level": "loud",
    "console/input/9/bus/5/level": NaN,
  });
  assertEquals(Object.fromEntries(Object.entries(no.errors).map(([k, e]) => [k, e.code])), {
    [LEVEL_9_1]: "out_of_range",
    "console/input/9/bus/1/pan": "out_of_range",
    "console/input/9/name": "read_only",
    "console/input/49/bus/1/level": "unknown_key",
    "console/input/9/bus/4/level": "invalid",
    "console/input/9/bus/5/level": "invalid",
  });
  assertEquals(no.values, {});
  assertEquals(board.changes.length, before);

  // Put back in Listen while it runs, it stops sending changes at once.
  wing.setMode("listen");
  assertEquals((await wing.set({ [LEVEL_9_1]: 0 })).errors[LEVEL_9_1].code, "read_only");
  assertEquals(board.changes.length, before);
  wing.close();
});

Deno.test("a board that stops answering after a set is reported, not guessed at", async () => {
  const { board, wing } = joined({ answerMs: 5 });
  wing.setMode("act");
  await wing.start(5000);
  board.ignores = (a) => a === "/ch/9/send/1/lvl";
  const r = await wing.set({ [LEVEL_9_1]: -20 });
  assertEquals(r.errors[LEVEL_9_1].code, "timeout");
  assertEquals(r.values, {});
  wing.close();
});

Deno.test("a change made at the board shows up at the next reading", async () => {
  const { board, wing, told, sent } = joined({ beatMs: 10, readEvery: 1 });
  await wing.start(5000);
  told.changed.length = 0;
  board.move("/ch/9/send/1/lvl", -3);
  await until("the change is passed on", () => told.changed.some((c) => c[LEVEL_9_1] === -3));
  assertEquals(sent("/*S"), 0);
  wing.close();
});

Deno.test("subscribed, a change is heard as it happens, and the subscription is kept alive", async () => {
  const { board, wing, told, sent } = joined({ beatMs: 10, readEverySubscribed: 100000 });
  wing.subscribe = true;
  await wing.start(5000);
  assertEquals(sent("/*S"), 1);
  const asked = sent("/ch/9/send/1/lvl");
  told.changed.length = 0;
  board.move("/ch/9/send/1/lvl", -3);
  board.move("/ch/9/name", "Lead");
  await until("the changes are passed on", () => told.changed.length > 0);
  assertEquals(
    told.changed,
    [{ [LEVEL_9_1]: -3, "console/input/9/name": "Lead" }],
    "together, in one message",
  );
  assertEquals(sent("/ch/9/send/1/lvl"), asked, "it was told, it did not have to ask");
  await until("the subscription is renewed", () => sent("/*S") >= 3);
  // Subscribing is a question too: in Listen nothing with a value in it has been sent.
  assertEquals(board.changes, []);
  wing.close();
});

Deno.test("a lost datagram is asked for again", async () => {
  const { board, wing, health, sent } = joined({ answerMs: 10 });
  board.move("/ch/1/name", "Kick");
  board.move("/ch/1/send/3/lvl", -9);
  // The first question of all is lost, and then five more once the reading is under way.
  board.lose = 1;
  let once = false;
  board.ignores = (a) => {
    if (a === "/ch/1/name" && !once) (once = true, board.lose = 5);
    return false;
  };
  await wing.start(5000);
  assertEquals(health(), ["ok"]);
  assertEquals(wing.values()["console/input/1/name"], "Kick");
  assertEquals(wing.values()["console/input/1/bus/3/level"], -9);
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
    if (a === "/ch/20/name") board.off = true;
    return false;
  };
  await wing.start(5000);
  assertEquals(health()![0], "down");
  wing.close();
});

Deno.test("values the board does not answer for are named, and not asked for over and over", async () => {
  const { board, wing, told, health, sent } = joined({ answerMs: 3, beatMs: 10, readEvery: 1 });
  board.ignores = (a) => a.endsWith("/pan");
  board.move("/ch/9/send/1/lvl", -6);
  await wing.start(20000);
  assertEquals(health(), ["degraded", "The board did not answer for 768 of 1584 values."]);
  assertEquals(wing.values()[LEVEL_9_1], -6, "what it does answer is still read");
  const unread = told.events.filter((e) => e[0] === "console.unread");
  assertEquals(unread.length, 1);
  assertEquals(unread[0][1]!.silent, 768);
  assertEquals((unread[0][1]!.examples as string[])[0], "/ch/1/send/1/pan");

  // Later readings leave those addresses alone, and say nothing new about them.
  const asked = sent("/ch/1/send/1/pan");
  const readings = () => sent("/ch/1/name");
  const then = readings();
  await until("two more readings", () => readings() >= then + 2);
  assertEquals(sent("/ch/1/send/1/pan"), asked);
  assertEquals(told.events.filter((e) => e[0] === "console.unread").length, 1);
  wing.close();
});

Deno.test("an answer it does not understand is left unread and said so", async () => {
  const { board, wing, told, health } = joined();
  board.tree.set("/ch/9/send/1/lvl", { kind: "s", value: "loud", max: 16 });
  board.tree.set("/ch/9/send/2/lvl", { kind: "f", value: 55, min: -144, max: 99 });
  await wing.start(5000);
  assertEquals(health(), ["degraded", "The board did not answer for 2 of 1584 values."]);
  assertEquals(wing.values()[LEVEL_9_1], -144);
  assertEquals(
    wing.values()["console/input/9/bus/2/level"],
    -144,
    "a level no send can have is not passed on",
  );
  const unread = told.events.find((e) => e[0] === "console.unread")![1]!;
  assertEquals(unread.notUnderstood, 2);
  assertEquals(unread.examples, ["/ch/9/send/1/lvl (s)", "/ch/9/send/2/lvl (sff)"]);
  wing.close();
});

Deno.test("the first full state does not wait for a slow board", async () => {
  const { board, wing, health } = joined({ answerMs: 50 });
  board.ignores = (a) => a.startsWith("/ch/3/");
  const began = Date.now();
  await wing.start(60);
  assert(Date.now() - began < 1000);
  assertEquals(health(), ["degraded", "Reading the board."]);
  wing.close();
});
