// The driver's notes are held to the board they describe: each is about something the board hands over, and
// where a note says what a setting can be, what the pretend board holds for it is one of those.

import { Wing } from "./board.ts";
import said from "./notes.json" with { type: "json" };
import { PretendWing } from "./pretend_wing_test.ts";
import manifest from "./plugin.json" with { type: "json" };
import { assert, assertEquals } from "./testing_test.ts";

interface Note {
  key: string;
  title?: string;
  description?: string;
  unit?: string;
  min?: number;
  max?: number;
  choices?: { value: string }[];
}
const notes = said.notes as Note[];
/** A star is any run of characters within one part of a name, as the hub reads it. */
const fits = (key: string) =>
  new RegExp(`^${key.replace(/[.$+?^{}()|[\]\\-]/g, "\\$&").replaceAll("*", "[^/]*")}$`);

Deno.test("the manifest names the notes, and each says something in a sentence a person can read", () => {
  assertEquals(manifest.notes, "notes.json");
  for (const n of notes) {
    assert(n.key.startsWith("console/"), n.key);
    assert(n.title || n.description, n.key);
    assert(!n.description || /[.:]$/.test(n.description), `${n.key} ends mid-sentence`);
    assert(n.min === undefined || n.max === undefined || n.min < n.max, n.key);
  }
  assertEquals(new Set(notes.map((n) => n.key)).size, notes.length, "no two notes have the same name");
});

Deno.test("every note is about something the board has, and what the board holds fits what the note says", async () => {
  const board = new PretendWing();
  const wing: Wing = new Wing(
    (packet) =>
      queueMicrotask(() => board.handle(packet, (answer) => queueMicrotask(() => wing.receive(answer)))),
    { changed: () => {}, replaced: () => {}, health: () => {}, event: () => {} },
    { answerMs: 40, beatMs: 30, tellMs: 2, againMs: 5 },
  );
  await wing.start(5000);
  const values = Object.entries(wing.values());
  wing.close();
  const tests = notes.map((n) => fits(n.key));
  // As the hub does: the first note that fits a value is the note for it.
  const used = new Map<Note, [string, unknown][]>();
  for (const [key, value] of values) {
    const at = tests.findIndex((t) => t.test(key));
    if (at >= 0) used.set(notes[at], [...(used.get(notes[at]) ?? []), [key, value]]);
  }
  for (const n of notes) {
    assert(used.has(n), `nothing the board has is the subject of the note about ${n.key}`);
  }
  for (const [n, held] of used) {
    for (const [key, value] of held) {
      // The hub refuses a word that is not one of a note's choices, so a list that leaves one out would
      // stop a setting being put back to what the board itself wrote.
      if (n.choices && typeof value === "string") {
        assert(n.choices.some((c) => c.value === value), `${key} is ${value}, which its note does not list`);
      }
      // A number the board writes plainly is inside the range its note gives.
      if (typeof value === "string" && /^[+-]?\d+(\.\d+)?$/.test(value)) {
        const v = Number(value);
        assert(n.min === undefined || v >= n.min, `${key} is ${value}, below ${n.min}`);
        assert(n.max === undefined || v <= n.max, `${key} is ${value}, above ${n.max}`);
      }
    }
  }
  // The board's own settings an input has, and how many of them a note says something about.
  const own = values.filter(([k]) => k.startsWith("console/input/9/own/"));
  const noted = own.filter(([k]) => tests.some((t) => t.test(k)));
  assert(
    noted.length / own.length > 0.6,
    `${noted.length} of ${own.length} settings of a channel have a note`,
  );
});
