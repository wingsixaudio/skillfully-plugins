// The board's eight effect slots: which effect is in each, what feeds it, and its settings under the board's
// own labels. The driver against a pretend board, in memory.

import { type Pace, X32 } from "./board.ts";
import { effectsFor, effectTitle, labelsOf, named, settingNames } from "./effects.ts";
import { text } from "./osc.ts";
import { PretendX32, startsAs } from "./pretend_x32_test.ts";
import type { Values } from "./sdk.ts";
import { assert, assertEquals, until } from "./testing_test.ts";
import { effectPart, FEEDS, groupAround, groupAt, handedIn, KNOWN, sendable } from "./x32.ts";

function joined(mode: "listen" | "act" = "listen", before?: (board: PretendX32) => void) {
  const board = new PretendX32();
  before?.(board);
  const told = { changed: [] as Values[], replaced: 0 };
  const pace: Partial<Pace> = { answerMs: 40, beatMs: 30, tellMs: 2, againMs: 5 };
  const x32: X32 = new X32(
    (packet) =>
      queueMicrotask(() =>
        board.handle(packet, (answer) => queueMicrotask(() => x32.receive(answer)), "driver")
      ),
    {
      changed: (v) => told.changed.push(v),
      replaced: () => told.replaced++,
      meters: () => {},
      health: () => {},
      event: () => {},
    },
    pace,
  );
  x32.setMode(mode);
  /** The lines the board was handed, oldest first. */
  const taken = () => board.heard.filter((m) => m.address === "/").map((m) => String(m.args[0]?.value));
  return { board, x32, told, taken };
}
const FX = "console/section/fx";
/** The names of one slot's settings, as the hub has them. */
const settings = (v: Values, slot: number) =>
  Object.keys(v).filter((k) => k.startsWith(`${FX}/${slot}/par/`)).map((k) => k.split("/").at(-1));

Deno.test("every effect has a name in full, and settings that each have a name of their own", () => {
  const every = effectsFor(1);
  assertEquals([every.length, effectsFor(4).length, effectsFor(5).length, effectsFor(8).length], [
    61,
    61,
    34,
    34,
  ]);
  for (const word of effectsFor(5)) assert(every.includes(word), `${word} is in no slot's whole list`);
  for (const word of every) {
    assert(effectTitle(word), `${word} has no name in full`);
    const labels = labelsOf(word)!;
    const names = settingNames(word, labels.length);
    assert(labels.length >= 1 && labels.length <= 64, `${word} has ${labels.length} settings`);
    assertEquals(new Set(names).size, names.length, `two settings of ${word} share a name`);
    // A name is one part of a value's name on the hub.
    for (const name of names) assert(/^[a-z0-9][a-z0-9.-]{0,63}$/.test(name), `${word}: ${name}`);
  }
  assertEquals([effectTitle("HALL"), effectTitle("D/RV"), effectTitle("NOPE")], [
    "Hall Reverb",
    "Delay+Chamber",
    undefined,
  ]);
  assertEquals(
    ["Pre Delay", "Octave -1", "31.5 Hz A", "Env. Modulation", "Offset L/R", "4 Pole"].map(named),
    ["pre-delay", "octave-1", "31.5-hz-a", "env-modulation", "offset-l-r", "4-pole"],
  );
  // A label an effect uses twice is numbered the second time.
  assertEquals(settingNames("LEC", 5), ["active", "gain", "peak", "mode", "gain-2"]);
  assertEquals(labelsOf("LEC"), ["Active", "Gain", "Peak", "Mode", "Gain 2"]);
  // A graphic EQ's bands are named by their frequency, one side after the other.
  assertEquals(
    [0, 30, 31, 32, 63].map((i) => settingNames("GEQ2", 64)[i]),
    ["20-hz-a", "20k-hz-a", "master-level-a", "20-hz-b", "master-level-b"],
  );
});

Deno.test("settings are named only when the board hands over as many as the table has, and numbered otherwise", () => {
  assertEquals(settingNames("HALL", 12).slice(0, 3), ["pre-delay", "decay", "size"]);
  assertEquals(settingNames("HALL", 11), ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11"]);
  assertEquals(settingNames("HALL", 13).at(-1), "13");
  assertEquals(settingNames("NEWONE", 2), ["01", "02"]);
  assertEquals(settingNames("HALL", 0), []);
});

Deno.test("an effect slot's three lines are groups the board is asked for, and a change in one is found by its address", () => {
  assertEquals(
    ["fx/1", "fx/1/source", "fx/1/par", "fx/8", "fx/8/par"].map((n) => groupAt(n)?.effect),
    [
      { slot: 1, holds: "effect" },
      { slot: 1, holds: "sides" },
      { slot: 1, holds: "settings" },
      { slot: 8, holds: "effect" },
      { slot: 8, holds: "settings" },
    ],
  );
  // The last four slots are not fed: they sit in a strip's path.
  assertEquals([groupAt("fx/5/source"), groupAt("fx/9"), groupAt("fx/0/par")], [
    undefined,
    undefined,
    undefined,
  ]);
  // The board tells of a change with a number, at the address of the one thing that changed.
  assertEquals(
    ["/fx/1/type", "/fx/2/source/l", "/fx/3/par/02", "/fx/8/par/64"].map((a) => groupAround(a)?.node),
    ["fx/1", "fx/2/source", "fx/3/par", "fx/8/par"],
  );
  assertEquals(KNOWN[`${FX}/1/kind`], "effect");
  assertEquals(KNOWN[`${FX}/8/kind`], "effect");
  assertEquals(
    [`${FX}/1/par/decay`, `${FX}/4/source/l`, `${FX}/1/fx/type`, `${FX}/9/par/decay`, `${FX}/1/par`]
      .map((k) => effectPart(k)?.name),
    ["decay", "l", undefined, undefined, undefined],
  );
  // A graphic EQ's line is long. A strip's is still held to what a strip's can be.
  const long = Array.from({ length: 64 }, () => "-15.0").join(" ");
  assertEquals(handedIn([text(`/fx/5/par ${long}\n`)])?.line, long);
  assertEquals(handedIn([text(`/ch/09/eq/1 ${long}\n`)]), undefined);
  assertEquals(handedIn([text(`/fx/5/par ${"9 ".repeat(450)}\n`)]), undefined);
  assertEquals(FEEDS.length, 18);
  assertEquals(["1.57", "5k74", "-12", "+0.0", "1/4", "ON", "-oo"].map(sendable), Array(7).fill(true));
  assertEquals(["", "a b", 'x"', "a\nb", "é", "1,5", "x".repeat(25)].map(sendable), Array(7).fill(false));
});

Deno.test("in Listen each slot is read: its effect, what feeds it, and its settings under the board's labels", async () => {
  const { board, x32, taken } = joined();
  await x32.start(3000);
  const v = x32.values();
  assertEquals(
    [1, 2, 3, 4, 5, 6, 7, 8].map((slot) => [v[`${FX}/${slot}/kind`], v[`${FX}/${slot}/fx/type`]]),
    ["HALL", "PLAT", "DLY", "D/RV", "GEQ2", "GEQ", "DES", "LEC"].map((word) => ["effect", word]),
  );
  // The hall's line is "20 1.57  46 5k74 ...": each value under its label, written as the board wrote it.
  assertEquals(
    ["pre-delay", "decay", "size", "damping", "level", "mod-speed"].map((n) => v[`${FX}/1/par/${n}`]),
    ["20", "1.57", "46", "5k74", "0.0", "40"],
  );
  assertEquals(settings(v, 1), settingNames("HALL", 12));
  assertEquals([v[`${FX}/3/par/time`], v[`${FX}/3/par/mode`], v[`${FX}/3/par/feed-hi-cut`]], [
    "350",
    "ST",
    "20k0",
  ]);
  assertEquals(settings(v, 5).length, 64);
  assertEquals(v[`${FX}/5/par/1k25-hz-b`], "0");
  // Each of the first four is fed, a side at a time. The last four are not.
  assertEquals(
    [1, 4, 5].map((slot) => [v[`${FX}/${slot}/source/l`], v[`${FX}/${slot}/source/r`]]),
    [["MIX13", "MIX13"], ["MIX16", "MIX16"], [undefined, undefined]],
  );
  // The lines themselves are not values: only what is in them.
  assertEquals([v[`${FX}/1/par`], v[`${FX}/1/source`]], [undefined, undefined]);
  // Asked to change any of it, it refuses and sends nothing.
  const out = await x32.set({
    [`${FX}/1/par/decay`]: "2.2",
    [`${FX}/1/source/l`]: "MIX1",
    [`${FX}/1/fx/type`]: "PLAT",
  });
  assertEquals(Object.values(out.errors).map((e) => e.code), ["read_only", "read_only", "read_only"]);
  assertEquals([board.changes, taken()], [[], []]);
  x32.close();
});

Deno.test("a slot whose line does not have as many values as the table are numbered, and one not in the table too", async () => {
  const { x32 } = joined("listen", (board) => {
    board.groups.set("fx/2/par", "0 0.5 2");
    board.groups.set("fx/3", "NEWONE");
    board.groups.set("fx/3/par", "7 8");
    // A board might put the word in quotes, as it does a name.
    board.groups.set("fx/4", '"D/RV"');
    board.groups.set("fx/6/par", "");
  });
  await x32.start(3000);
  const v = x32.values();
  assertEquals([v[`${FX}/2/fx/type`], settings(v, 2), v[`${FX}/2/par/02`]], [
    "PLAT",
    ["01", "02", "03"],
    "0.5",
  ]);
  assertEquals([v[`${FX}/3/fx/type`], settings(v, 3)], ["NEWONE", ["01", "02"]]);
  assertEquals([v[`${FX}/4/fx/type`], v[`${FX}/4/par/feedback`]], ["D/RV", "0"]);
  assertEquals(settings(v, 6), []);
  x32.close();
});

Deno.test("a setting turned at the board, and another effect loaded there, are passed on", async () => {
  const { board, x32, told } = joined();
  await x32.start(3000);
  board.moveGroup("fx/1/par", "20 2.50 46 5k74 25 0.0 83 7k20 0.95 25 50 40");
  await until("the new decay is passed on", () => x32.values()[`${FX}/1/par/decay`] === "2.50");
  assertEquals(told.replaced, 0, "nothing went away, so only what changed was told");
  board.moveGroup("fx/2/source", "MIX9 MIX10");
  await until("what feeds slot 2 is passed on", () => x32.values()[`${FX}/2/source/r`] === "MIX10");
  assertEquals(x32.values()[`${FX}/2/source/l`], "MIX9");
  // Another effect has other settings. The old ones go, the new ones come, and the hub is told of all.
  board.load(1, "DLY");
  await until("the delay's settings are there", () => x32.values()[`${FX}/1/par/time`] === "350");
  const v = x32.values();
  assertEquals([v[`${FX}/1/fx/type`], v[`${FX}/1/par/decay`], v[`${FX}/1/par/pre-delay`]], [
    "DLY",
    undefined,
    undefined,
  ]);
  assertEquals(settings(v, 1), settingNames("DLY", 12));
  await until("the hub is told all of them again", () => told.replaced > 0);
  x32.close();
});

Deno.test("in Act one setting is set by handing the board its line back with that one value changed", async () => {
  const { board, x32, taken } = joined("act");
  await x32.start(3000);
  // Someone turned another setting at the board since it was read. That is not undone.
  board.groups.set("fx/1/par", "35 1.57  46 5k74 25 0.0 83 7k20 0.95 25 50 40");
  const out = await x32.set({ [`${FX}/1/par/decay`]: "2.2" });
  assertEquals([out.values, out.errors], [{ [`${FX}/1/par/decay`]: "2.2" }, {}]);
  assertEquals(taken(), ["fx/1/par 35 2.2 46 5k74 25 0.0 83 7k20 0.95 25 50 40"]);
  assertEquals([x32.values()[`${FX}/1/par/decay`], x32.values()[`${FX}/1/par/pre-delay`]], ["2.2", "35"]);
  // The board writes a value its own way. What it then holds is what is reported.
  board.writes = (_, line) => line.replace(" 3 ", " 3.00 ");
  const again = await x32.set({ [`${FX}/1/par/decay`]: "3" });
  assertEquals(again.values, { [`${FX}/1/par/decay`]: "3.00" });
  x32.close();
});

Deno.test("two settings of one slot set together both land, each in its turn", async () => {
  const { board, x32, taken } = joined("act");
  await x32.start(3000);
  const out = await x32.set({
    [`${FX}/1/par/decay`]: "2.2",
    [`${FX}/1/par/pre-delay`]: "60",
    [`${FX}/3/par/time`]: "500",
  });
  assertEquals(out.errors, {});
  assertEquals(board.groups.get("fx/1/par"), "60 2.2 46 5k74 25 0.0 83 7k20 0.95 25 50 40");
  assertEquals(board.groups.get("fx/3/par"), "25 500 ST 1 1 0 10 20k0 10 50 50 20k0");
  assertEquals(taken().length, 3);
  x32.close();
});

Deno.test("in Act what feeds one side of an effect is set, and the other side is left as it is", async () => {
  const { board, x32, taken } = joined("act");
  await x32.start(3000);
  const out = await x32.set({ [`${FX}/2/source/r`]: "MIX9", [`${FX}/5/source/l`]: "MIX1" });
  assertEquals(out.values, { [`${FX}/2/source/r`]: "MIX9" });
  assertEquals(out.errors[`${FX}/5/source/l`].code, "unknown_key");
  assertEquals([taken(), board.groups.get("fx/2/source")], [["fx/2/source MIX14 MIX9"], "MIX14 MIX9"]);
  const no = await x32.set({ [`${FX}/2/source/l`]: "MIX17", [`${FX}/2/source/r`]: 3 });
  assertEquals(Object.values(no.errors).map((e) => e.code), ["invalid", "invalid"]);
  assertEquals(taken().length, 1);
  x32.close();
});

Deno.test("in Act another effect is loaded into a slot, and its settings are there when that is reported", async () => {
  const { board, x32, taken, told } = joined("act");
  await x32.start(3000);
  const out = await x32.set({ [`${FX}/1/fx/type`]: "PLAT" });
  assertEquals([out.values, out.errors], [{ [`${FX}/1/fx/type`]: "PLAT" }, {}]);
  assertEquals(taken(), ["fx/1 PLAT"]);
  const v = x32.values();
  assertEquals(settings(v, 1), settingNames("PLAT", 12));
  assertEquals([v[`${FX}/1/par/xover`], v[`${FX}/1/par/shape`]], ["0", undefined]);
  assertEquals(board.groups.get("fx/1/par"), startsAs("PLAT"));
  await until("the hub is told all of them again", () => told.replaced > 0);
  // A word that is no effect, and one this slot cannot hold, are refused before anything is sent.
  const no = await x32.set({
    [`${FX}/1/fx/type`]: "REVERB",
    [`${FX}/5/fx/type`]: "HALL",
    [`${FX}/2/fx/type`]: 5,
    [`${FX}/9/fx/type`]: "HALL",
  });
  assertEquals(
    [1, 5, 2, 9].map((slot) => no.errors[`${FX}/${slot}/fx/type`]?.code),
    ["invalid", "invalid", "invalid", "unknown_key"],
  );
  assert(no.errors[`${FX}/5/fx/type`].message.includes("GEQ2"), "it says which this slot holds");
  assertEquals(taken().length, 1);
  // One with a slash in its word is sent as the board writes it.
  const slash = await x32.set({ [`${FX}/2/fx/type`]: "D/RV" });
  assertEquals([slash.values[`${FX}/2/fx/type`], taken().at(-1)], ["D/RV", "fx/2 D/RV"]);
  x32.close();
});

Deno.test("what is not one value as the board writes them, or not a setting the slot has, is refused and nothing is sent", async () => {
  const { x32, taken } = joined("act");
  await x32.start(3000);
  const out = await x32.set({
    [`${FX}/1/par/decay`]: "2.2 99",
    [`${FX}/1/par/size`]: 46,
    [`${FX}/1/par/level`]: "",
    [`${FX}/1/par/time`]: "350",
    [`${FX}/1/par/13`]: "1",
    [`${FX}/1/par`]: "20 1.57",
  });
  assertEquals(
    ["par/decay", "par/size", "par/level", "par/time", "par/13", "par"].map((k) =>
      out.errors[`${FX}/1/${k}`]?.code
    ),
    ["invalid", "invalid", "invalid", "unknown_key", "unknown_key", "unknown_key"],
  );
  assertEquals([out.values, taken()], [{}, []]);
  x32.close();
});
