// The driver's notes are held to the board they describe: each is about something the board has.

import { X32 } from "./board.ts";
import said from "./notes.json" with { type: "json" };
import manifest from "./plugin.json" with { type: "json" };
import { PretendX32 } from "./pretend_x32_test.ts";
import { assert, assertEquals } from "./testing_test.ts";

const notes = said.notes as { key: string; title?: string; description?: string }[];
/** A star is any run of characters within one part of a name, as the hub reads it. */
const fits = (key: string) =>
  new RegExp(`^${key.replace(/[.$+?^{}()|[\]\\-]/g, "\\$&").replaceAll("*", "[^/]*")}$`);

Deno.test("the manifest names the notes, and each says something in a sentence a person can read", () => {
  assertEquals(manifest.notes, "notes.json");
  for (const n of notes) {
    assert(n.key.startsWith("console/"), n.key);
    assert(n.description && /\.$/.test(n.description), `${n.key} says nothing, or ends mid-sentence`);
  }
  assertEquals(new Set(notes.map((n) => n.key)).size, notes.length, "no two notes have the same name");
});

Deno.test("every note is about something the board has, and every group of its own settings has one", async () => {
  const board = new PretendX32();
  const x32: X32 = new X32(
    (packet) =>
      queueMicrotask(() =>
        board.handle(packet, (answer) => queueMicrotask(() => x32.receive(answer)), "driver")
      ),
    { changed: () => {}, replaced: () => {}, meters: () => {}, health: () => {}, event: () => {} },
    { answerMs: 40, beatMs: 30, tellMs: 2 },
  );
  await x32.start(5000);
  const keys = Object.keys(x32.values());
  x32.close();
  const tests = notes.map((n) => fits(n.key));
  // As the hub does: the first note that fits a value is the note for it.
  const used = new Set(keys.map((k) => tests.findIndex((t) => t.test(k))).filter((at) => at >= 0));
  for (const [at, n] of notes.entries()) {
    assert(used.has(at), `nothing the board has is the subject of the note about ${n.key}`);
  }
  // Every line of the board's own, of an input, a bus, a main and a matrix, has a note saying what is in it.
  const own = keys.filter((k) => /\/own\/|\/section\/(main|mtx)\/[^/]+\/(eq|dyn|insert)/.test(k));
  assertEquals(own.filter((k) => !tests.some((t) => t.test(k))), []);
});
