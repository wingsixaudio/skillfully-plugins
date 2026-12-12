// Looking for a board: the one question that is sent to everyone, and what is made of the answers.
import { EVERYONE_AT, type Found, line, Looking, question } from "./look.ts";
import { decode, encode } from "./osc.ts";

function assert(ok: unknown, why = "assertion failed"): asserts ok {
  if (!ok) throw new Error(why);
}
const same = (a: unknown, b: unknown, why = "") => {
  const [x, y] = [JSON.stringify(a), JSON.stringify(b)];
  assert(x === y, `${why} got ${x}, wanted ${y}`);
};
const s = (value: string) => ({ type: "s" as const, value });
/** A board's answer, as the board sends it. */
const answer = (address: string, name: string, model: string, firmware: string) =>
  encode("/xinfo", [s(address), s(name), s(model), s(firmware)]);

Deno.test("the one thing sent to everyone is a question that changes nothing", () => {
  // The address, and nothing after it: a board is asked who it is and is told nothing.
  same(decode(question()), { address: "/xinfo", args: [] });
  same([...question()], [...new TextEncoder().encode("/xinfo\0\0,\0\0\0")]);
  same(EVERYONE_AT, "255.255.255.255:10023");
});

Deno.test("a board that answers is kept by where its answer came from, once", () => {
  const looking = new Looking();
  // It says it is somewhere else, as a board with an old address typed into it does. Where the answer
  // came from is what is kept, since that is where it can be reached.
  assert(looking.hear(answer("192.168.0.30", "Stage Left", "X32C", "4.09"), "192.168.68.30"));
  same(looking.list(), [{ address: "192.168.68.30", name: "Stage Left", model: "X32C", firmware: "4.09" }]);
  // The same answer again is nothing new. A different one from the same place replaces it.
  assert(!looking.hear(answer("192.168.0.30", "Stage Left", "X32C", "4.09"), "192.168.68.30"));
  assert(looking.hear(answer("192.168.0.30", "Stage Left", "X32C", "4.11"), "192.168.68.30"));
  same(looking.list().map((f) => f.firmware), ["4.11"]);
  // A second board is listed with it, in the order of their addresses and not of their answering.
  assert(looking.hear(answer("192.168.68.9", "Monitors", "M32R", "4.09"), "192.168.68.9"));
  same(looking.list().map((f) => f.address), ["192.168.68.9", "192.168.68.30"]);
});

Deno.test("what is not a board of this family, or not an answer at all, is not listed", () => {
  const looking = new Looking();
  // A smaller mixer of the same maker answers the same question, and keeps its values somewhere else.
  assert(!looking.hear(answer("192.168.68.40", "Rack", "XR18", "1.22"), "192.168.68.40"));
  // Something else entirely, something cut short, and noise.
  assert(!looking.hear(encode("/status", [s("active")]), "192.168.68.41"));
  assert(!looking.hear(encode("/xinfo", [s("only"), s("three"), s("parts")]), "192.168.68.42"));
  assert(!looking.hear(new Uint8Array([1, 2, 3]), "192.168.68.43"));
  assert(!looking.hear(new Uint8Array(0), "192.168.68.44"));
  // An answer from somewhere that is not an address on a local network as this driver reaches one.
  assert(!looking.hear(answer("x", "Stage", "X32", "4.09"), "fe80::1"));
  assert(!looking.hear(answer("x", "Stage", "X32", "4.09"), "192.168.68.999"));
  same(looking.list(), []);
});

Deno.test("what a board says of itself is shown as plain text and no more", () => {
  const looking = new Looking();
  // Anything on the network can answer, with anything. Only what can be printed is kept, and not much.
  looking.hear(answer("x", "Stage\u0007\n<b>" + "x".repeat(200), "X32\u0008C", "4.09\u001b[31m"), "10.0.0.5");
  const [found] = looking.list();
  assert(found.name.startsWith("Stage<b>xxx") && found.name.length === 40, found.name);
  same([found.model, found.firmware], ["X32C", "4.09[31m"]);
  // However many answer, only a handful are offered.
  for (let i = 1; i <= 30; i++) looking.hear(answer("x", `Board ${i}`, "X32", "4.09"), `10.0.1.${i}`);
  same(looking.list().length, 8);
});

Deno.test("a board is one line for a person choosing between them", () => {
  const found: Found = { address: "192.168.68.30", name: "Stage Left", model: "X32C", firmware: "4.09" };
  same(line(found), "Stage Left (X32C, firmware 4.09)");
  same(line({ ...found, name: "" }), "A board with no name (X32C, firmware 4.09)");
  same(line({ ...found, firmware: "" }), "Stage Left (X32C)");
});
